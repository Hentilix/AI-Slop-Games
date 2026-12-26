#!/usr/bin/env python3
"""
Export the Level 1 topological whitebox map (960x1200) from src/config/level1-layout.json
(forked dual-path + 2D elevation plateau/cliffs/stairs + 10 tower slots, zero text/labels),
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


def draw_road_stack(
    draw: ImageDraw.ImageDraw,
    pts: list[tuple[float, float]],
    road_w: float,
    ss: float,
    is_upper: bool,
) -> None:
    if is_upper:
        curb = (122, 96, 66, 255)
        trim = (238, 222, 192, 255)
        fill = (214, 184, 142, 255)
    else:
        curb = (104, 80, 54, 255)
        trim = (218, 198, 166, 255)
        fill = (192, 158, 116, 255)
    draw_thick_polyline(draw, pts, road_w + 13.0 * ss, curb)
    draw_thick_polyline(draw, pts, road_w + 6.5 * ss, trim)
    draw_thick_polyline(draw, pts, road_w, fill)
    draw_flagstone_seams(draw, pts, road_w, ss)


def draw_flagstone_seams(
    draw: ImageDraw.ImageDraw,
    pts: list[tuple[float, float]],
    road_w: float,
    ss: float,
) -> None:
    """Draw subtle perpendicular stone slab seams along the path for clear visual guidance."""
    step = 26.0 * SCALE * ss
    half_w = road_w * 0.44
    seam_color = (152, 118, 82, 150)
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


def draw_plateau_terrain(draw: ImageDraw.ImageDraw, plateau: dict[str, Any], s: float, ss: float) -> None:
    """Draw the raised high plateau with south rocky cliff face and west escarpment slope."""
    px = plateau["x"] * s
    py = plateau["y"] * s
    pw = plateau["width"] * s
    ph = plateau["height"] * s
    cliff_h = plateau["cliffHeight"] * s
    slope_w = plateau["sideSlope"]["width"] * s
    slope_side = plateau["sideSlope"]["side"]
    stroke = max(2, int(round(3.0 * ss)))

    # 1. Ground cast shadow under south cliff & side slope
    shadow_x0 = px - slope_w - 8 * s if slope_side == "west" else px - 6 * s
    shadow_x1 = px + pw + 8 * s if slope_side == "west" else px + pw + slope_w + 8 * s
    draw.rounded_rectangle(
        (shadow_x0, py + ph + cliff_h - 6 * s, shadow_x1, py + ph + cliff_h + 14 * s),
        radius=int(round(12 * s)),
        fill=(64, 96, 48, 170),
    )

    # 2. West or east rocky side slope polygon
    if slope_side == "west":
        slope_poly = [
            (px, py + 6 * s),
            (px, py + ph),
            (px - slope_w, py + ph + cliff_h * 0.85),
            (px - slope_w, py + 16 * s),
        ]
    else:
        slope_poly = [
            (px + pw, py + 6 * s),
            (px + pw + slope_w, py + 16 * s),
            (px + pw + slope_w, py + ph + cliff_h * 0.85),
            (px + pw, py + ph),
        ]
    draw.polygon(slope_poly, fill=(134, 114, 92, 255), outline=(74, 58, 44, 255))

    # Diagonal rocky striations on side slope
    slope_steps = 11
    for i in range(1, slope_steps):
        t = i / slope_steps
        sy = py + 18 * s + t * (ph - 20 * s)
        if slope_side == "west":
            draw.line(
                [(px - 2 * s, sy), (px - slope_w + 2 * s, sy + 10 * s)],
                fill=(96, 78, 60, 220),
                width=max(2, int(round(2.4 * ss))),
            )
        else:
            draw.line(
                [(px + pw + 2 * s, sy), (px + pw + slope_w - 2 * s, sy + 10 * s)],
                fill=(96, 78, 60, 220),
                width=max(2, int(round(2.4 * ss))),
            )

    # 3. South vertical rocky cliff face (y = py+ph .. py+ph+cliff_h)
    cliff_x0 = px - slope_w if slope_side == "west" else px
    cliff_x1 = px + pw if slope_side == "west" else px + pw + slope_w
    draw.polygon(
        [
            (px, py + ph),
            (px + pw, py + ph),
            (cliff_x1, py + ph + cliff_h),
            (cliff_x0, py + ph + cliff_h),
        ],
        fill=(124, 102, 82, 255),
        outline=(68, 52, 38, 255),
    )

    # Vertical rock cracks & lighter upper ledge highlight on south cliff
    draw.line(
        [(px, py + ph + 3 * s), (px + pw, py + ph + 3 * s)],
        fill=(164, 144, 120, 210),
        width=max(2, int(round(4.0 * ss))),
    )
    for frac in (0.12, 0.27, 0.42, 0.58, 0.72, 0.86):
        cx = px + pw * frac
        draw.line(
            [(cx, py + ph + 2 * s), (cx - 4 * s, py + ph + cliff_h - 2 * s)],
            fill=(82, 66, 52, 210),
            width=max(2, int(round(2.4 * ss))),
        )

    # 4. Sunlit elevated plateau lawn top surface (brighter warmer grass than valley)
    draw.rounded_rectangle(
        (px, py, px + pw, py + ph),
        radius=int(round(14 * s)),
        fill=(146, 192, 106, 255),
        outline=(86, 118, 62, 255),
        width=stroke,
    )
    # Sunny inner meadow highlight band
    draw.rounded_rectangle(
        (px + 8 * s, py + 8 * s, px + pw - 8 * s, py + ph - 8 * s),
        radius=int(round(10 * s)),
        fill=(154, 200, 114, 160),
    )
    # Stone/grass rim lip along south & west cliff edges
    draw.line(
        [(px + 6 * s, py + ph - 2 * s), (px + pw - 6 * s, py + ph - 2 * s)],
        fill=(196, 218, 146, 220),
        width=max(2, int(round(3.5 * ss))),
    )


def draw_stone_stairs(
    draw: ImageDraw.ImageDraw,
    p_from: dict[str, float],
    p_to: dict[str, float],
    road_w: float,
    s: float,
    ss: float,
) -> None:
    """Draw a clear stepped stone stairway along the segment from p_from to p_to."""
    x0, y0 = p_from["x"] * s, p_from["y"] * s
    x1, y1 = p_to["x"] * s, p_to["y"] * s
    dx, dy = x1 - x0, y1 - y0
    length = math.hypot(dx, dy)
    if length <= 1e-3:
        return
    ux, uy = dx / length, dy / length
    nx, ny = -uy, ux
    half_w = road_w * 0.56
    stroke = max(2, int(round(2.4 * ss)))

    # Stone parapet outer walls
    wall_half = half_w + 5.0 * ss
    poly = [
        (x0 - nx * wall_half, y0 - ny * wall_half),
        (x1 - nx * wall_half, y1 - ny * wall_half),
        (x1 + nx * wall_half, y1 + ny * wall_half),
        (x0 + nx * wall_half, y0 + ny * wall_half),
    ]
    draw.polygon(poly, fill=(138, 134, 128, 255), outline=(66, 62, 58, 255))

    # Inner stepped treads
    step_count = 6
    for i in range(step_count):
        t0 = i / step_count
        t1 = (i + 1) / step_count
        sx0, sy0 = x0 + dx * t0, y0 + dy * t0
        sx1, sy1 = x0 + dx * t1, y0 + dy * t1
        shade = 192 + (i % 2) * 14
        step_poly = [
            (sx0 - nx * half_w, sy0 - ny * half_w),
            (sx1 - nx * half_w, sy1 - ny * half_w),
            (sx1 + nx * half_w, sy1 + ny * half_w),
            (sx0 + nx * half_w, sy0 + ny * half_w),
        ]
        draw.polygon(step_poly, fill=(shade, shade - 6, shade - 14, 255), outline=(92, 86, 78, 255))
        draw.line(
            [(sx0 - nx * half_w, sy0 - ny * half_w), (sx0 + nx * half_w, sy0 + ny * half_w)],
            fill=(74, 68, 62, 255),
            width=stroke,
        )


def draw_cave_portal(draw: ImageDraw.ImageDraw, cx: float, cy: float, s: float) -> None:
    """Draw a text-free dark purple-grey cave/portal entrance at the start."""
    r_outer = 42.0 * s
    r_arch = 33.0 * s
    r_void = 23.0 * s

    draw.ellipse(
        (cx - r_outer * 1.15, cy - r_outer * 0.85, cx + r_outer * 1.15, cy + r_outer * 0.95),
        fill=(72, 62, 82, 255),
        outline=(44, 36, 54, 255),
        width=max(2, int(round(3 * s))),
    )
    draw.ellipse(
        (cx - r_arch, cy - r_arch * 1.05, cx + r_arch, cy + r_arch * 0.85),
        fill=(104, 94, 118, 255),
        outline=(54, 44, 68, 255),
        width=max(2, int(round(2.5 * s))),
    )
    draw.ellipse(
        (cx - r_void, cy - r_void * 0.95, cx + r_void, cy + r_void * 0.85),
        fill=(34, 22, 48, 255),
    )
    r_core = 13.0 * s
    draw.ellipse(
        (cx - r_core, cy - r_core, cx + r_core, cy + r_core),
        fill=(78, 42, 112, 255),
        outline=(148, 92, 204, 255),
        width=max(2, int(round(2.5 * s))),
    )


def draw_castle_gate(draw: ImageDraw.ImageDraw, cx: float, cy: float, s: float) -> None:
    """Draw a text-free stone fantasy castle gatehouse at the merged path end."""
    by = cy + 14.0 * s
    w = 42.0 * s
    h = 34.0 * s
    stroke = max(2, int(round(2.5 * s)))

    draw.ellipse(
        (cx - w * 1.12, by - h * 0.55, cx + w * 1.12, by + h * 1.05),
        fill=(78, 108, 62, 180),
    )
    draw.rounded_rectangle(
        (cx - w * 0.85, by - h * 0.80, cx + w * 0.85, by + h * 0.72),
        radius=int(round(7 * s)),
        fill=(186, 192, 198, 255),
        outline=(86, 92, 102, 255),
        width=stroke,
    )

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
        draw.polygon(
            [
                (tx - tw * 1.16, by - th * 0.74),
                (tx, by - th * 1.30),
                (tx + tw * 1.16, by - th * 0.74),
            ],
            fill=(74, 104, 138, 255),
            outline=(46, 66, 92, 255),
        )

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
    draw.line(
        [(cx, by - gh * 0.36), (cx, by + h * 0.72)],
        fill=(66, 40, 24, 255),
        width=stroke,
    )


def draw_stone_slot(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    radius: float,
    ss: float,
    elevation: int,
) -> None:
    """Draw a text-free circular stone turret base of exact diameter slotRadius * 2 * 1.6."""
    sh = 3.2 * ss
    draw.ellipse(
        (cx - radius, cy - radius + sh, cx + radius, cy + radius + sh),
        fill=(72, 102, 54, 155),
    )

    outline_w = max(2, int(round(3.0 * ss)))
    if elevation == 1:
        outer_fill = (212, 206, 192, 255)
        outer_line = (126, 114, 96, 255)
        inner_fill = (234, 228, 214, 255)
        inner_line = (162, 150, 132, 255)
    else:
        outer_fill = (188, 196, 200, 255)
        outer_line = (102, 110, 118, 255)
        inner_fill = (216, 222, 226, 255)
        inner_line = (142, 150, 158, 255)

    draw.ellipse(
        (cx - radius, cy - radius, cx + radius, cy + radius),
        fill=outer_fill,
        outline=outer_line,
        width=outline_w,
    )

    inner_r = radius * 0.78
    draw.ellipse(
        (cx - inner_r, cy - inner_r, cx + inner_r, cy + inner_r),
        fill=inner_fill,
        outline=inner_line,
        width=max(1, int(round(2.0 * ss))),
    )

    joint_w = max(1, int(round(1.6 * ss)))
    for i in range(8):
        ang = i * (math.pi / 4.0)
        x0 = cx + math.cos(ang) * inner_r
        y0 = cy + math.sin(ang) * inner_r
        x1 = cx + math.cos(ang) * (radius - outline_w * 0.5)
        y1 = cy + math.sin(ang) * (radius - outline_w * 0.5)
        draw.line([(x0, y0), (x1, y1)], fill=(138, 144, 148, 220), width=joint_w)

    dot_r = radius * 0.22
    draw.ellipse(
        (cx - dot_r, cy - dot_r, cx + dot_r, cy + dot_r),
        fill=outer_fill,
        outline=inner_line,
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

    img = Image.new("RGBA", (w, h), (112, 160, 84, 255))  # Valley woodland grass
    draw = ImageDraw.Draw(img, "RGBA")

    # Subtle valley edge tonal patches
    edge_patches = [
        (-70, -50, 230, 190, (98, 146, 72, 125)),
        (-60, 560, 240, 810, (98, 146, 72, 125)),
        (430, 580, 660, 810, (96, 144, 70, 125)),
        (40, 160, 220, 520, (118, 168, 90, 90)),
    ]
    for x0, y0, x1, y1, col in edge_patches:
        draw.ellipse((x0 * s, y0 * s, x1 * s, y1 * s), fill=col)

    road_w = layout["roadWidth"] * s
    upper_pts = [(p["x"] * s, p["y"] * s) for p in layout["routes"]["upper"]]
    lower_pts = [(p["x"] * s, p["y"] * s) for p in layout["routes"]["lower"]]
    plateau = layout["plateau"]

    # 1. Lower valley road (elevation 0)
    draw_road_stack(draw, lower_pts, road_w, float(ss), is_upper=False)

    # 2. Raised plateau, south cliff face, west rocky escarpment
    draw_plateau_terrain(draw, plateau, s, float(ss))

    # 3. Upper route segments on the plateau (indices 2..8) and valley rejoin (indices 9..11)
    upper_high_pts = upper_pts[2:9]
    upper_low_exit_pts = upper_pts[9:]
    draw_road_stack(draw, upper_low_exit_pts, road_w, float(ss), is_upper=False)
    draw_road_stack(draw, upper_high_pts, road_w, float(ss), is_upper=True)

    # 4. Entry & exit stone stairs bridging elevation 0 <-> 1
    draw_stone_stairs(draw, plateau["entryStairs"]["from"], plateau["entryStairs"]["to"], road_w, s, float(ss))
    draw_stone_stairs(draw, plateau["exitStairs"]["from"], plateau["exitStairs"]["to"], road_w, s, float(ss))

    # 5. Start portal & end castle gate
    start_x, start_y = lower_pts[0]
    end_x, end_y = lower_pts[-1]
    draw_cave_portal(draw, start_x, start_y, s)
    draw_castle_gate(draw, end_x, end_y, s)

    # 6. All 10 circular stone tower bases (exact diameter, zero text/numbers)
    slot_r = layout["slotRadius"] * s
    for slot in layout["slots"]:
        draw_stone_slot(draw, slot["x"] * s, slot["y"] * s, slot_r, float(ss), int(slot["elevation"]))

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

    plateau = layout["plateau"]
    px = plateau["x"] * SCALE
    py = plateau["y"] * SCALE
    pw = plateau["width"] * SCALE
    ph = plateau["height"] * SCALE
    ch = plateau["cliffHeight"] * SCALE
    sw = plateau["sideSlope"]["width"] * SCALE

    # Plateau boundary (lime), south cliff band (orange), west slope (yellow)
    draw.rectangle((px, py, px + pw, py + ph), outline=(90, 255, 110, 225), width=3)
    draw.rectangle((px, py + ph, px + pw, py + ph + ch), fill=(255, 140, 0, 48), outline=(255, 165, 0, 230), width=3)
    if plateau["sideSlope"]["side"] == "west":
        draw.rectangle((px - sw, py, px, py + ph + ch), fill=(255, 225, 40, 38), outline=(255, 230, 50, 220), width=2)
    else:
        draw.rectangle((px + pw, py, px + pw + sw, py + ph + ch), fill=(255, 225, 40, 38), outline=(255, 230, 50, 220), width=2)

    road_w = layout["roadWidth"] * SCALE
    upper_pts = [(p["x"] * SCALE, p["y"] * SCALE) for p in layout["routes"]["upper"]]
    lower_pts = [(p["x"] * SCALE, p["y"] * SCALE) for p in layout["routes"]["lower"]]

    # Lower route ribbon & red centerline
    draw_thick_polyline(draw, lower_pts, road_w, (255, 45, 45, 48))
    draw_thick_polyline(draw, lower_pts, 4.0, (255, 36, 36, 230))

    # Upper route ribbon & violet-magenta centerline
    draw_thick_polyline(draw, upper_pts, road_w, (190, 60, 255, 48))
    draw_thick_polyline(draw, upper_pts, 4.0, (220, 70, 255, 235))

    # Entry & exit stair guide lines
    for key in ("entryStairs", "exitStairs"):
        st = plateau[key]
        x0, y0 = st["from"]["x"] * SCALE, st["from"]["y"] * SCALE
        x1, y1 = st["to"]["x"] * SCALE, st["to"]["y"] * SCALE
        draw.line([(x0, y0), (x1, y1)], fill=(255, 255, 90, 255), width=6)

    # Exact circles for all 10 tower slots (cyan = e0 valley, gold = e1 plateau)
    slot_r = layout["slotRadius"] * SCALE
    for slot in layout["slots"]:
        cx = slot["x"] * SCALE
        cy = slot["y"] * SCALE
        is_high = int(slot["elevation"]) == 1
        stroke_col = (255, 230, 40, 240) if is_high else (0, 245, 255, 240)
        fill_col = (255, 230, 40, 50) if is_high else (0, 240, 255, 50)
        draw.ellipse(
            (cx - slot_r, cy - slot_r, cx + slot_r, cy + slot_r),
            fill=fill_col,
            outline=stroke_col,
            width=3,
        )
        draw.line([(cx - 8, cy), (cx + 8, cy)], fill=stroke_col, width=2)
        draw.line([(cx, cy - 8), (cx, cy + 8)], fill=stroke_col, width=2)

    def draw_crosshair(x: float, y: float, color: tuple[int, int, int, int]) -> None:
        r = 22.0
        draw.ellipse((x - r, y - r, x + r, y + r), outline=color, width=3)
        draw.line([(x - r - 10, y), (x + r + 10, y)], fill=color, width=3)
        draw.line([(x, y - r - 10), (x, y + r + 10)], fill=color, width=3)

    draw_crosshair(lower_pts[0][0], lower_pts[0][1], (60, 255, 90, 240))
    draw_crosshair(lower_pts[-1][0], lower_pts[-1][1], (255, 230, 40, 240))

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
        help="Path to a painted map image to overlay exact path, plateau & slot guides onto.",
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
