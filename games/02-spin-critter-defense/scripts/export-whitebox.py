#!/usr/bin/env python3
"""
Export Level 1/2/3 topological whitebox maps (960x1200) from src/config/level{1,2,3}-layout.json
(forked dual-path + 2D elevation plateau/cliffs/stairs + 10 tower slots, zero text/labels),
and optionally generate a visual verification overlay against a hand-painted map.

Usage:
  uv run --with pillow python3 scripts/export-whitebox.py
  uv run --with pillow python3 scripts/export-whitebox.py --level 2
  uv run --with pillow python3 scripts/export-whitebox.py --all
  uv run --with pillow python3 scripts/export-whitebox.py --level 2 --verify-overlay public/assets/maps/level2-caramel.webp
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw

GAME_ROOT = Path(__file__).resolve().parent.parent
CONFIG_DIR = GAME_ROOT / "src" / "config"
WORK_DIR = GAME_ROOT / "scripts" / "work"

SCALE = 1.6
SUPERSAMPLE = 2

MIN_SLOT_ROAD_DIST = 52.0
MIN_SLOT_SLOT_DIST = 100.0
MIN_HIGH_SLOT_EDGE_MARGIN = 28.0

RGBA = tuple[int, int, int, int]

THEME_PALETTES: dict[int, dict[str, Any]] = {
    1: {
        "valley_bg": (112, 160, 84, 255),
        "edge_patches": [
            (-70, -50, 230, 190, (98, 146, 72, 125)),
            (-60, 560, 240, 810, (98, 146, 72, 125)),
            (430, 580, 660, 810, (96, 144, 70, 125)),
            (40, 160, 220, 520, (118, 168, 90, 90)),
        ],
        "road_upper": {
            "curb": (122, 96, 66, 255),
            "trim": (238, 222, 192, 255),
            "fill": (214, 184, 142, 255),
            "seam": (152, 118, 82, 150),
        },
        "road_lower": {
            "curb": (104, 80, 54, 255),
            "trim": (218, 198, 166, 255),
            "fill": (192, 158, 116, 255),
            "seam": (152, 118, 82, 150),
        },
        "plateau": {
            "shadow": (64, 96, 48, 170),
            "slope_fill": (134, 114, 92, 255),
            "slope_line": (74, 58, 44, 255),
            "slope_striation": (96, 78, 60, 220),
            "cliff_fill": (124, 102, 82, 255),
            "cliff_line": (68, 52, 38, 255),
            "cliff_highlight": (164, 144, 120, 210),
            "cliff_crack": (82, 66, 52, 210),
            "top_fill": (146, 192, 106, 255),
            "top_line": (86, 118, 62, 255),
            "top_inner": (154, 200, 114, 160),
            "rim_lip": (196, 218, 146, 220),
        },
        "stairs": {
            "wall_fill": (138, 134, 128, 255),
            "wall_line": (66, 62, 58, 255),
            "tread_even": (192, 186, 178, 255),
            "tread_odd": (206, 200, 192, 255),
            "tread_outline": (92, 86, 78, 255),
            "step_line": (74, 68, 62, 255),
        },
        "cave": {
            "outer_fill": (72, 62, 82, 255),
            "outer_line": (44, 36, 54, 255),
            "arch_fill": (104, 94, 118, 255),
            "arch_line": (54, 44, 68, 255),
            "void_fill": (34, 22, 48, 255),
            "core_fill": (78, 42, 112, 255),
            "core_line": (148, 92, 204, 255),
        },
        "castle": {
            "shadow": (78, 108, 62, 180),
            "wall_fill": (186, 192, 198, 255),
            "wall_line": (86, 92, 102, 255),
            "tower_fill": (166, 174, 182, 255),
            "tower_line": (78, 84, 94, 255),
            "roof_fill": (74, 104, 138, 255),
            "roof_line": (46, 66, 92, 255),
            "merlon_fill": (196, 202, 208, 255),
            "gate_fill": (128, 78, 44, 255),
            "gate_line": (66, 40, 24, 255),
        },
        "slot": {
            "shadow": (72, 102, 54, 155),
            "high_outer_fill": (212, 206, 192, 255),
            "high_outer_line": (126, 114, 96, 255),
            "high_inner_fill": (234, 228, 214, 255),
            "high_inner_line": (162, 150, 132, 255),
            "low_outer_fill": (188, 196, 200, 255),
            "low_outer_line": (102, 110, 118, 255),
            "low_inner_fill": (216, 222, 226, 255),
            "low_inner_line": (142, 150, 158, 255),
            "joint": (138, 144, 148, 220),
        },
    },
    2: {
        "valley_bg": (196, 146, 86, 255),
        "edge_patches": [
            (370, -50, 670, 190, (176, 122, 66, 130)),
            (360, 560, 660, 810, (174, 118, 64, 130)),
            (-60, 580, 170, 810, (170, 114, 62, 130)),
            (380, 160, 560, 520, (206, 158, 96, 95)),
        ],
        "road_upper": {
            "curb": (118, 76, 44, 255),
            "trim": (244, 224, 186, 255),
            "fill": (226, 188, 134, 255),
            "seam": (154, 104, 62, 155),
        },
        "road_lower": {
            "curb": (102, 64, 38, 255),
            "trim": (228, 200, 158, 255),
            "fill": (204, 160, 108, 255),
            "seam": (142, 94, 54, 155),
        },
        "plateau": {
            "shadow": (112, 72, 38, 175),
            "slope_fill": (122, 86, 62, 255),
            "slope_line": (62, 40, 28, 255),
            "slope_striation": (84, 56, 40, 225),
            "cliff_fill": (110, 74, 52, 255),
            "cliff_line": (56, 36, 24, 255),
            "cliff_highlight": (158, 118, 86, 215),
            "cliff_crack": (68, 44, 30, 220),
            "top_fill": (228, 186, 118, 255),
            "top_line": (126, 84, 46, 255),
            "top_inner": (238, 200, 136, 165),
            "rim_lip": (248, 222, 168, 225),
        },
        "stairs": {
            "wall_fill": (144, 118, 94, 255),
            "wall_line": (68, 48, 34, 255),
            "tread_even": (208, 186, 156, 255),
            "tread_odd": (222, 202, 172, 255),
            "tread_outline": (104, 78, 56, 255),
            "step_line": (76, 54, 38, 255),
        },
        "cave": {
            "outer_fill": (74, 52, 44, 255),
            "outer_line": (42, 28, 22, 255),
            "arch_fill": (108, 76, 62, 255),
            "arch_line": (54, 36, 28, 255),
            "void_fill": (42, 20, 16, 255),
            "core_fill": (168, 66, 24, 255),
            "core_line": (244, 152, 56, 255),
        },
        "castle": {
            "shadow": (116, 76, 40, 180),
            "wall_fill": (196, 178, 158, 255),
            "wall_line": (88, 66, 50, 255),
            "tower_fill": (176, 156, 136, 255),
            "tower_line": (76, 56, 42, 255),
            "roof_fill": (162, 72, 44, 255),
            "roof_line": (96, 38, 24, 255),
            "merlon_fill": (208, 190, 170, 255),
            "gate_fill": (106, 58, 34, 255),
            "gate_line": (54, 28, 16, 255),
        },
        "slot": {
            "shadow": (118, 78, 42, 155),
            "high_outer_fill": (224, 208, 184, 255),
            "high_outer_line": (128, 98, 68, 255),
            "high_inner_fill": (244, 232, 210, 255),
            "high_inner_line": (166, 134, 98, 255),
            "low_outer_fill": (202, 186, 166, 255),
            "low_outer_line": (112, 88, 66, 255),
            "low_inner_fill": (226, 214, 194, 255),
            "low_inner_line": (148, 124, 98, 255),
            "joint": (142, 118, 94, 220),
        },
    },
    3: {
        "valley_bg": (168, 198, 218, 255),
        "edge_patches": [
            (-70, -50, 210, 180, (148, 182, 206, 130)),
            (390, -50, 670, 170, (148, 182, 206, 130)),
            (-60, 570, 220, 810, (146, 180, 204, 130)),
            (380, 570, 660, 810, (146, 180, 204, 130)),
        ],
        "road_upper": {
            "curb": (82, 106, 126, 255),
            "trim": (232, 242, 250, 255),
            "fill": (196, 216, 232, 255),
            "seam": (116, 142, 164, 155),
        },
        "road_lower": {
            "curb": (72, 94, 114, 255),
            "trim": (214, 228, 240, 255),
            "fill": (176, 198, 216, 255),
            "seam": (106, 130, 152, 155),
        },
        "plateau": {
            "shadow": (92, 118, 142, 175),
            "slope_fill": (114, 138, 160, 255),
            "slope_line": (58, 76, 94, 255),
            "slope_striation": (78, 100, 120, 225),
            "cliff_fill": (98, 124, 146, 255),
            "cliff_line": (52, 68, 86, 255),
            "cliff_highlight": (162, 188, 210, 215),
            "cliff_crack": (62, 82, 102, 220),
            "top_fill": (218, 236, 248, 255),
            "top_line": (96, 126, 150, 255),
            "top_inner": (234, 245, 252, 175),
            "rim_lip": (246, 252, 255, 230),
        },
        "stairs": {
            "wall_fill": (122, 144, 162, 255),
            "wall_line": (56, 72, 88, 255),
            "tread_even": (196, 214, 228, 255),
            "tread_odd": (214, 228, 240, 255),
            "tread_outline": (86, 106, 124, 255),
            "step_line": (64, 82, 98, 255),
        },
        "cave": {
            "outer_fill": (62, 82, 104, 255),
            "outer_line": (34, 48, 64, 255),
            "arch_fill": (92, 118, 142, 255),
            "arch_line": (46, 62, 80, 255),
            "void_fill": (22, 34, 52, 255),
            "core_fill": (46, 118, 168, 255),
            "core_line": (146, 220, 250, 255),
        },
        "castle": {
            "shadow": (96, 122, 144, 180),
            "wall_fill": (190, 204, 216, 255),
            "wall_line": (72, 88, 104, 255),
            "tower_fill": (168, 184, 198, 255),
            "tower_line": (64, 80, 96, 255),
            "roof_fill": (56, 94, 134, 255),
            "roof_line": (34, 58, 86, 255),
            "merlon_fill": (206, 218, 228, 255),
            "gate_fill": (84, 98, 116, 255),
            "gate_line": (42, 52, 66, 255),
        },
        "slot": {
            "shadow": (96, 124, 146, 155),
            "high_outer_fill": (214, 226, 236, 255),
            "high_outer_line": (96, 116, 134, 255),
            "high_inner_fill": (236, 244, 250, 255),
            "high_inner_line": (138, 158, 176, 255),
            "low_outer_fill": (190, 206, 218, 255),
            "low_outer_line": (84, 102, 120, 255),
            "low_inner_fill": (218, 230, 240, 255),
            "low_inner_line": (124, 144, 162, 255),
            "joint": (122, 140, 156, 220),
        },
    },
}


def point_to_segment_dist(px: float, py: float, ax: float, ay: float, bx: float, by: float) -> float:
    dx = bx - ax
    dy = by - ay
    seg_len_sq = dx * dx + dy * dy
    if seg_len_sq <= 1e-9:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / seg_len_sq))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def validate_layout(data: dict[str, Any], level_id: int) -> None:
    if data["width"] != 600 or data["height"] != 750:
        raise ValueError(f"L{level_id}: expected 600x750 layout, got {data['width']}x{data['height']}")

    slots = data["slots"]
    if len(slots) != 10:
        raise ValueError(f"L{level_id}: expected 10 slots, got {len(slots)}")

    upper = data["routes"]["upper"]
    lower = data["routes"]["lower"]
    if len(upper) != 12:
        raise ValueError(f"L{level_id}: expected 12 upper waypoints, got {len(upper)}")

    # Minimum distance from any slot center to any road segment
    min_slot_road = float("inf")
    for route in (upper, lower):
        for i in range(len(route) - 1):
            a, b = route[i], route[i + 1]
            for s in slots:
                d = point_to_segment_dist(s["x"], s["y"], a["x"], a["y"], b["x"], b["y"])
                if d < min_slot_road:
                    min_slot_road = d
    if min_slot_road < MIN_SLOT_ROAD_DIST - 1e-6:
        raise ValueError(
            f"L{level_id}: min(slot->road) = {min_slot_road:.2f}px < {MIN_SLOT_ROAD_DIST:.1f}px"
        )

    # Minimum pairwise distance between slots
    min_slot_slot = float("inf")
    for i in range(len(slots)):
        for j in range(i + 1, len(slots)):
            d = math.hypot(slots[i]["x"] - slots[j]["x"], slots[i]["y"] - slots[j]["y"])
            if d < min_slot_slot:
                min_slot_slot = d
    if min_slot_slot < MIN_SLOT_SLOT_DIST - 1e-6:
        raise ValueError(
            f"L{level_id}: min(slot<->slot) = {min_slot_slot:.2f}px < {MIN_SLOT_SLOT_DIST:.1f}px"
        )

    # All elevation=1 slots strictly inside plateau with edge margin >= 28px
    plat = data["plateau"]
    px0, py0 = plat["x"], plat["y"]
    px1, py1 = px0 + plat["width"], py0 + plat["height"]
    for idx, s in enumerate(slots):
        if int(s["elevation"]) == 1:
            margin = min(s["x"] - px0, px1 - s["x"], s["y"] - py0, py1 - s["y"])
            if margin < MIN_HIGH_SLOT_EDGE_MARGIN - 1e-6:
                raise ValueError(
                    f"L{level_id}: high slot S{idx}({s['x']},{s['y']}) edge margin {margin:.1f}px < {MIN_HIGH_SLOT_EDGE_MARGIN:.1f}px"
                )


def load_layout(level_id: int) -> dict[str, Any]:
    if level_id not in (1, 2, 3):
        raise ValueError(f"Unsupported level_id={level_id}; expected 1, 2, or 3")
    layout_path = CONFIG_DIR / f"level{level_id}-layout.json"
    with layout_path.open("r", encoding="utf-8") as f:
        data = json.load(f)
    validate_layout(data, level_id)
    return data


def draw_thick_polyline(
    draw: ImageDraw.ImageDraw,
    pts: list[tuple[float, float]],
    width: float,
    color: RGBA,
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
    palette: dict[str, Any],
    is_upper: bool,
) -> None:
    road_pal = palette["road_upper"] if is_upper else palette["road_lower"]
    draw_thick_polyline(draw, pts, road_w + 13.0 * ss, road_pal["curb"])
    draw_thick_polyline(draw, pts, road_w + 6.5 * ss, road_pal["trim"])
    draw_thick_polyline(draw, pts, road_w, road_pal["fill"])
    draw_flagstone_seams(draw, pts, road_w, ss, road_pal["seam"])


def draw_flagstone_seams(
    draw: ImageDraw.ImageDraw,
    pts: list[tuple[float, float]],
    road_w: float,
    ss: float,
    seam_color: RGBA,
) -> None:
    """Draw subtle perpendicular stone slab seams along the path for clear visual guidance."""
    step = 26.0 * SCALE * ss
    half_w = road_w * 0.44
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


def draw_plateau_terrain(
    draw: ImageDraw.ImageDraw,
    plateau: dict[str, Any],
    s: float,
    ss: float,
    pal: dict[str, RGBA],
) -> None:
    """Draw the raised high plateau with south rocky cliff face and west/east escarpment slope."""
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
        fill=pal["shadow"],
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
    draw.polygon(slope_poly, fill=pal["slope_fill"], outline=pal["slope_line"])

    # Diagonal rocky striations on side slope
    slope_steps = 11
    for i in range(1, slope_steps):
        t = i / slope_steps
        sy = py + 18 * s + t * (ph - 20 * s)
        if slope_side == "west":
            draw.line(
                [(px - 2 * s, sy), (px - slope_w + 2 * s, sy + 10 * s)],
                fill=pal["slope_striation"],
                width=max(2, int(round(2.4 * ss))),
            )
        else:
            draw.line(
                [(px + pw + 2 * s, sy), (px + pw + slope_w - 2 * s, sy + 10 * s)],
                fill=pal["slope_striation"],
                width=max(2, int(round(2.4 * ss))),
            )

    # 3. South vertical rocky cliff face
    cliff_x0 = px - slope_w if slope_side == "west" else px
    cliff_x1 = px + pw if slope_side == "west" else px + pw + slope_w
    draw.polygon(
        [
            (px, py + ph),
            (px + pw, py + ph),
            (cliff_x1, py + ph + cliff_h),
            (cliff_x0, py + ph + cliff_h),
        ],
        fill=pal["cliff_fill"],
        outline=pal["cliff_line"],
    )

    # Vertical rock cracks & lighter upper ledge highlight on south cliff
    draw.line(
        [(px, py + ph + 3 * s), (px + pw, py + ph + 3 * s)],
        fill=pal["cliff_highlight"],
        width=max(2, int(round(4.0 * ss))),
    )
    for frac in (0.12, 0.27, 0.42, 0.58, 0.72, 0.86):
        cx = px + pw * frac
        draw.line(
            [(cx, py + ph + 2 * s), (cx - 4 * s, py + ph + cliff_h - 2 * s)],
            fill=pal["cliff_crack"],
            width=max(2, int(round(2.4 * ss))),
        )

    # 4. Sunlit elevated plateau top surface
    draw.rounded_rectangle(
        (px, py, px + pw, py + ph),
        radius=int(round(14 * s)),
        fill=pal["top_fill"],
        outline=pal["top_line"],
        width=stroke,
    )
    draw.rounded_rectangle(
        (px + 8 * s, py + 8 * s, px + pw - 8 * s, py + ph - 8 * s),
        radius=int(round(10 * s)),
        fill=pal["top_inner"],
    )
    draw.line(
        [(px + 6 * s, py + ph - 2 * s), (px + pw - 6 * s, py + ph - 2 * s)],
        fill=pal["rim_lip"],
        width=max(2, int(round(3.5 * ss))),
    )


def draw_stone_stairs(
    draw: ImageDraw.ImageDraw,
    p_from: dict[str, float],
    p_to: dict[str, float],
    road_w: float,
    s: float,
    ss: float,
    pal: dict[str, RGBA],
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

    wall_half = half_w + 5.0 * ss
    poly = [
        (x0 - nx * wall_half, y0 - ny * wall_half),
        (x1 - nx * wall_half, y1 - ny * wall_half),
        (x1 + nx * wall_half, y1 + ny * wall_half),
        (x0 + nx * wall_half, y0 + ny * wall_half),
    ]
    draw.polygon(poly, fill=pal["wall_fill"], outline=pal["wall_line"])

    step_count = 6
    for i in range(step_count):
        t0 = i / step_count
        t1 = (i + 1) / step_count
        sx0, sy0 = x0 + dx * t0, y0 + dy * t0
        sx1, sy1 = x0 + dx * t1, y0 + dy * t1
        tread_fill = pal["tread_even"] if i % 2 == 0 else pal["tread_odd"]
        step_poly = [
            (sx0 - nx * half_w, sy0 - ny * half_w),
            (sx1 - nx * half_w, sy1 - ny * half_w),
            (sx1 + nx * half_w, sy1 + ny * half_w),
            (sx0 + nx * half_w, sy0 + ny * half_w),
        ]
        draw.polygon(step_poly, fill=tread_fill, outline=pal["tread_outline"])
        draw.line(
            [(sx0 - nx * half_w, sy0 - ny * half_w), (sx0 + nx * half_w, sy0 + ny * half_w)],
            fill=pal["step_line"],
            width=stroke,
        )


def draw_cave_portal(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    s: float,
    pal: dict[str, RGBA],
) -> None:
    """Draw a text-free themed cave/portal entrance at the start."""
    r_outer = 42.0 * s
    r_arch = 33.0 * s
    r_void = 23.0 * s

    draw.ellipse(
        (cx - r_outer * 1.15, cy - r_outer * 0.85, cx + r_outer * 1.15, cy + r_outer * 0.95),
        fill=pal["outer_fill"],
        outline=pal["outer_line"],
        width=max(2, int(round(3 * s))),
    )
    draw.ellipse(
        (cx - r_arch, cy - r_arch * 1.05, cx + r_arch, cy + r_arch * 0.85),
        fill=pal["arch_fill"],
        outline=pal["arch_line"],
        width=max(2, int(round(2.5 * s))),
    )
    draw.ellipse(
        (cx - r_void, cy - r_void * 0.95, cx + r_void, cy + r_void * 0.85),
        fill=pal["void_fill"],
    )
    r_core = 13.0 * s
    draw.ellipse(
        (cx - r_core, cy - r_core, cx + r_core, cy + r_core),
        fill=pal["core_fill"],
        outline=pal["core_line"],
        width=max(2, int(round(2.5 * s))),
    )


def draw_castle_gate(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    s: float,
    pal: dict[str, RGBA],
) -> None:
    """Draw a text-free stone fantasy castle gatehouse at the merged path end."""
    by = cy + 14.0 * s
    w = 42.0 * s
    h = 34.0 * s
    stroke = max(2, int(round(2.5 * s)))

    draw.ellipse(
        (cx - w * 1.12, by - h * 0.55, cx + w * 1.12, by + h * 1.05),
        fill=pal["shadow"],
    )
    draw.rounded_rectangle(
        (cx - w * 0.85, by - h * 0.80, cx + w * 0.85, by + h * 0.72),
        radius=int(round(7 * s)),
        fill=pal["wall_fill"],
        outline=pal["wall_line"],
        width=stroke,
    )

    for side in (-1, 1):
        tx = cx + side * w * 0.80
        tw = 15.0 * s
        th = 42.0 * s
        draw.rounded_rectangle(
            (tx - tw, by - th * 0.84, tx + tw, by + h * 0.76),
            radius=int(round(5 * s)),
            fill=pal["tower_fill"],
            outline=pal["tower_line"],
            width=stroke,
        )
        draw.polygon(
            [
                (tx - tw * 1.16, by - th * 0.74),
                (tx, by - th * 1.30),
                (tx + tw * 1.16, by - th * 0.74),
            ],
            fill=pal["roof_fill"],
            outline=pal["roof_line"],
        )

    merlon_w = 10.0 * s
    merlon_h = 9.0 * s
    for offset in (-20.0, 0.0, 20.0):
        mx = cx + offset * s
        draw.rectangle(
            (mx - merlon_w * 0.5, by - h * 0.80 - merlon_h, mx + merlon_w * 0.5, by - h * 0.80 + 2 * s),
            fill=pal["merlon_fill"],
            outline=pal["wall_line"],
            width=stroke,
        )

    gw = 18.0 * s
    gh = 21.0 * s
    draw.pieslice(
        (cx - gw, by - gh * 0.42, cx + gw, by + gh * 1.12),
        start=180,
        end=360,
        fill=pal["gate_fill"],
        outline=pal["gate_line"],
        width=stroke,
    )
    draw.rectangle(
        (cx - gw, by + gh * 0.24, cx + gw, by + h * 0.72),
        fill=pal["gate_fill"],
        outline=pal["gate_line"],
        width=stroke,
    )
    draw.line(
        [(cx, by - gh * 0.36), (cx, by + h * 0.72)],
        fill=pal["gate_line"],
        width=stroke,
    )


def draw_stone_slot(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    radius: float,
    ss: float,
    elevation: int,
    pal: dict[str, RGBA],
) -> None:
    """Draw a text-free circular stone turret base of exact diameter slotRadius * 2 * 1.6."""
    sh = 3.2 * ss
    draw.ellipse(
        (cx - radius, cy - radius + sh, cx + radius, cy + radius + sh),
        fill=pal["shadow"],
    )

    outline_w = max(2, int(round(3.0 * ss)))
    if elevation == 1:
        outer_fill = pal["high_outer_fill"]
        outer_line = pal["high_outer_line"]
        inner_fill = pal["high_inner_fill"]
        inner_line = pal["high_inner_line"]
    else:
        outer_fill = pal["low_outer_fill"]
        outer_line = pal["low_outer_line"]
        inner_fill = pal["low_inner_fill"]
        inner_line = pal["low_inner_line"]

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
        draw.line([(x0, y0), (x1, y1)], fill=pal["joint"], width=joint_w)

    dot_r = radius * 0.22
    draw.ellipse(
        (cx - dot_r, cy - dot_r, cx + dot_r, cy + dot_r),
        fill=outer_fill,
        outline=inner_line,
        width=max(1, int(round(1.5 * ss))),
    )


def export_whitebox(layout: dict[str, Any], out_path: Path, level_id: int) -> None:
    target_w = int(round(layout["width"] * SCALE))
    target_h = int(round(layout["height"] * SCALE))
    if (target_w, target_h) != (960, 1200):
        raise ValueError(f"Expected 960x1200 whitebox output, computed {target_w}x{target_h}")

    palette = THEME_PALETTES[level_id]
    ss = SUPERSAMPLE
    w = target_w * ss
    h = target_h * ss
    s = SCALE * ss

    img = Image.new("RGBA", (w, h), palette["valley_bg"])
    draw = ImageDraw.Draw(img, "RGBA")

    for x0, y0, x1, y1, col in palette["edge_patches"]:
        draw.ellipse((x0 * s, y0 * s, x1 * s, y1 * s), fill=col)

    road_w = layout["roadWidth"] * s
    upper_pts = [(p["x"] * s, p["y"] * s) for p in layout["routes"]["upper"]]
    lower_pts = [(p["x"] * s, p["y"] * s) for p in layout["routes"]["lower"]]
    plateau = layout["plateau"]

    # 1. Lower valley road (elevation 0)
    draw_road_stack(draw, lower_pts, road_w, float(ss), palette, is_upper=False)

    # 2. Raised plateau, south cliff face, west/east rocky escarpment
    draw_plateau_terrain(draw, plateau, s, float(ss), palette["plateau"])

    # 3. Upper route segments on the plateau (indices 2..8) and valley rejoin (indices 9..11)
    upper_high_pts = upper_pts[2:9]
    upper_low_exit_pts = upper_pts[9:]
    draw_road_stack(draw, upper_low_exit_pts, road_w, float(ss), palette, is_upper=False)
    draw_road_stack(draw, upper_high_pts, road_w, float(ss), palette, is_upper=True)

    # 4. Entry & exit stone stairs bridging elevation 0 <-> 1
    draw_stone_stairs(
        draw, plateau["entryStairs"]["from"], plateau["entryStairs"]["to"], road_w, s, float(ss), palette["stairs"]
    )
    draw_stone_stairs(
        draw, plateau["exitStairs"]["from"], plateau["exitStairs"]["to"], road_w, s, float(ss), palette["stairs"]
    )

    # 5. Start portal & end castle gate
    start_x, start_y = lower_pts[0]
    end_x, end_y = lower_pts[-1]
    draw_cave_portal(draw, start_x, start_y, s, palette["cave"])
    draw_castle_gate(draw, end_x, end_y, s, palette["castle"])

    # 6. All 10 circular stone tower bases (exact diameter, zero text/numbers)
    slot_r = layout["slotRadius"] * s
    for slot in layout["slots"]:
        draw_stone_slot(
            draw, slot["x"] * s, slot["y"] * s, slot_r, float(ss), int(slot["elevation"]), palette["slot"]
        )

    final_img = img.convert("RGB").resize((target_w, target_h), Image.Resampling.LANCZOS)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    final_img.save(out_path, format="PNG", optimize=True)
    print(f"[export-whitebox] L{level_id} saved {out_path} ({final_img.width}x{final_img.height})")


def export_verify_overlay(layout: dict[str, Any], painted_path: Path, out_path: Path, level_id: int) -> None:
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

    # Plateau boundary (lime), south cliff band (orange), side slope (yellow)
    draw.rectangle((px, py, px + pw, py + ph), outline=(90, 255, 110, 225), width=3)
    draw.rectangle((px, py + ph, px + pw, py + ph + ch), fill=(255, 140, 0, 48), outline=(255, 165, 0, 230), width=3)
    if plateau["sideSlope"]["side"] == "west":
        draw.rectangle((px - sw, py, px, py + ph + ch), fill=(255, 225, 40, 38), outline=(255, 230, 50, 220), width=2)
    else:
        draw.rectangle(
            (px + pw, py, px + pw + sw, py + ph + ch), fill=(255, 225, 40, 38), outline=(255, 230, 50, 220), width=2
        )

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

    def draw_crosshair(x: float, y: float, color: RGBA) -> None:
        r = 22.0
        draw.ellipse((x - r, y - r, x + r, y + r), outline=color, width=3)
        draw.line([(x - r - 10, y), (x + r + 10, y)], fill=color, width=3)
        draw.line([(x, y - r - 10), (x, y + r + 10)], fill=color, width=3)

    draw_crosshair(lower_pts[0][0], lower_pts[0][1], (60, 255, 90, 240))
    draw_crosshair(lower_pts[-1][0], lower_pts[-1][1], (255, 230, 40, 240))

    composed = Image.alpha_composite(base, overlay).convert("RGB")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    composed.save(out_path, format="PNG", optimize=True)
    print(f"[export-whitebox] L{level_id} saved verify overlay {out_path} ({composed.width}x{composed.height})")


def main() -> None:
    parser = argparse.ArgumentParser(description="Export Level 1/2/3 whiteboxes and verification overlays.")
    parser.add_argument(
        "--level",
        type=int,
        choices=(1, 2, 3),
        default=1,
        help="Level ID to export or verify (default: 1).",
    )
    parser.add_argument(
        "--all",
        action="store_true",
        help="Export whiteboxes for all 3 levels (cannot be combined with --verify-overlay or --output).",
    )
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

    if args.all:
        if args.verify_overlay is not None or args.output is not None:
            parser.error("--all cannot be combined with --verify-overlay or --output")
        for level_id in (1, 2, 3):
            layout = load_layout(level_id)
            export_whitebox(layout, WORK_DIR / f"level{level_id}-whitebox.png", level_id)
        return

    layout = load_layout(args.level)
    if args.verify_overlay is not None:
        out = args.output or (WORK_DIR / f"level{args.level}-verify-overlay.png")
        export_verify_overlay(layout, args.verify_overlay, out, args.level)
    else:
        out = args.output or (WORK_DIR / f"level{args.level}-whitebox.png")
        export_whitebox(layout, out, args.level)


if __name__ == "__main__":
    main()
