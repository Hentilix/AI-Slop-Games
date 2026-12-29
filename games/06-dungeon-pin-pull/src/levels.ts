import type { LevelDef } from './types.ts';

export const WORLD_WIDTH = 420;
export const WORLD_HEIGHT = 760;

export const LEVELS: LevelDef[] = [
  {
    id: 1,
    title: '黄金还是岩浆',
    subtitle: 'Gold vs Lava',
    objective: '拉开金币一侧的插销，千万别放岩浆！',
    requiredGold: 16,
    solution: ['p1'],
    hero: { x: 210, y: 618 },
    torches: [
      { x: 36, y: 460 },
      { x: 384, y: 460 },
    ],
    walls: [
      // Outer upper walls & center divider
      { x1: 50, y1: 120, x2: 50, y2: 290 },
      { x1: 210, y1: 120, x2: 210, y2: 290 },
      { x1: 370, y1: 120, x2: 370, y2: 290 },
      // Funnel into center chute
      { x1: 50, y1: 290, x2: 172, y2: 398 },
      { x1: 370, y1: 290, x2: 248, y2: 398 },
      // Center chute into hero chamber
      { x1: 172, y1: 398, x2: 172, y2: 462 },
      { x1: 248, y1: 398, x2: 248, y2: 462 },
      { x1: 172, y1: 462, x2: 112, y2: 518 },
      { x1: 248, y1: 462, x2: 308, y2: 518 },
      { x1: 112, y1: 518, x2: 112, y2: 642 },
      { x1: 308, y1: 518, x2: 308, y2: 642 },
      { x1: 112, y1: 642, x2: 308, y2: 642 },
    ],
    pins: [
      { id: 'p1', ax: 44, ay: 290, bx: 210, by: 290, label: '金币闸' },
      { id: 'p2', ax: 376, ay: 290, bx: 210, by: 290, label: '岩浆闸' },
    ],
    clusters: [
      { kind: 'gold', x: 130, y: 225, cols: 6, rows: 4, spacing: 14 },
      { kind: 'lava', x: 290, y: 225, cols: 5, rows: 4, spacing: 14 },
    ],
    boulders: [],
    goblins: [],
  },
  {
    id: 2,
    title: '冰火黑曜石',
    subtitle: 'Water + Lava → Obsidian',
    objective: '先放水流把岩浆冷却成黑曜石，再收集金币！',
    requiredGold: 16,
    solution: ['p1', 'p2', 'p3'],
    hero: { x: 210, y: 622 },
    torches: [
      { x: 46, y: 400 },
      { x: 374, y: 400 },
    ],
    walls: [
      // Top-left water & top-right gold chambers
      { x1: 50, y1: 115, x2: 50, y2: 255 },
      { x1: 210, y1: 115, x2: 210, y2: 255 },
      { x1: 370, y1: 115, x2: 370, y2: 255 },
      // Funnel into middle lava chamber
      { x1: 50, y1: 255, x2: 132, y2: 328 },
      { x1: 370, y1: 255, x2: 288, y2: 328 },
      { x1: 132, y1: 328, x2: 132, y2: 445 },
      { x1: 288, y1: 328, x2: 288, y2: 445 },
      // Bottom hero chamber
      { x1: 132, y1: 445, x2: 108, y2: 512 },
      { x1: 288, y1: 445, x2: 312, y2: 512 },
      { x1: 108, y1: 512, x2: 108, y2: 646 },
      { x1: 312, y1: 512, x2: 312, y2: 646 },
      { x1: 108, y1: 646, x2: 312, y2: 646 },
    ],
    pins: [
      { id: 'p1', ax: 44, ay: 255, bx: 208, by: 255, label: '水流闸' },
      { id: 'p2', ax: 118, ay: 445, bx: 294, by: 445, label: '中层闸' },
      { id: 'p3', ax: 376, ay: 255, bx: 212, by: 255, label: '金币闸' },
    ],
    clusters: [
      { kind: 'water', x: 130, y: 192, cols: 6, rows: 4, spacing: 14 },
      { kind: 'gold', x: 290, y: 192, cols: 6, rows: 4, spacing: 14 },
      { kind: 'lava', x: 210, y: 398, cols: 5, rows: 3, spacing: 14 },
    ],
    boulders: [],
    goblins: [],
  },
  {
    id: 3,
    title: '炙烤哥布林',
    subtitle: 'Roast the Goblin',
    objective: '引岩浆消灭左侧哥布林，别伤到勇者，再拿金币！',
    requiredGold: 16,
    solution: ['p1', 'p2'],
    hero: { x: 302, y: 618 },
    torches: [
      { x: 42, y: 185 },
      { x: 378, y: 155 },
    ],
    walls: [
      // Top-center lava chamber
      { x1: 118, y1: 112, x2: 118, y2: 235 },
      { x1: 278, y1: 112, x2: 278, y2: 235 },
      // Left chute to goblin pit
      { x1: 118, y1: 235, x2: 48, y2: 312 },
      { x1: 48, y1: 312, x2: 48, y2: 565 },
      { x1: 48, y1: 565, x2: 174, y2: 565 },
      // Center divider between goblin pit and hero chamber
      { x1: 198, y1: 235, x2: 174, y2: 312 },
      { x1: 174, y1: 312, x2: 174, y2: 565 },
      { x1: 198, y1: 235, x2: 224, y2: 312 },
      { x1: 224, y1: 312, x2: 224, y2: 642 },
      // Right gold chamber + hero chamber
      { x1: 278, y1: 235, x2: 278, y2: 348 },
      { x1: 376, y1: 210, x2: 376, y2: 642 },
      { x1: 224, y1: 642, x2: 376, y2: 642 },
    ],
    pins: [
      { id: 'p1', ax: 102, ay: 235, bx: 198, by: 235, label: '左侧岩浆' },
      { id: 'p3', ax: 292, ay: 235, bx: 198, by: 235, label: '右侧陷阱' },
      { id: 'p2', ax: 384, ay: 348, bx: 278, by: 348, label: '金币闸' },
    ],
    clusters: [
      { kind: 'lava', x: 184, y: 184, cols: 6, rows: 3, spacing: 14 },
      { kind: 'gold', x: 328, y: 288, cols: 5, rows: 5, spacing: 14 },
    ],
    boulders: [],
    goblins: [{ id: 'g1', x: 110, y: 540 }],
  },
  {
    id: 4,
    title: '滚石碎敌',
    subtitle: 'Rolling Boulder Crush',
    objective: '先放巨石滚过石桥碾碎哥布林，再拆桥接住金币！',
    requiredGold: 16,
    solution: ['p1', 'p2', 'p3'],
    hero: { x: 195, y: 622 },
    torches: [
      { x: 42, y: 420 },
      { x: 360, y: 160 },
    ],
    walls: [
      // Top-left boulder launch ramp
      { x1: 42, y1: 115, x2: 42, y2: 208 },
      { x1: 42, y1: 208, x2: 145, y2: 264 },
      // Right ramp after bridge + boulder catch pit
      { x1: 245, y1: 318, x2: 312, y2: 355 },
      { x1: 312, y1: 355, x2: 312, y2: 505 },
      { x1: 312, y1: 505, x2: 384, y2: 505 },
      { x1: 384, y1: 220, x2: 384, y2: 505 },
      // Top-center gold chamber above bridge (generous clearance for boulder)
      { x1: 150, y1: 92, x2: 150, y2: 182 },
      { x1: 240, y1: 92, x2: 240, y2: 182 },
      // Hero shaft & chamber below bridge
      { x1: 145, y1: 264, x2: 120, y2: 490 },
      { x1: 245, y1: 318, x2: 270, y2: 490 },
      { x1: 120, y1: 490, x2: 112, y2: 646 },
      { x1: 270, y1: 490, x2: 278, y2: 646 },
      { x1: 112, y1: 646, x2: 278, y2: 646 },
    ],
    pins: [
      { id: 'p1', ax: 120, ay: 120, bx: 120, by: 252, label: '巨石闸' },
      { id: 'p2', ax: 136, ay: 259, bx: 246, by: 318, label: '斜桥插销' },
      { id: 'p3', ax: 256, ay: 182, bx: 148, by: 182, label: '金币闸' },
    ],
    clusters: [{ kind: 'gold', x: 195, y: 140, cols: 5, rows: 5, spacing: 14 }],
    boulders: [{ x: 80, y: 198, radius: 18 }],
    goblins: [{ id: 'g1', x: 278, y: 312 }],
  },
  {
    id: 5,
    title: '双闸冷桥',
    subtitle: 'Double Sluice Cool & Collect',
    objective: '先放水凝固岩浆，再依次拉闸让金币滚向勇者！',
    requiredGold: 16,
    solution: ['p1', 'p3', 'p2'],
    hero: { x: 105, y: 626 },
    torches: [
      { x: 56, y: 200 },
      { x: 356, y: 185 },
    ],
    walls: [
      // Top-center water chamber
      { x1: 165, y1: 108, x2: 165, y2: 222 },
      { x1: 285, y1: 108, x2: 285, y2: 222 },
      // Funnel into middle lava basin
      { x1: 165, y1: 222, x2: 170, y2: 330 },
      { x1: 285, y1: 222, x2: 290, y2: 300 },
      // Middle lava basin sloped floor toward left hero chamber
      { x1: 290, y1: 468, x2: 170, y2: 516 },
      // Middle-right gold chamber
      { x1: 382, y1: 248, x2: 382, y2: 392 },
      { x1: 382, y1: 392, x2: 290, y2: 438 },
      // Bottom-left hero chamber
      { x1: 44, y1: 430, x2: 44, y2: 650 },
      { x1: 44, y1: 650, x2: 168, y2: 650 },
      { x1: 168, y1: 516, x2: 168, y2: 650 },
    ],
    pins: [
      { id: 'p1', ax: 150, ay: 222, bx: 288, by: 222, label: '水流闸' },
      { id: 'p3', ax: 170, ay: 342, bx: 170, by: 516, label: '岩浆挡板' },
      { id: 'p2', ax: 290, ay: 266, bx: 290, by: 438, label: '金币闸' },
    ],
    clusters: [
      { kind: 'water', x: 225, y: 172, cols: 6, rows: 4, spacing: 14 },
      { kind: 'lava', x: 230, y: 452, cols: 5, rows: 3, spacing: 14 },
      { kind: 'gold', x: 338, y: 348, cols: 5, rows: 5, spacing: 14 },
    ],
    boulders: [],
    goblins: [],
  },
  {
    id: 6,
    title: '三室连环',
    subtitle: 'Triple Chamber Chain',
    objective: '岩浆灭哥布林 → 水冷黑曜石 → 开闸放金币！',
    requiredGold: 16,
    solution: ['p1', 'p2', 'p3', 'p4'],
    hero: { x: 210, y: 626 },
    torches: [
      { x: 54, y: 430 },
      { x: 364, y: 540 },
    ],
    walls: [
      // Top-left lava
      { x1: 44, y1: 110, x2: 44, y2: 210 },
      { x1: 162, y1: 110, x2: 162, y2: 210 },
      { x1: 44, y1: 210, x2: 140, y2: 302 },
      // Top-right water
      { x1: 258, y1: 110, x2: 258, y2: 210 },
      { x1: 376, y1: 110, x2: 376, y2: 210 },
      { x1: 376, y1: 210, x2: 280, y2: 302 },
      // Middle-center goblin chamber
      { x1: 140, y1: 302, x2: 140, y2: 456 },
      { x1: 280, y1: 302, x2: 280, y2: 346 },
      { x1: 280, y1: 416, x2: 280, y2: 456 },
      // Middle-right gold chamber feeding into middle-center
      { x1: 382, y1: 258, x2: 382, y2: 356 },
      { x1: 382, y1: 356, x2: 280, y2: 416 },
      // Bottom hero chamber
      { x1: 140, y1: 456, x2: 114, y2: 520 },
      { x1: 280, y1: 456, x2: 306, y2: 520 },
      { x1: 114, y1: 520, x2: 114, y2: 650 },
      { x1: 306, y1: 520, x2: 306, y2: 650 },
      { x1: 114, y1: 650, x2: 306, y2: 650 },
    ],
    pins: [
      { id: 'p1', ax: 38, ay: 210, bx: 164, by: 210, label: '岩浆闸' },
      { id: 'p2', ax: 382, ay: 210, bx: 256, by: 210, label: '水流闸' },
      { id: 'p3', ax: 126, ay: 456, bx: 284, by: 456, label: '中室底闸' },
      { id: 'p4', ax: 388, ay: 346, bx: 282, by: 346, label: '金币闸' },
    ],
    clusters: [
      { kind: 'lava', x: 103, y: 164, cols: 5, rows: 3, spacing: 14 },
      { kind: 'water', x: 317, y: 164, cols: 6, rows: 4, spacing: 14 },
      { kind: 'gold', x: 334, y: 302, cols: 5, rows: 5, spacing: 14 },
    ],
    boulders: [],
    goblins: [{ id: 'g1', x: 210, y: 432 }],
  },
  {
    id: 7,
    title: '双重绝境',
    subtitle: 'Twin Hazards',
    objective: '巨石砸怪 → 拆桥放水冷岩浆 → 开底闸接金币！',
    requiredGold: 16,
    solution: ['p1', 'p3', 'p2', 'p4', 'p5'],
    hero: { x: 200, y: 632 },
    torches: [
      { x: 54, y: 545 },
      { x: 356, y: 545 },
    ],
    walls: [
      // Top-left boulder ramp
      { x1: 42, y1: 108, x2: 42, y2: 206 },
      { x1: 42, y1: 206, x2: 142, y2: 260 },
      // Right ramp + catch pit
      { x1: 242, y1: 314, x2: 312, y2: 352 },
      { x1: 312, y1: 352, x2: 312, y2: 458 },
      { x1: 312, y1: 458, x2: 384, y2: 458 },
      { x1: 384, y1: 215, x2: 384, y2: 458 },
      // Top-center water chamber above bridge (generous clearance for boulder)
      { x1: 148, y1: 88, x2: 148, y2: 174 },
      { x1: 242, y1: 88, x2: 242, y2: 174 },
      // Middle-center lava chamber below bridge
      { x1: 142, y1: 260, x2: 136, y2: 405 },
      { x1: 242, y1: 314, x2: 266, y2: 482 },
      // Middle-left gold chamber feeding into middle-center
      { x1: 38, y1: 310, x2: 38, y2: 416 },
      { x1: 38, y1: 416, x2: 136, y2: 472 },
      // Bottom hero chamber
      { x1: 136, y1: 482, x2: 114, y2: 536 },
      { x1: 266, y1: 482, x2: 288, y2: 536 },
      { x1: 114, y1: 536, x2: 114, y2: 656 },
      { x1: 288, y1: 536, x2: 288, y2: 656 },
      { x1: 114, y1: 656, x2: 288, y2: 656 },
    ],
    pins: [
      { id: 'p1', ax: 118, ay: 114, bx: 118, by: 248, label: '巨石闸' },
      { id: 'p3', ax: 134, ay: 255, bx: 244, by: 314, label: '斜桥插销' },
      { id: 'p2', ax: 256, ay: 174, bx: 146, by: 174, label: '水流闸' },
      { id: 'p4', ax: 124, ay: 482, bx: 270, by: 482, label: '中室底闸' },
      { id: 'p5', ax: 32, ay: 408, bx: 136, by: 408, label: '金币闸' },
    ],
    clusters: [
      { kind: 'water', x: 195, y: 136, cols: 5, rows: 4, spacing: 14 },
      { kind: 'lava', x: 202, y: 440, cols: 5, rows: 3, spacing: 14 },
      { kind: 'gold', x: 88, y: 364, cols: 5, rows: 5, spacing: 14 },
    ],
    boulders: [{ x: 78, y: 196, radius: 18 }],
    goblins: [{ id: 'g1', x: 276, y: 308 }],
  },
  {
    id: 8,
    title: '终极地牢宝库',
    subtitle: 'Grand Dungeon Vault',
    objective: '巨石碎上怪 → 岩浆灭下怪 → 拆桥放水 → 开启大宝库！',
    requiredGold: 20,
    solution: ['p1', 'p3', 'p2', 'p4', 'p5', 'p6'],
    hero: { x: 204, y: 636 },
    torches: [
      { x: 54, y: 555 },
      { x: 356, y: 155 },
    ],
    walls: [
      // Top-left boulder ramp
      { x1: 42, y1: 102, x2: 42, y2: 200 },
      { x1: 42, y1: 200, x2: 142, y2: 254 },
      // Right ramp + catch pit (Goblin #1)
      { x1: 242, y1: 308, x2: 312, y2: 346 },
      { x1: 312, y1: 346, x2: 312, y2: 420 },
      { x1: 312, y1: 420, x2: 384, y2: 420 },
      { x1: 384, y1: 210, x2: 384, y2: 420 },
      // Top-center water above bridge (generous clearance for boulder)
      { x1: 148, y1: 84, x2: 148, y2: 168 },
      { x1: 242, y1: 84, x2: 242, y2: 168 },
      // Middle-left lava chamber feeding into center chamber
      { x1: 38, y1: 292, x2: 38, y2: 392 },
      { x1: 38, y1: 392, x2: 140, y2: 446 },
      // Center chamber (Goblin #2)
      { x1: 142, y1: 254, x2: 140, y2: 384 },
      { x1: 140, y1: 446, x2: 140, y2: 498 },
      { x1: 242, y1: 308, x2: 268, y2: 498 },
      // Lower-right gold vault feeding into hero chamber
      { x1: 278, y1: 432, x2: 278, y2: 520 },
      { x1: 384, y1: 432, x2: 384, y2: 524 },
      { x1: 384, y1: 524, x2: 290, y2: 576 },
      // Bottom hero chamber
      { x1: 140, y1: 498, x2: 114, y2: 556 },
      { x1: 114, y1: 556, x2: 114, y2: 660 },
      { x1: 290, y1: 576, x2: 290, y2: 660 },
      { x1: 114, y1: 660, x2: 290, y2: 660 },
    ],
    pins: [
      { id: 'p1', ax: 118, ay: 108, bx: 118, by: 242, label: '巨石闸' },
      { id: 'p2', ax: 134, ay: 249, bx: 244, by: 308, label: '斜桥插销' },
      { id: 'p3', ax: 32, ay: 386, bx: 138, by: 386, label: '岩浆闸' },
      { id: 'p4', ax: 256, ay: 168, bx: 146, by: 168, label: '水流闸' },
      { id: 'p5', ax: 124, ay: 498, bx: 272, by: 498, label: '中室底闸' },
      { id: 'p6', ax: 390, ay: 520, bx: 276, by: 520, label: '大宝库闸' },
    ],
    clusters: [
      { kind: 'water', x: 195, y: 130, cols: 6, rows: 4, spacing: 14 },
      { kind: 'lava', x: 88, y: 344, cols: 5, rows: 3, spacing: 14 },
      { kind: 'gold', x: 331, y: 476, cols: 6, rows: 5, spacing: 14 },
    ],
    boulders: [{ x: 78, y: 190, radius: 18 }],
    goblins: [
      { id: 'g1', x: 276, y: 302 },
      { id: 'g2', x: 204, y: 474 },
    ],
  },
];
