import type {
  EnemySpec,
  LevelConfig,
  LevelId,
  PathWaypoint,
  PlateauConfig,
  RouteId,
  SlotConfig,
  Wave,
} from '../sim/types.ts';
import {
  SHAMAN_BIND_DURATION_TICKS,
  SHAMAN_CAST_COOLDOWN_TICKS,
  SHAMAN_CAST_RANGE,
  VIEWBOX_HEIGHT,
  VIEWBOX_WIDTH,
} from './constants.ts';
import level1LayoutJson from './level1-layout.json';

interface LayoutFile {
  width: number;
  height: number;
  roadWidth: number;
  slotRadius: number;
  plateau: PlateauConfig;
  routes: Record<RouteId, PathWaypoint[]>;
  slots: SlotConfig[];
  initialSlots: number[];
}

const level1Layout = level1LayoutJson as LayoutFile;

function enemy(
  kind: EnemySpec['kind'],
  name: string,
  maxHp: number,
  speed: number,
  radius: number,
  baseDamage: number,
  armor = 0,
): EnemySpec {
  const crystalDrop = kind === 'boss' ? 10 : kind === 'elite' ? 3 : 0;
  const spec: EnemySpec = {
    kind,
    name,
    maxHp,
    speed,
    radius,
    baseDamage,
    crystalDrop,
    armor,
  };
  if (kind === 'elite') {
    spec.canRevive = true;
  } else if (kind === 'shaman') {
    spec.castRange = SHAMAN_CAST_RANGE;
    spec.castCooldownTicks = SHAMAN_CAST_COOLDOWN_TICKS;
    spec.bindDurationTicks = SHAMAN_BIND_DURATION_TICKS;
  }
  return spec;
}

const L1_EXPECTED_POWER = [2.0, 3.6, 6.2, 10.0, 15.5, 22.5, 31.0, 42.0, 54.0, 68.0, 84.0, 100.0] as const;

function buildThemedWaves(
  names: {
    grunt: string;
    runner: string;
    shield: string;
    shaman: string;
    elite: string;
  },
  hpMult: number,
  armorOffset: number,
  expectedPowerMult: number,
): Wave[] {
  const hp = (v: number) => Math.round(v * hpMult);
  const arm = (v: number) => (v > 0 ? v + armorOffset : armorOffset > 1 ? 1 : 0);
  const ep = (idx: number) => Number((L1_EXPECTED_POWER[idx] * expectedPowerMult).toFixed(1));

  return [
    {
      index: 1,
      clearReward: 20,
      expectedPower: ep(0),
      restAfter: 4.0,
      groups: [
        { spec: enemy('grunt', names.grunt, hp(38), 46, 15, 1, 0), count: 6, interval: 2.2, delay: 1.0, route: 'lower' },
      ],
    },
    {
      index: 2,
      clearReward: 20,
      expectedPower: ep(1),
      restAfter: 4.0,
      groups: [
        { spec: enemy('grunt', names.grunt, hp(46), 47, 15, 1, 0), count: 10, interval: 1.7, delay: 0.6, route: 'alternate' },
      ],
    },
    {
      index: 3,
      clearReward: 20,
      expectedPower: ep(2),
      restAfter: 4.2,
      groups: [
        { spec: enemy('grunt', names.grunt, hp(64), 48, 15, 1, arm(1)), count: 8, interval: 1.8, delay: 0.5, route: 'alternate' },
        { spec: enemy('runner', names.runner, hp(48), 82, 13, 1, 0), count: 4, interval: 2.2, delay: 5.5, route: 'lower' },
      ],
    },
    {
      index: 4,
      clearReward: 20,
      expectedPower: ep(3),
      restAfter: 4.4,
      groups: [
        { spec: enemy('shield', names.shield, hp(175), 34, 18, 2, arm(5)), count: 4, interval: 3.4, delay: 0.6, route: 'upper' },
        { spec: enemy('grunt', names.grunt, hp(78), 49, 15, 1, arm(1)), count: 8, interval: 3.0, delay: 2.2, route: 'both' },
        { spec: enemy('runner', names.runner, hp(56), 84, 13, 1, 0), count: 4, interval: 2.2, delay: 7.5, route: 'lower' },
      ],
    },
    {
      index: 5,
      clearReward: 20,
      expectedPower: ep(4),
      restAfter: 4.5,
      groups: [
        { spec: enemy('grunt', names.grunt, hp(96), 50, 15, 1, arm(2)), count: 8, interval: 1.85, delay: 0.5, route: 'alternate' },
        { spec: enemy('shaman', names.shaman, hp(130), 40, 16, 2, arm(2)), count: 2, interval: 4.0, delay: 3.0, route: 'both' },
        { spec: enemy('runner', names.runner, hp(72), 86, 13, 1, 0), count: 8, interval: 2.8, delay: 6.0, route: 'both' },
      ],
    },
    {
      index: 6,
      clearReward: 20,
      expectedPower: ep(5),
      restAfter: 4.6,
      groups: [
        { spec: enemy('elite', names.elite, hp(420), 45, 21, 3, arm(5)), count: 1, interval: 1.0, delay: 1.2, route: 'upper' },
        { spec: enemy('shield', names.shield, hp(240), 34, 18, 2, arm(7)), count: 4, interval: 4.6, delay: 2.5, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(160), 40, 16, 2, arm(2)), count: 2, interval: 4.0, delay: 5.5, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(115), 51, 15, 1, arm(2)), count: 12, interval: 2.7, delay: 1.0, route: 'both' },
      ],
    },
    {
      index: 7,
      clearReward: 20,
      expectedPower: ep(6),
      restAfter: 4.6,
      groups: [
        { spec: enemy('elite', names.elite, hp(520), 45, 21, 3, arm(6)), count: 1, interval: 1.0, delay: 1.2, route: 'lower' },
        { spec: enemy('shaman', names.shaman, hp(185), 40, 16, 2, arm(3)), count: 2, interval: 4.0, delay: 3.5, route: 'both' },
        { spec: enemy('runner', names.runner, hp(98), 88, 13, 1, arm(1)), count: 10, interval: 2.8, delay: 5.2, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(140), 52, 15, 1, arm(3)), count: 10, interval: 2.8, delay: 0.8, route: 'both' },
      ],
    },
    {
      index: 8,
      clearReward: 20,
      expectedPower: ep(7),
      restAfter: 4.8,
      groups: [
        { spec: enemy('elite', names.elite, hp(620), 46, 21, 3, arm(7)), count: 2, interval: 5.0, delay: 1.2, route: 'both' },
        { spec: enemy('shield', names.shield, hp(340), 35, 18, 2, arm(9)), count: 6, interval: 4.2, delay: 2.6, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(215), 41, 16, 2, arm(3)), count: 3, interval: 4.4, delay: 4.8, route: 'alternate' },
        { spec: enemy('grunt', names.grunt, hp(165), 52, 15, 1, arm(3)), count: 14, interval: 2.5, delay: 1.0, route: 'both' },
      ],
    },
    {
      index: 9,
      clearReward: 25,
      expectedPower: ep(8),
      restAfter: 4.8,
      groups: [
        { spec: enemy('elite', names.elite, hp(760), 46, 21, 3, arm(8)), count: 2, interval: 5.2, delay: 1.2, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(250), 41, 16, 2, arm(4)), count: 4, interval: 5.4, delay: 3.6, route: 'both' },
        { spec: enemy('runner', names.runner, hp(130), 90, 13, 1, arm(2)), count: 12, interval: 2.5, delay: 5.0, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(205), 53, 15, 1, arm(4)), count: 10, interval: 2.8, delay: 0.8, route: 'both' },
      ],
    },
    {
      index: 10,
      clearReward: 25,
      expectedPower: ep(9),
      restAfter: 5.0,
      groups: [
        { spec: enemy('elite', names.elite, hp(900), 47, 21, 3, arm(9)), count: 3, interval: 5.0, delay: 1.2, route: 'alternate' },
        { spec: enemy('shield', names.shield, hp(480), 35, 18, 2, arm(11)), count: 6, interval: 4.5, delay: 2.4, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(285), 41, 16, 2, arm(4)), count: 4, interval: 5.4, delay: 4.5, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(245), 54, 15, 1, arm(5)), count: 18, interval: 2.1, delay: 0.8, route: 'both' },
      ],
    },
    {
      index: 11,
      clearReward: 25,
      expectedPower: ep(10),
      restAfter: 5.0,
      groups: [
        { spec: enemy('elite', names.elite, hp(1080), 47, 21, 3, arm(10)), count: 3, interval: 5.2, delay: 1.2, route: 'alternate' },
        { spec: enemy('shaman', names.shaman, hp(320), 42, 16, 2, arm(5)), count: 5, interval: 3.6, delay: 3.2, route: 'alternate' },
        { spec: enemy('runner', names.runner, hp(165), 92, 13, 1, arm(2)), count: 14, interval: 2.3, delay: 4.6, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(285), 54, 15, 1, arm(5)), count: 12, interval: 2.5, delay: 0.8, route: 'both' },
      ],
    },
    {
      index: 12,
      clearReward: 25,
      expectedPower: ep(11),
      restAfter: 4.5,
      groups: [
        { spec: enemy('elite', names.elite, hp(1280), 48, 21, 3, arm(11)), count: 4, interval: 5.8, delay: 1.2, route: 'both' },
        { spec: enemy('shield', names.shield, hp(620), 36, 18, 2, arm(13)), count: 6, interval: 4.5, delay: 2.6, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(360), 42, 16, 2, arm(6)), count: 5, interval: 3.6, delay: 4.2, route: 'alternate' },
        { spec: enemy('runner', names.runner, hp(190), 94, 13, 1, arm(3)), count: 10, interval: 2.8, delay: 6.0, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(330), 55, 15, 1, arm(6)), count: 12, interval: 2.6, delay: 0.8, route: 'both' },
      ],
    },
  ];
}

function mirrorX(x: number): number {
  return VIEWBOX_WIDTH - x;
}

const level2Plateau: PlateauConfig = {
  x: mirrorX(level1Layout.plateau.x + level1Layout.plateau.width),
  y: level1Layout.plateau.y,
  width: level1Layout.plateau.width,
  height: level1Layout.plateau.height,
  cliffHeight: level1Layout.plateau.cliffHeight,
  sideSlope: { side: 'east', width: level1Layout.plateau.sideSlope.width },
  entryStairs: {
    from: { x: mirrorX(level1Layout.plateau.entryStairs.from.x), y: level1Layout.plateau.entryStairs.from.y },
    to: { x: mirrorX(level1Layout.plateau.entryStairs.to.x), y: level1Layout.plateau.entryStairs.to.y },
  },
  exitStairs: {
    from: { x: mirrorX(level1Layout.plateau.exitStairs.from.x), y: level1Layout.plateau.exitStairs.from.y },
    to: { x: mirrorX(level1Layout.plateau.exitStairs.to.x), y: level1Layout.plateau.exitStairs.to.y },
  },
};

const level2Routes: Record<RouteId, PathWaypoint[]> = {
  upper: level1Layout.routes.upper.map((p) => ({ x: mirrorX(p.x), y: p.y, elevation: p.elevation })),
  lower: level1Layout.routes.lower.map((p) => ({ x: mirrorX(p.x), y: p.y, elevation: p.elevation })),
};

const level2Slots: SlotConfig[] = level1Layout.slots.map((s) => ({
  x: mirrorX(s.x),
  y: s.y,
  elevation: s.elevation,
}));

const level3Plateau: PlateauConfig = {
  x: 220,
  y: 168,
  width: 346,
  height: 328,
  cliffHeight: 28,
  sideSlope: { side: 'west', width: 20 },
  entryStairs: { from: { x: 300, y: 118 }, to: { x: 300, y: 198 } },
  exitStairs: { from: { x: 518, y: 492 }, to: { x: 518, y: 576 } },
};

const level3Routes: Record<RouteId, PathWaypoint[]> = {
  upper: [
    { x: 300, y: 74, elevation: 0 },
    { x: 300, y: 118, elevation: 0 },
    { x: 300, y: 198, elevation: 1 },
    { x: 518, y: 198, elevation: 1 },
    { x: 518, y: 304, elevation: 1 },
    { x: 330, y: 304, elevation: 1 },
    { x: 330, y: 410, elevation: 1 },
    { x: 518, y: 410, elevation: 1 },
    { x: 518, y: 492, elevation: 0 },
    { x: 518, y: 576, elevation: 0 },
    { x: 300, y: 576, elevation: 0 },
    { x: 300, y: 668, elevation: 0 },
  ],
  lower: [
    { x: 300, y: 74, elevation: 0 },
    { x: 300, y: 118, elevation: 0 },
    { x: 76, y: 118, elevation: 0 },
    { x: 76, y: 250, elevation: 0 },
    { x: 164, y: 250, elevation: 0 },
    { x: 164, y: 392, elevation: 0 },
    { x: 76, y: 392, elevation: 0 },
    { x: 76, y: 576, elevation: 0 },
    { x: 300, y: 576, elevation: 0 },
    { x: 300, y: 668, elevation: 0 },
  ],
};

const level3Slots: SlotConfig[] = [
  { x: 156, y: 182, elevation: 0 },
  { x: 96, y: 321, elevation: 0 },
  { x: 142, y: 464, elevation: 0 },
  { x: 240, y: 632, elevation: 0 },
  { x: 360, y: 632, elevation: 0 },
  { x: 356, y: 251, elevation: 1 },
  { x: 458, y: 251, elevation: 1 },
  { x: 452, y: 357, elevation: 1 },
  { x: 266, y: 357, elevation: 1 },
  { x: 414, y: 468, elevation: 1 },
];

export const LEVELS: Record<LevelId, LevelConfig> = {
  1: {
    id: 1,
    name: '橡果林荫道',
    subtitle: '高地低谷双路 · 悬崖分叉攻防',
    artBadge: '手绘完全体',
    hasHandPaintedMap: true,
    theme: 'woodland',
    viewBox: { width: VIEWBOX_WIDTH, height: VIEWBOX_HEIGHT },
    roadWidth: level1Layout.roadWidth,
    slotRadius: level1Layout.slotRadius,
    routes: level1Layout.routes,
    plateau: level1Layout.plateau,
    slots: level1Layout.slots,
    initialSlots: level1Layout.initialSlots,
    bossRoute: 'upper',
    bossExpectedPower: 118.0,
    waves: buildThemedWaves(
      {
        grunt: '林地哥布林',
        runner: '狼骑哥布林',
        shield: '重甲盾兽人',
        shaman: '藤蔓萨满',
        elite: '冥符兽人',
      },
      1.0,
      0,
      1.0,
    ),
    boss: enemy('boss', '黑曜斧王', 5600, 26, 28, 12, 12),
    baseMaxHp: 20,
    startingCrystals: 10,
    eggFirstSpawnTicks: 210,
    eggIntervalTicksByWave: [552, 516, 480, 432, 396, 372, 348, 330, 318, 306, 300, 300],
    eggSpeed: 44,
  },
  2: {
    id: 2,
    name: '焦糖立交桥',
    subtitle: '镜像高台双路 · 东坡断崖夹击',
    artBadge: '经典路径 · 待精绘',
    hasHandPaintedMap: false,
    theme: 'caramel',
    viewBox: { width: VIEWBOX_WIDTH, height: VIEWBOX_HEIGHT },
    roadWidth: 44,
    slotRadius: 24,
    routes: level2Routes,
    plateau: level2Plateau,
    slots: level2Slots,
    initialSlots: [0, 5],
    bossRoute: 'upper',
    bossExpectedPower: 124.0,
    waves: buildThemedWaves(
      {
        grunt: '焦土哥布林',
        runner: '焦土狼骑',
        shield: '炙铁盾兽人',
        shaman: '炙藤萨满',
        elite: '炙符兽人',
      },
      1.1,
      1,
      1.05,
    ),
    boss: enemy('boss', '熔炉战王', 6400, 26, 29, 12, 13),
    baseMaxHp: 20,
    startingCrystals: 14,
    eggFirstSpawnTicks: 210,
    eggIntervalTicksByWave: [540, 504, 468, 426, 390, 366, 342, 324, 312, 306, 300, 300],
    eggSpeed: 44,
  },
  3: {
    id: 3,
    name: '霜刃螺旋堡',
    subtitle: '顶中分岔堡垒 · 西壕高地双线试炼',
    artBadge: '经典路径 · 待精绘',
    hasHandPaintedMap: false,
    theme: 'frost',
    viewBox: { width: VIEWBOX_WIDTH, height: VIEWBOX_HEIGHT },
    roadWidth: 44,
    slotRadius: 24,
    routes: level3Routes,
    plateau: level3Plateau,
    slots: level3Slots,
    initialSlots: [0, 5],
    bossRoute: 'upper',
    bossExpectedPower: 132.0,
    waves: buildThemedWaves(
      {
        grunt: '霜原哥布林',
        runner: '寒霜狼骑',
        shield: '寒铁盾兽人',
        shaman: '霜藤萨满',
        elite: '霜符兽人',
      },
      1.0,
      0,
      1.0,
    ),
    boss: enemy('boss', '凛铁战王', 6400, 26, 30, 14, 14),
    baseMaxHp: 20,
    startingCrystals: 18,
    eggFirstSpawnTicks: 204,
    eggIntervalTicksByWave: [528, 492, 456, 420, 384, 360, 336, 318, 312, 306, 300, 300],
    eggSpeed: 44,
  },
};

export const LEVEL_LIST: LevelConfig[] = [LEVELS[1], LEVELS[2], LEVELS[3]];

export function getLevelConfig(levelId: LevelId): LevelConfig {
  return LEVELS[levelId];
}
