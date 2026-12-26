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
import level2LayoutJson from './level2-layout.json';
import level3LayoutJson from './level3-layout.json';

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
const level2Layout = level2LayoutJson as LayoutFile;
const level3Layout = level3LayoutJson as LayoutFile;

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

const L1_EXPECTED_POWER = [
  2.0, 3.6, 6.2, 10.0, 15.5,
  22.5, 31.0, 42.0, 54.0, 68.0,
  84.0, 100.0, 118.0, 138.0, 160.0,
  186.0, 216.0, 248.0, 282.0, 320.0,
] as const;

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
    // Stage 1: Opening & Mechanics Intro (W1–W5)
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
    // Stage 2: Reviving Elites & Shaman Binding Escalation (W6–W10)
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
      clearReward: 20,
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
      clearReward: 20,
      expectedPower: ep(9),
      restAfter: 4.8,
      groups: [
        { spec: enemy('elite', names.elite, hp(900), 47, 21, 3, arm(9)), count: 2, interval: 5.2, delay: 1.2, route: 'both' },
        { spec: enemy('shield', names.shield, hp(480), 35, 18, 2, arm(11)), count: 6, interval: 4.4, delay: 2.4, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(290), 41, 16, 2, arm(4)), count: 4, interval: 5.2, delay: 4.4, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(245), 54, 15, 1, arm(5)), count: 16, interval: 2.2, delay: 0.8, route: 'both' },
      ],
    },
    // Stage 3: High-Pressure Tactical Rotation (W11–W15)
    {
      index: 11,
      clearReward: 25,
      expectedPower: ep(10),
      restAfter: 4.8,
      groups: [
        { spec: enemy('elite', names.elite, hp(1060), 47, 21, 3, arm(10)), count: 3, interval: 5.0, delay: 1.2, route: 'alternate' },
        { spec: enemy('shaman', names.shaman, hp(330), 42, 16, 2, arm(5)), count: 4, interval: 5.0, delay: 3.2, route: 'both' },
        { spec: enemy('runner', names.runner, hp(165), 92, 13, 1, arm(2)), count: 14, interval: 2.3, delay: 4.6, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(290), 54, 15, 1, arm(5)), count: 12, interval: 2.5, delay: 0.8, route: 'both' },
      ],
    },
    {
      index: 12,
      clearReward: 25,
      expectedPower: ep(11),
      restAfter: 4.8,
      groups: [
        { spec: enemy('elite', names.elite, hp(1240), 48, 21, 3, arm(11)), count: 3, interval: 5.0, delay: 1.2, route: 'alternate' },
        { spec: enemy('shield', names.shield, hp(620), 36, 18, 2, arm(13)), count: 6, interval: 4.4, delay: 2.6, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(380), 42, 16, 2, arm(6)), count: 4, interval: 5.0, delay: 4.2, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(340), 55, 15, 1, arm(6)), count: 14, interval: 2.3, delay: 0.8, route: 'both' },
      ],
    },
    {
      index: 13,
      clearReward: 25,
      expectedPower: ep(12),
      restAfter: 4.8,
      groups: [
        { spec: enemy('elite', names.elite, hp(1460), 48, 21, 3, arm(12)), count: 3, interval: 4.6, delay: 1.0, route: 'upper' },
        { spec: enemy('shield', names.shield, hp(760), 36, 18, 2, arm(15)), count: 6, interval: 2.8, delay: 2.2, route: 'upper' },
        { spec: enemy('shaman', names.shaman, hp(435), 42, 16, 2, arm(7)), count: 4, interval: 5.0, delay: 3.8, route: 'both' },
        { spec: enemy('runner', names.runner, hp(215), 92, 13, 1, arm(3)), count: 12, interval: 1.4, delay: 4.5, route: 'lower' },
      ],
    },
    {
      index: 14,
      clearReward: 25,
      expectedPower: ep(13),
      restAfter: 4.8,
      groups: [
        { spec: enemy('elite', names.elite, hp(1700), 48, 21, 3, arm(13)), count: 3, interval: 4.6, delay: 1.0, route: 'lower' },
        { spec: enemy('shaman', names.shaman, hp(500), 43, 16, 2, arm(8)), count: 6, interval: 4.4, delay: 3.0, route: 'both' },
        { spec: enemy('runner', names.runner, hp(255), 94, 13, 1, arm(4)), count: 16, interval: 2.1, delay: 4.2, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(430), 56, 15, 1, arm(8)), count: 14, interval: 2.3, delay: 0.8, route: 'both' },
      ],
    },
    {
      index: 15,
      clearReward: 25,
      expectedPower: ep(14),
      restAfter: 5.0,
      groups: [
        { spec: enemy('elite', names.elite, hp(1980), 49, 21, 3, arm(14)), count: 4, interval: 5.4, delay: 1.0, route: 'both' },
        { spec: enemy('shield', names.shield, hp(1020), 36, 18, 2, arm(17)), count: 8, interval: 3.8, delay: 2.2, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(565), 43, 16, 2, arm(9)), count: 5, interval: 3.4, delay: 3.8, route: 'alternate' },
        { spec: enemy('grunt', names.grunt, hp(500), 56, 15, 1, arm(9)), count: 14, interval: 2.3, delay: 0.8, route: 'both' },
      ],
    },
    // Stage 4: Endgame All-Out Assault (W16–W20)
    {
      index: 16,
      clearReward: 25,
      expectedPower: ep(15),
      restAfter: 5.0,
      groups: [
        { spec: enemy('elite', names.elite, hp(2280), 49, 21, 3, arm(15)), count: 4, interval: 5.2, delay: 1.0, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(640), 43, 16, 2, arm(10)), count: 6, interval: 4.4, delay: 2.8, route: 'both' },
        { spec: enemy('runner', names.runner, hp(320), 95, 13, 1, arm(5)), count: 16, interval: 2.1, delay: 4.0, route: 'both' },
        { spec: enemy('shield', names.shield, hp(1180), 37, 18, 2, arm(18)), count: 6, interval: 4.2, delay: 1.6, route: 'both' },
      ],
    },
    {
      index: 17,
      clearReward: 25,
      expectedPower: ep(16),
      restAfter: 5.0,
      groups: [
        { spec: enemy('elite', names.elite, hp(2640), 50, 21, 3, arm(17)), count: 4, interval: 5.2, delay: 1.0, route: 'both' },
        { spec: enemy('shield', names.shield, hp(1380), 37, 18, 2, arm(20)), count: 8, interval: 3.8, delay: 2.2, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(730), 44, 16, 2, arm(11)), count: 6, interval: 4.4, delay: 3.6, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(640), 57, 15, 1, arm(11)), count: 16, interval: 2.1, delay: 0.8, route: 'both' },
      ],
    },
    {
      index: 18,
      clearReward: 25,
      expectedPower: ep(17),
      restAfter: 5.0,
      groups: [
        { spec: enemy('elite', names.elite, hp(3040), 50, 21, 3, arm(18)), count: 4, interval: 5.0, delay: 1.0, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(830), 44, 16, 2, arm(12)), count: 6, interval: 4.4, delay: 2.8, route: 'both' },
        { spec: enemy('runner', names.runner, hp(390), 96, 13, 1, arm(6)), count: 18, interval: 1.9, delay: 3.8, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(740), 58, 15, 1, arm(12)), count: 14, interval: 2.2, delay: 0.8, route: 'both' },
      ],
    },
    {
      index: 19,
      clearReward: 25,
      expectedPower: ep(18),
      restAfter: 5.0,
      groups: [
        { spec: enemy('elite', names.elite, hp(3480), 51, 21, 3, arm(20)), count: 5, interval: 3.6, delay: 1.0, route: 'alternate' },
        { spec: enemy('shield', names.shield, hp(1700), 38, 18, 2, arm(22)), count: 8, interval: 3.8, delay: 2.2, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(950), 44, 16, 2, arm(13)), count: 6, interval: 4.4, delay: 3.4, route: 'both' },
        { spec: enemy('runner', names.runner, hp(445), 98, 13, 1, arm(7)), count: 14, interval: 2.2, delay: 4.6, route: 'both' },
      ],
    },
    {
      index: 20,
      clearReward: 25,
      expectedPower: ep(19),
      restAfter: 4.5,
      groups: [
        { spec: enemy('elite', names.elite, hp(3960), 51, 21, 3, arm(21)), count: 5, interval: 3.6, delay: 1.0, route: 'alternate' },
        { spec: enemy('shield', names.shield, hp(1960), 38, 18, 2, arm(24)), count: 8, interval: 3.8, delay: 2.2, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(1080), 45, 16, 2, arm(14)), count: 7, interval: 2.8, delay: 3.4, route: 'alternate' },
        { spec: enemy('runner', names.runner, hp(500), 98, 13, 1, arm(8)), count: 12, interval: 2.4, delay: 5.0, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(900), 58, 15, 1, arm(14)), count: 14, interval: 2.2, delay: 0.8, route: 'both' },
      ],
    },
  ];
}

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
    bossExpectedPower: 350.0,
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
    boss: enemy('boss', '黑曜斧王', 48000, 26, 28, 12, 26),
    baseMaxHp: 20,
    startingCrystals: 10,
    eggFirstSpawnTicks: 210,
    eggIntervalTicksByWave: [
      552, 516, 480, 432, 396,
      372, 348, 330, 318, 306,
      300, 300, 300, 300, 300,
      300, 300, 300, 300, 300,
    ],
    eggSpeed: 44,
  },
  2: {
    id: 2,
    name: '焦糖立交桥',
    subtitle: '镜像高台双路 · 东坡断崖夹击',
    artBadge: '手绘完全体',
    hasHandPaintedMap: true,
    theme: 'caramel',
    viewBox: { width: VIEWBOX_WIDTH, height: VIEWBOX_HEIGHT },
    roadWidth: level2Layout.roadWidth,
    slotRadius: level2Layout.slotRadius,
    routes: level2Layout.routes,
    plateau: level2Layout.plateau,
    slots: level2Layout.slots,
    initialSlots: level2Layout.initialSlots,
    bossRoute: 'upper',
    bossExpectedPower: 370.0,
    waves: buildThemedWaves(
      {
        grunt: '焦土哥布林',
        runner: '焦土狼骑',
        shield: '炙铁盾兽人',
        shaman: '炙藤萨满',
        elite: '炙符兽人',
      },
      1.08,
      1,
      1.05,
    ),
    boss: enemy('boss', '熔炉战王', 54000, 26, 29, 12, 28),
    baseMaxHp: 20,
    startingCrystals: 14,
    eggFirstSpawnTicks: 210,
    eggIntervalTicksByWave: [
      540, 504, 468, 426, 390,
      366, 342, 324, 312, 306,
      300, 300, 300, 300, 300,
      300, 300, 300, 300, 300,
    ],
    eggSpeed: 44,
  },
  3: {
    id: 3,
    name: '霜刃螺旋堡',
    subtitle: '顶中分岔堡垒 · 西壕高地双线试炼',
    artBadge: '手绘完全体',
    hasHandPaintedMap: true,
    theme: 'frost',
    viewBox: { width: VIEWBOX_WIDTH, height: VIEWBOX_HEIGHT },
    roadWidth: level3Layout.roadWidth,
    slotRadius: level3Layout.slotRadius,
    routes: level3Layout.routes,
    plateau: level3Layout.plateau,
    slots: level3Layout.slots,
    initialSlots: level3Layout.initialSlots,
    bossRoute: 'upper',
    bossExpectedPower: 385.0,
    waves: buildThemedWaves(
      {
        grunt: '霜原哥布林',
        runner: '寒霜狼骑',
        shield: '寒铁盾兽人',
        shaman: '霜藤萨满',
        elite: '霜符兽人',
      },
      1.12,
      1,
      1.08,
    ),
    boss: enemy('boss', '凛铁战王', 56000, 26, 30, 14, 30),
    baseMaxHp: 20,
    startingCrystals: 18,
    eggFirstSpawnTicks: 204,
    eggIntervalTicksByWave: [
      528, 492, 456, 420, 384,
      360, 336, 318, 312, 306,
      300, 300, 300, 300, 300,
      300, 300, 300, 300, 300,
    ],
    eggSpeed: 44,
  },
};

export const LEVEL_LIST: LevelConfig[] = [LEVELS[1], LEVELS[2], LEVELS[3]];

export function getLevelConfig(levelId: LevelId): LevelConfig {
  return LEVELS[levelId];
}
