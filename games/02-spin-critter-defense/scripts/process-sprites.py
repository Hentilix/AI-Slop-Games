#!/usr/bin/env python3
"""
Batch sprite background removal (edge-only flood-fill BFS + 1px edge feather/defringe),
map WebP conversion, and strict asset audit for Game #02.

Usage:
  uv run --with pillow python3 scripts/process-sprites.py
  uv run --with pillow python3 scripts/process-sprites.py --audit-only
"""

from __future__ import annotations

import argparse
from collections import deque
from dataclasses import dataclass
import math
from pathlib import Path
import sys

from PIL import Image

GAME_ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = GAME_ROOT / "scripts" / "work" / "raw"
ASSETS_DIR = GAME_ROOT / "public" / "assets"

RAW_EXTENSIONS = (".png", ".webp", ".jpg", ".jpeg")

# Flood-fill and anti-fringe tolerances
BG_FLOOD_TOL = 42.0
FEATHER_TOL = 88.0
CONTENT_MARGIN_RATIO = 0.08
MAX_ASPECT_DRIFT = 0.07  # Allows Nano Banana 3:4 (0.75) -> 4:5 (0.80) verified exact alignment
MIN_OPAQUE_RATIO = 0.15
MAX_OPAQUE_RATIO = 0.85
MAX_TOTAL_ASSET_BYTES = 4 * 1024 * 1024  # 4 MiB soft ceiling for fast web loads


@dataclass(frozen=True)
class AssetSpec:
    stem: str
    rel_out: str
    width: int
    height: int
    kind: str  # "map" | "sprite"


ASSET_SPECS: tuple[AssetSpec, ...] = (
    AssetSpec("level1-woodland", "maps/level1-woodland.webp", 960, 1200, "map"),
    AssetSpec("level2-caramel", "maps/level2-caramel.webp", 960, 1200, "map"),
    AssetSpec("level3-frost", "maps/level3-frost.webp", 960, 1200, "map"),
    AssetSpec("pet-t1", "pets/pet-t1.png", 256, 256, "sprite"),
    AssetSpec("pet-t2", "pets/pet-t2.png", 256, 256, "sprite"),
    AssetSpec("pet-t3", "pets/pet-t3.png", 256, 256, "sprite"),
    AssetSpec("pet-t4", "pets/pet-t4.png", 256, 256, "sprite"),
    AssetSpec("pet-t5-safe", "pets/pet-t5-safe.png", 256, 256, "sprite"),
    AssetSpec("pet-t5-mutation", "pets/pet-t5-mutation.png", 256, 256, "sprite"),
    AssetSpec("pet-t6", "pets/pet-t6.png", 256, 256, "sprite"),
    AssetSpec("enemy-grunt", "enemies/enemy-grunt.png", 256, 256, "sprite"),
    AssetSpec("enemy-runner", "enemies/enemy-runner.png", 256, 256, "sprite"),
    AssetSpec("enemy-shield", "enemies/enemy-shield.png", 256, 256, "sprite"),
    AssetSpec("enemy-shaman", "enemies/enemy-shaman.png", 256, 256, "sprite"),
    AssetSpec("enemy-elite", "enemies/enemy-elite.png", 256, 256, "sprite"),
    AssetSpec("enemy-boss-l1", "enemies/enemy-boss-l1.png", 320, 320, "sprite"),
    AssetSpec("enemy-boss-l2", "enemies/enemy-boss-l2.png", 320, 320, "sprite"),
    AssetSpec("enemy-boss-l3", "enemies/enemy-boss-l3.png", 320, 320, "sprite"),
    AssetSpec("pet-egg", "items/pet-egg.png", 192, 192, "sprite"),
)


def find_raw_file(raw_dir: Path, stem: str) -> Path:
    for ext in RAW_EXTENSIONS:
        candidate = raw_dir / f"{stem}{ext}"
        if candidate.exists():
            return candidate
    raise FileNotFoundError(
        f"Missing raw asset for '{stem}' in {raw_dir} (searched extensions: {', '.join(RAW_EXTENSIONS)})"
    )


def estimate_edge_bg_color(pixels: list[tuple[int, int, int, int]], w: int, h: int) -> tuple[float, float, float]:
    """Estimate background RGB from image border pixels, robustly rejecting dark outliers."""
    border: list[tuple[int, int, int]] = []
    for x in range(w):
        r, g, b, a = pixels[x]
        if a > 200:
            border.append((r, g, b))
        r, g, b, a = pixels[(h - 1) * w + x]
        if a > 200:
            border.append((r, g, b))
    for y in range(1, h - 1):
        r, g, b, a = pixels[y * w]
        if a > 200:
            border.append((r, g, b))
        r, g, b, a = pixels[y * w + (w - 1)]
        if a > 200:
            border.append((r, g, b))

    if not border:
        return (255.0, 255.0, 255.0)

    # First pass median to reject sprites accidentally touching an edge
    rs = sorted(c[0] for c in border)
    gs = sorted(c[1] for c in border)
    bs = sorted(c[2] for c in border)
    mid = len(border) // 2
    mr, mg, mb = float(rs[mid]), float(gs[mid]), float(bs[mid])

    # Mean of border pixels within distance 30 of the median
    sr = sg = sb = 0.0
    cnt = 0
    for r, g, b in border:
        if math.sqrt((r - mr) ** 2 + (g - mg) ** 2 + (b - mb) ** 2) <= 30.0:
            sr += r
            sg += g
            sb += b
            cnt += 1
    if cnt == 0:
        return (mr, mg, mb)
    return (sr / cnt, sg / cnt, sb / cnt)


def remove_bg_edge_bfs(img: Image.Image, flood_tol: float, feather_tol: float) -> Image.Image:
    """
    Edge-only 4-connected BFS flood fill background removal + 1px anti-fringe feathering.
    Never performs global chroma-keying, so interior white eyes/highlights/armor stay intact.
    """
    rgba = img.convert("RGBA")
    w, h = rgba.size
    pixels = list(rgba.get_flattened_data() if hasattr(rgba, "get_flattened_data") else rgba.getdata())
    bg_r, bg_g, bg_b = estimate_edge_bg_color(pixels, w, h)

    flood_tol_sq = flood_tol * flood_tol
    total = w * h
    bg_mask = bytearray(total)
    queue: deque[int] = deque()

    def is_bg_pixel(idx: int) -> bool:
        r, g, b, a = pixels[idx]
        if a <= 16:
            return True
        dr = r - bg_r
        dg = g - bg_g
        db = b - bg_b
        return (dr * dr + dg * dg + db * db) <= flood_tol_sq

    # Seed BFS strictly from the 4 outer edges
    for x in range(w):
        for idx in (x, (h - 1) * w + x):
            if not bg_mask[idx] and is_bg_pixel(idx):
                bg_mask[idx] = 1
                queue.append(idx)
    for y in range(1, h - 1):
        for idx in (y * w, y * w + (w - 1)):
            if not bg_mask[idx] and is_bg_pixel(idx):
                bg_mask[idx] = 1
                queue.append(idx)

    # 4-connected BFS prevents leaking diagonally across thin dark outlines
    while queue:
        idx = queue.popleft()
        x = idx % w
        y = idx // w
        if x > 0:
            n = idx - 1
            if not bg_mask[n] and is_bg_pixel(n):
                bg_mask[n] = 1
                queue.append(n)
        if x + 1 < w:
            n = idx + 1
            if not bg_mask[n] and is_bg_pixel(n):
                bg_mask[n] = 1
                queue.append(n)
        if y > 0:
            n = idx - w
            if not bg_mask[n] and is_bg_pixel(n):
                bg_mask[n] = 1
                queue.append(n)
        if y + 1 < h:
            n = idx + w
            if not bg_mask[n] and is_bg_pixel(n):
                bg_mask[n] = 1
                queue.append(n)

    # Apply transparent mask + 1px boundary feathering & color decontamination (anti-white-fringe)
    out_pixels = list(pixels)
    span = max(1.0, feather_tol - flood_tol)

    for idx in range(total):
        if bg_mask[idx]:
            r, g, b, _ = pixels[idx]
            out_pixels[idx] = (r, g, b, 0)
            continue

        x = idx % w
        y = idx // w
        # Count how many 8-neighbors belong to removed background
        bg_neighbors = 0
        for dy in (-1, 0, 1):
            ny = y + dy
            if ny < 0 or ny >= h:
                continue
            row = ny * w
            for dx in (-1, 0, 1):
                if dx == 0 and dy == 0:
                    continue
                nx = x + dx
                if 0 <= nx < w and bg_mask[row + nx]:
                    bg_neighbors += 1

        if bg_neighbors > 0:
            r, g, b, a = pixels[idx]
            dist = math.sqrt((r - bg_r) ** 2 + (g - bg_g) ** 2 + (b - bg_b) ** 2)
            if dist < feather_tol:
                t = max(0.0, min(1.0, (dist - flood_tol) / span))
                # Soften boundary pixel alpha and un-premultiply background fringe color
                new_alpha_f = (a / 255.0) * t
                new_alpha = int(round(new_alpha_f * 255.0))
                if new_alpha <= 8:
                    out_pixels[idx] = (r, g, b, 0)
                else:
                    inv = 1.0 / max(0.18, new_alpha_f)
                    cr = int(round(max(0.0, min(255.0, (r - (1.0 - new_alpha_f) * bg_r) * inv))))
                    cg = int(round(max(0.0, min(255.0, (g - (1.0 - new_alpha_f) * bg_g) * inv))))
                    cb = int(round(max(0.0, min(255.0, (b - (1.0 - new_alpha_f) * bg_b) * inv))))
                    out_pixels[idx] = (cr, cg, cb, new_alpha)
            elif bg_neighbors >= 5:
                # Very slight anti-aliasing on protruding 1px edge tips
                out_pixels[idx] = (r, g, b, int(round(a * 0.85)))

    result = Image.new("RGBA", (w, h))
    result.putdata(out_pixels)
    return result


def crop_and_fit_canvas(img: Image.Image, target_w: int, target_h: int, margin_ratio: float) -> Image.Image:
    alpha = img.getchannel("A")
    # Threshold alpha > 12 so stray faint pixels don't skew centering
    mask = alpha.point(lambda p: 255 if p > 12 else 0)
    bbox = mask.getbbox()
    if bbox is None:
        raise ValueError("Sprite became completely transparent after background removal")

    cropped = img.crop(bbox)
    cw, ch = cropped.size
    avail_w = max(1, int(round(target_w * (1.0 - 2.0 * margin_ratio))))
    avail_h = max(1, int(round(target_h * (1.0 - 2.0 * margin_ratio))))
    scale = min(avail_w / cw, avail_h / ch)
    new_w = max(1, int(round(cw * scale)))
    new_h = max(1, int(round(ch * scale)))

    resized = cropped.resize((new_w, new_h), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
    offset_x = (target_w - new_w) // 2
    offset_y = (target_h - new_h) // 2
    canvas.paste(resized, (offset_x, offset_y), resized)
    return canvas


def process_map(raw_path: Path, out_path: Path, target_w: int, target_h: int) -> None:
    with Image.open(raw_path) as im:
        src_ratio = im.width / im.height
        dst_ratio = target_w / target_h
        drift = abs(src_ratio - dst_ratio) / dst_ratio
        if drift > MAX_ASPECT_DRIFT:
            raise ValueError(
                f"Map aspect ratio drift {drift:.2%} exceeds {MAX_ASPECT_DRIFT:.0%} limit: "
                f"{raw_path.name} is {im.width}x{im.height} (ratio {src_ratio:.4f}), "
                f"expected {target_w}x{target_h} (ratio {dst_ratio:.4f})"
            )
        rgb = im.convert("RGB")
        if rgb.size != (target_w, target_h):
            rgb = rgb.resize((target_w, target_h), Image.Resampling.LANCZOS)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        rgb.save(out_path, format="WEBP", quality=90, method=6)


def process_sprite(raw_path: Path, out_path: Path, target_w: int, target_h: int) -> None:
    with Image.open(raw_path) as im:
        cutout = remove_bg_edge_bfs(im, BG_FLOOD_TOL, FEATHER_TOL)
        fitted = crop_and_fit_canvas(cutout, target_w, target_h, CONTENT_MARGIN_RATIO)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        fitted.save(out_path, format="PNG", optimize=True)


def run_batch(raw_dir: Path, assets_dir: Path, only_stems: set[str] | None = None) -> None:
    for spec in ASSET_SPECS:
        if only_stems is not None and spec.stem not in only_stems:
            continue
        raw_path = find_raw_file(raw_dir, spec.stem)
        out_path = assets_dir / spec.rel_out
        if spec.kind == "map":
            process_map(raw_path, out_path, spec.width, spec.height)
        else:
            process_sprite(raw_path, out_path, spec.width, spec.height)
        size_kb = out_path.stat().st_size / 1024.0
        print(f"[process-sprites] {raw_path.name} -> {spec.rel_out} ({spec.width}x{spec.height}, {size_kb:.1f} KB)")


def run_audit(assets_dir: Path) -> int:
    errors: list[str] = []
    total_bytes = 0

    print(f"[audit] Checking {len(ASSET_SPECS)} assets under {assets_dir}")
    for spec in ASSET_SPECS:
        out_path = assets_dir / spec.rel_out
        if not out_path.exists():
            errors.append(f"MISSING: {spec.rel_out}")
            continue

        file_bytes = out_path.stat().st_size
        total_bytes += file_bytes

        with Image.open(out_path) as im:
            if im.size != (spec.width, spec.height):
                errors.append(
                    f"SIZE MISMATCH: {spec.rel_out} is {im.width}x{im.height}, expected {spec.width}x{spec.height}"
                )

            if spec.kind == "map":
                if im.mode not in ("RGB", "RGBA"):
                    errors.append(f"MODE INVALID: {spec.rel_out} mode={im.mode}")
                elif im.mode == "RGBA":
                    min_a, _ = im.getchannel("A").getextrema()
                    if min_a < 255:
                        errors.append(f"MAP NOT OPAQUE: {spec.rel_out} has min alpha {min_a}")
                print(f"  OK  {spec.rel_out:36s} {im.width}x{im.height} {file_bytes / 1024:6.1f} KB (opaque map)")
            else:
                if im.mode != "RGBA":
                    errors.append(f"NOT RGBA: {spec.rel_out} mode={im.mode}")
                    continue
                w, h = im.size
                corners = [
                    im.getpixel((0, 0))[3],
                    im.getpixel((w - 1, 0))[3],
                    im.getpixel((0, h - 1))[3],
                    im.getpixel((w - 1, h - 1))[3],
                ]
                if any(a != 0 for a in corners):
                    errors.append(f"CORNER ALPHA != 0: {spec.rel_out} corners={corners}")

                alpha_band = im.getchannel("A")
                alpha_data = alpha_band.get_flattened_data() if hasattr(alpha_band, "get_flattened_data") else alpha_band.getdata()
                opaque_count = sum(1 for a in alpha_data if a > 16)
                ratio = opaque_count / (w * h)
                if not (MIN_OPAQUE_RATIO <= ratio <= MAX_OPAQUE_RATIO):
                    errors.append(
                        f"COVERAGE OUT OF RANGE: {spec.rel_out} opaque={ratio:.1%} "
                        f"(expected {MIN_OPAQUE_RATIO:.0%}..{MAX_OPAQUE_RATIO:.0%})"
                    )
                print(
                    f"  OK  {spec.rel_out:36s} {w}x{h} {file_bytes / 1024:6.1f} KB "
                    f"opaque={ratio:5.1%} corners={corners}"
                )

    total_kb = total_bytes / 1024.0
    print(f"[audit] Total asset size: {total_kb:.1f} KB ({total_bytes / (1024 * 1024):.2f} MB)")
    if total_bytes > MAX_TOTAL_ASSET_BYTES:
        errors.append(
            f"TOTAL SIZE EXCEEDED: {total_bytes / (1024 * 1024):.2f} MB > {MAX_TOTAL_ASSET_BYTES / (1024 * 1024):.2f} MB"
        )

    if errors:
        print("\n[audit] FAILED:")
        for err in errors:
            print(f"  - {err}")
        return 1

    print(f"[audit] PASSED: all {len(ASSET_SPECS)} assets verified.")
    return 0


def main() -> None:
    parser = argparse.ArgumentParser(description="Process and audit Game #02 sprite & map assets.")
    parser.add_argument("--audit-only", action="store_true", help="Only audit output assets without reprocessing.")
    parser.add_argument("--only", type=str, default=None, help="Comma-separated asset stems to process (still audits all).")
    parser.add_argument("--raw-dir", type=Path, default=RAW_DIR, help="Input directory containing raw assets.")
    parser.add_argument("--assets-dir", type=Path, default=ASSETS_DIR, help="Output public/assets directory.")
    args = parser.parse_args()

    only_stems = {s.strip() for s in args.only.split(",") if s.strip()} if args.only else None
    if not args.audit_only:
        run_batch(args.raw_dir, args.assets_dir, only_stems)

    sys.exit(run_audit(args.assets_dir))


if __name__ == "__main__":
    main()
