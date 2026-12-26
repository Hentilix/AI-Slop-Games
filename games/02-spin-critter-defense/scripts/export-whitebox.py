#!/usr/bin/env python3
"""
Export the Level 1 topological whitebox map (960x1200) from src/config/level1-layout.json,
and optionally generate a visual verification overlay against a hand-painted map.

Usage:
  uv run --with pillow python3 scripts/export-whitebox.py
  uv run --with pillow python3 scripts/export-whitebox.py --verify-overlay path/to/painted.png
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw

GAME_ROOT = Path(__file__).resolve().parent.parent
LAYOUT_PATH = GAME_ROOT / "src" / "config" / "level1-layout.json"
WORK_DIR = GAME_ROOT / "scripts" / "work"
WHITEBOX_OUT = WORK_DIR / "level1-whitebox.png"
VERIFY_OUT = WORK_DIR / "level1-verify-overlay.png"

SCALE = 1.6
SUPERSAMPLE = 2


def load_layout() -> dict[str, Any]:
    with LAYOUT_PATH.open("r", encoding="utf-8") as f:
        data = json.load(f)
    if data["width"] != 600 or data["height"] != 750:
        raise ValueError(f"Expected 600x750 layout, got {data['width']}x{data['height']}")
    return data


def draw_thick_polyline(
    draw: ImageDraw.ImageDraw,
    pts: list[tuple[float, float]],
    width: float,
    color: tuple[int, int, int, int],
) -> None:
    radius = width / 2.0
    int_width = max(1, int(round(width)))
    for i in range(len(pts) - 1):
        draw.line([pts[i], pts[i + 1]], fill=color, width=int_width)
    for x, y in pts:
        draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill=color)


def draw_flagstone_seams(
    draw: ImageDraw.ImageDraw,
    pts: list[tuple[float, float]],
    road_w: float,
    ss: float,
) -> None:
    """Draw subtle perpendicular stone slab seams along the path for clear visual guidance."""
    step = 26.0 * SCALE * ss
    half_w = road_w * 0.44
    seam_color = (168, 134, 94, 150)
    seam_w = max(1, int(round(2.0 * ss)))

    for i in range(len(pts) - 1):
        x0, y0 = pts[i]
        x1, y1 = pts[i + 1]
        dx = x1 - x0
        dy = y1 - y0
        seg_len = math.hypot(dx, dy)
        if seg_len < step:
            continue
        ux, uy = dx / seg_len, dy / seg_len
        nx, ny = -uy, ux
        dist = step
        while dist < seg_len - step * 0.5:
            cx = x0 + ux * dist
            cy = y0 + uy * dist
            draw.line(
                [(cx - nx * half_w, cy - ny * half_w), (cx + nx * half_w, cy + ny * half_w)],
                fill=seam_color,
                width=seam_w,
            )
            dist += step


def draw_cave_portal(draw: ImageDraw.ImageDraw, cx: float, cy: float, s: float) -> None:
    """Draw a text-free dark purple-grey cave/portal entrance at enemyPath[0]."""
    r_outer = 44.0 * s
    r_arch = 35.0 * s
    r_void = 25.0 * s

    # Base rocky shadow mound
    draw.ellipse(
        (cx - r_outer * 1.15, cy - r_outer * 0.85, cx + r_outer * 1.15, cy + r_outer * 0.95),
        fill=(72, 62, 82, 255),
        outline=(44, 36, 54, 255),
        width=max(2, int(round(3 * s))),
    )
    # Stone arch ring
    draw.ellipse(
        (cx - r_arch, cy - r_arch * 1.05, cx + r_arch, cy + r_arch * 0.85),
        fill=(104, 94, 118, 255),
        outline=(54, 44, 68, 255),
        width=max(2, int(round(2.5 * s))),
    )
    # Dark cave void
    draw.ellipse(
        (cx - r_void, cy - r_void * 0.95, cx + r_void, cy + r_void * 0.85),
        fill=(34, 22, 48, 255),
    )
    # Subtle purple portal core ring
    r_core = 14.0 * s
    draw.ellipse(
        (cx - r_core, cy - r_core, cx + r_core, cy + r_core),
        fill=(78, 42, 112, 255),
        outline=(148, 92, 204, 255),
        width=max(2, int(round(2.5 * s))),
    )


def draw_castle_gate(draw: ImageDraw.ImageDraw, cx: float, cy: float, s: float) -> None:
    """Draw a text-free stone fantasy castle gatehouse at enemyPath[-1], cleanly clear of slot 8."""
    # Shift visual castle slightly down so the road enters the upper gatehouse cleanly without touching slot 8
    by = cy + 14.0 * s
    w = 42.0 * s
    h = 34.0 * s
    stroke = max(2, int(round(2.5 * s)))

    # Ground shadow
    draw.ellipse(
        (cx - w * 1.12, by - h * 0.55, cx + w * 1.12, by + h * 1.05),
        fill=(78, 108, 62, 180),
    )

    # Main stone keep body
    draw.rounded_rectangle(
        (cx - w * 0.85, by - h * 0.80, cx + w * 0.85, by + h * 0.72),
        radius=int(round(7 * s)),
        fill=(186, 192, 198, 255),
        outline=(86, 92, 102, 255),
        width=stroke,
    )

    # Twin flanking turrets
    for side in (-1, 1):
        tx = cx + side * w * 0.80
        tw = 15.0 * s
        th = 42.0 * s
        draw.rounded_rectangle(
            (tx - tw, by - th * 0.84, tx + tw, by + h * 0.76),
            radius=int(round(5 * s)),
            fill=(166, 174, 182, 255),
            outline=(78, 84, 94, 255),
            width=stroke,
        )
        # Turret pointed roof cap (warm slate blue)
        draw.polygon(
            [
                (tx - tw * 1.16, by - th * 0.74),
                (tx, by - th * 1.30),
                (tx + tw * 1.16, by - th * 0.74),
            ],
            fill=(74, 104, 138, 255),
            outline=(46, 66, 92, 255),
        )

    # Battlement crenellations across top wall
    merlon_w = 10.0 * s
    merlon_h = 9.0 * s
    for offset in (-20.0, 0.0, 20.0):
        mx = cx + offset * s
        draw.rectangle(
            (mx - merlon_w * 0.5, by - h * 0.80 - merlon_h, mx + merlon_w * 0.5, by - h * 0.80 + 2 * s),
            fill=(196, 202, 208, 255),
            outline=(86, 92, 102, 255),
            width=stroke,
        )

    # Wooden arched fortress gate
    gw = 18.0 * s
    gh = 21.0 * s
    draw.pieslice(
        (cx - gw, by - gh * 0.42, cx + gw, by + gh * 1.12),
        start=180,
        end=360,
        fill=(128, 78, 44, 255),
        outline=(66, 40, 24, 255),
        width=stroke,
    )
    draw.rectangle(
        (cx - gw, by + gh * 0.24, cx + gw, by + h * 0.72),
        fill=(128, 78, 44, 255),
        outline=(66, 40, 24, 255),
        width=stroke,
    )
    # Center gate seam
    draw.line(
        [(cx, by - gh * 0.36), (cx, by + h * 0.72)],
        fill=(66, 40, 24, 255),
        width=stroke,
    )


def draw_stone_slot(draw: ImageDraw.ImageDraw, cx: float, cy: float, radius: float, ss: float) -> None:
    """Draw a text-free circular stone turret base of exact diameter slotRadius * 2 * 1.6."""
    # Soft drop shadow underneath
    sh = 3.0 * ss
    draw.ellipse(
        (cx - radius, cy - radius + sh, cx + radius, cy + radius + sh),
        fill=(72, 102, 54, 150),
    )

    # Outer stone rim (exact target diameter)
    outline_w = max(2, int(round(3.0 * ss)))
    draw.ellipse(
        (cx - radius, cy - radius, cx + radius, cy + radius),
        fill=(194, 200, 204, 255),
        outline=(108, 116, 122, 255),
        width=outline_w,
    )

    # Inner recessed stone disc
    inner_r = radius * 0.78
    draw.ellipse(
        (cx - inner_r, cy - inner_r, cx + inner_r, cy + inner_r),
        fill=(222, 226, 228, 255),
        outline=(146, 154, 160, 255),
        width=max(1, int(round(2.0 * ss))),
    )

    # Subtle radial masonry joints (8 spokes between inner and outer ring)
    joint_w = max(1, int(round(1.6 * ss)))
    for i in range(8):
        ang = i * (math.pi / 4.0)
        x0 = cx + math.cos(ang) * inner_r
        y0 = cy + math.sin(ang) * inner_r
        x1 = cx + math.cos(ang) * (radius - outline_w * 0.5)
        y1 = cy + math.sin(ang) * (radius - outline_w * 0.5)
        draw.line([(x0, y0), (x1, y1)], fill=(138, 146, 152, 220), width=joint_w)

    # Small center stone medallion (no text/numbers!)
    dot_r = radius * 0.22
    draw.ellipse(
        (cx - dot_r, cy - dot_r, cx + dot_r, cy + dot_r),
        fill=(198, 204, 208, 255),
        outline=(152, 160, 166, 255),
        width=max(1, int(round(1.5 * ss))),
    )


def export_whitebox(layout: dict[str, Any], out_path: Path) -> None:
    target_w = int(round(layout["width"] * SCALE))
    target_h = int(round(layout["height"] * SCALE))
    if (target_w, target_h) != (960, 1200):
        raise ValueError(f"Expected 960x1200 whitebox output, computed {target_w}x{target_h}")

    ss = SUPERSAMPLE
    w = target_w * ss
    h = target_h * ss
    s = SCALE * ss

    img = Image.new("RGBA", (w, h), (120, 168, 90, 255))  # #78A85A woodland grass
    draw = ImageDraw.Draw(img, "RGBA")

    # Gentle organic lawn tonal bands along edges (subtle, unobstructed, zero text)
    edge_patches = [
        (-80, -60, 260, 200, (106, 154, 78, 120)),
        (420, -40, 680, 180, (102, 150, 76, 120)),
        (-60, 560, 220, 810, (104, 152, 76, 120)),
        (460, 610, 670, 810, (104, 152, 76, 120)),
        (160, 175, 435, 295, (130, 178, 98, 90)),
        (160, 395, 435, 510, (130, 178, 98, 90)),
    ]
    for x0, y0, x1, y1, col in edge_patches:
        draw.ellipse((x0 * s, y0 * s, x1 * s, y1 * s), fill=col)

    path_pts = [(p["x"] * s, p["y"] * s) for p in layout["enemyPath"]]
    road_w = layout["roadWidth"] * s

    # Road layers: dark earth curb -> light stone border -> warm flagstone main road
    draw_thick_polyline(draw, path_pts, road_w + 14.0 * ss, (118, 92, 62, 255))
    draw_thick_polyline(draw, path_pts, road_w + 7.0 * ss, (226, 207, 175, 255))
    draw_thick_polyline(draw, path_pts, road_w, (201, 167, 124, 255))
    draw_flagstone_seams(draw, path_pts, road_w, float(ss))

    # Start portal & end castle gate
    start_x, start_y = path_pts[0]
    end_x, end_y = path_pts[-1]
    draw_cave_portal(draw, start_x, start_y, s)
    draw_castle_gate(draw, end_x, end_y, s)

    # 9 circular stone tower slot bases (exact slotRadius * 2 * 1.6 diameter, zero text)
    slot_r = layout["slotRadius"] * s
    for slot in layout["slots"]:
        draw_stone_slot(draw, slot["x"] * s, slot["y"] * s, slot_r, float(ss))

    final_img = img.convert("RGB").resize((target_w, target_h), Image.Resampling.LANCZOS)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    final_img.save(out_path, format="PNG", optimize=True)
    print(f"[export-whitebox] Saved {out_path} ({final_img.width}x{final_img.height})")


def export_verify_overlay(layout: dict[str, Any], painted_path: Path, out_path: Path) -> None:
    if not painted_path.exists():
        raise FileNotFoundError(f"Painted map not found: {painted_path}")

    target_w = int(round(layout["width"] * SCALE))
    target_h = int(round(layout["height"] * SCALE))

    base = Image.open(painted_path).convert("RGBA")
    if base.size != (target_w, target_h):
        base = base.resize((target_w, target_h), Image.Resampling.LANCZOS)

    overlay = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay, "RGBA")

    path_pts = [(p["x"] * SCALE, p["y"] * SCALE) for p in layout["enemyPath"]]
    road_w = layout["roadWidth"] * SCALE

    # Translucent road corridor ribbon + exact red centerline
    draw_thick_polyline(draw, path_pts, road_w, (255, 45, 45, 55))
    draw_thick_polyline(draw, path_pts, 4.0, (255, 32, 32, 225))

    # Exact cyan circles for all 9 tower slots
    slot_r = layout["slotRadius"] * SCALE
    for slot in layout["slots"]:
        cx = slot["x"] * SCALE
        cy = slot["y"] * SCALE
        draw.ellipse(
            (cx - slot_r, cy - slot_r, cx + slot_r, cy + slot_r),
            fill=(0, 240, 255, 45),
            outline=(0, 245, 255, 235),
            width=3,
        )
        draw.line([(cx - 8, cy), (cx + 8, cy)], fill=(0, 245, 255, 235), width=2)
        draw.line([(cx, cy - 8), (cx, cy + 8)], fill=(0, 245, 255, 235), width=2)

    # Start & end crosshairs
    def draw_crosshair(x: float, y: float, color: tuple[int, int, int, int]) -> None:
        r = 22.0
        draw.ellipse((x - r, y - r, x + r, y + r), outline=color, width=3)
        draw.line([(x - r - 10, y), (x + r + 10, y)], fill=color, width=3)
        draw.line([(x, y - r - 10), (x, y + r + 10)], fill=color, width=3)

    draw_crosshair(path_pts[0][0], path_pts[0][1], (60, 255, 90, 240))
    draw_crosshair(path_pts[-1][0], path_pts[-1][1], (255, 230, 40, 240))

    composed = Image.alpha_composite(base, overlay).convert("RGB")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    composed.save(out_path, format="PNG", optimize=True)
    print(f"[export-whitebox] Saved verify overlay {out_path} ({composed.width}x{composed.height})")


def main() -> None:
    parser = argparse.ArgumentParser(description="Export Level 1 whitebox and verification overlay.")
    parser.add_argument(
        "--verify-overlay",
        type=Path,
        default=None,
        help="Path to a painted map image to overlay exact path & slot guides onto.",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=None,
        help="Optional custom output path.",
    )
    args = parser.parse_args()

    layout = load_layout()
    if args.verify_overlay is not None:
        export_verify_overlay(layout, args.verify_overlay, args.output or VERIFY_OUT)
    else:
        export_whitebox(layout, args.output or WHITEBOX_OUT)


if __name__ == "__main__":
    main()
