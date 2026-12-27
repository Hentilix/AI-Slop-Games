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
  const crystalDrop = kind === 'boss' ? 10 : kind === 'elite' ? 2 : 0;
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
  2.0, 3.6, 5.8, 8.5, 11.5,
  16.0, 22.0, 29.0, 38.0, 48.0,
  59.0, 71.0, 84.0, 99.0, 115.0,
  133.0, 153.0, 175.0, 199.0, 225.0,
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
  speedMult: number,
  armorOffset: number,
  expectedPowerMult: number,
): Wave[] {
  const hp = (v: number) => Math.round(v * hpMult);
  const speed = (v: number) => Number((v * speedMult).toFixed(2));
  const arm = (v: number) => v + armorOffset;
  const ep = (idx: number) => Number((L1_EXPECTED_POWER[idx] * expectedPowerMult).toFixed(1));

  return [
    {
      index: 1,
      clearReward: 14,
      expectedPower: ep(0),
      restAfter: 4,
      groups: [
        { spec: enemy('shield', names.shield, hp(135), speed(26), 18, 2, arm(2)), count: 1, interval: 1, delay: 0, route: 'lower' },
        { spec: enemy('grunt', names.grunt, hp(46), speed(50), 15, 1, arm(0)), count: 7, interval: 2.1, delay: 1, route: 'alternate' },
      ],
    },
    {
      index: 2,
      clearReward: 14,
      expectedPower: ep(1),
      restAfter: 4,
      groups: [
        { spec: enemy('shield', names.shield, hp(145), speed(28), 18, 2, arm(2)), count: 2, interval: 1, delay: 0.3, route: 'alternate' },
        { spec: enemy('runner', names.runner, hp(45), speed(76), 13, 1, arm(0)), count: 4, interval: 3, delay: 4, route: 'alternate' },
        { spec: enemy('grunt', names.grunt, hp(52), speed(50), 15, 1, arm(0)), count: 6, interval: 2.5, delay: 1, route: 'alternate' },
      ],
    },
    {
      index: 3,
      clearReward: 14,
      expectedPower: ep(2),
      restAfter: 4,
      groups: [
        { spec: enemy('shield', names.shield, hp(160), speed(29), 18, 2, arm(3)), count: 3, interval: 5, delay: 0.3, route: 'alternate' },
        { spec: enemy('runner', names.runner, hp(52), speed(80), 13, 1, arm(0)), count: 4, interval: 3, delay: 4, route: 'alternate' },
        { spec: enemy('grunt', names.grunt, hp(60), speed(50), 15, 1, arm(1)), count: 7, interval: 2.1, delay: 1, route: 'alternate' },
      ],
    },
    {
      index: 4,
      clearReward: 14,
      expectedPower: ep(3),
      restAfter: 4,
      groups: [
        { spec: enemy('elite', names.elite, hp(340), speed(39), 21, 3, arm(4)), count: 1, interval: 1, delay: 1, route: 'lower' },
        { spec: enemy('shield', names.shield, hp(180), speed(30), 18, 2, arm(4)), count: 2, interval: 1, delay: 0.5, route: 'alternate' },
        { spec: enemy('runner', names.runner, hp(60), speed(82), 13, 1, arm(0)), count: 4, interval: 3, delay: 4, route: 'alternate' },
        { spec: enemy('grunt', names.grunt, hp(75), speed(50), 15, 1, arm(1)), count: 8, interval: 1.9, delay: 1, route: 'alternate' },
      ],
    },
    {
      index: 5,
      clearReward: 14,
      expectedPower: ep(4),
      restAfter: 4,
      groups: [
        { spec: enemy('elite', names.elite, hp(360), speed(28), 21, 3, arm(4)), count: 1, interval: 3, delay: 1, route: 'alternate' },
        { spec: enemy('shield', names.shield, hp(200), speed(30), 18, 2, arm(5)), count: 2, interval: 4, delay: 1.6, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(125), speed(37), 16, 2, arm(2)), count: 2, interval: 5, delay: 3, route: 'both' },
        { spec: enemy('runner', names.runner, hp(65), speed(76), 13, 1, arm(1)), count: 4, interval: 10.0, delay: 4, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(85), speed(50), 15, 1, arm(2)), count: 8, interval: 5.33, delay: 0.8, route: 'both' },
      ],
    },
    {
      index: 6,
      clearReward: 14,
      expectedPower: ep(5),
      restAfter: 4,
      groups: [
        { spec: enemy('elite', names.elite, hp(390), speed(28), 21, 3, arm(5)), count: 1, interval: 3, delay: 1, route: 'alternate' },
        { spec: enemy('shield', names.shield, hp(235), speed(30), 18, 2, arm(6)), count: 2, interval: 4, delay: 1.6, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(145), speed(37), 16, 2, arm(2)), count: 2, interval: 5, delay: 3, route: 'both' },
        { spec: enemy('runner', names.runner, hp(73), speed(77), 13, 1, arm(1)), count: 4, interval: 10.0, delay: 4, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(105), speed(50), 15, 1, arm(2)), count: 8, interval: 5.33, delay: 0.8, route: 'both' },
      ],
    },
    {
      index: 7,
      clearReward: 14,
      expectedPower: ep(6),
      restAfter: 4,
      groups: [
        { spec: enemy('elite', names.elite, hp(435), speed(28), 21, 3, arm(6)), count: 1, interval: 3, delay: 1, route: 'alternate' },
        { spec: enemy('shield', names.shield, hp(275), speed(31), 18, 2, arm(7)), count: 2, interval: 4, delay: 1.6, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(165), speed(38), 16, 2, arm(3)), count: 2, interval: 5, delay: 3, route: 'both' },
        { spec: enemy('runner', names.runner, hp(82), speed(78), 13, 1, arm(2)), count: 4, interval: 10.0, delay: 4, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(125), speed(51), 15, 1, arm(3)), count: 8, interval: 5.33, delay: 0.8, route: 'both' },
      ],
    },
    {
      index: 8,
      clearReward: 14,
      expectedPower: ep(7),
      restAfter: 4,
      groups: [
        { spec: enemy('elite', names.elite, hp(490), speed(28), 21, 3, arm(7)), count: 2, interval: 3, delay: 1, route: 'both' },
        { spec: enemy('shield', names.shield, hp(320), speed(31), 18, 2, arm(8)), count: 2, interval: 4, delay: 1.6, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(190), speed(38), 16, 2, arm(3)), count: 2, interval: 5, delay: 3, route: 'both' },
        { spec: enemy('runner', names.runner, hp(94), speed(79), 13, 1, arm(2)), count: 4, interval: 10.0, delay: 4, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(150), speed(51), 15, 1, arm(3)), count: 8, interval: 5.33, delay: 0.8, route: 'both' },
      ],
    },
    {
      index: 9,
      clearReward: 14,
      expectedPower: ep(8),
      restAfter: 4,
      groups: [
        { spec: enemy('elite', names.elite, hp(555), speed(29), 21, 3, arm(8)), count: 2, interval: 3, delay: 1, route: 'both' },
        { spec: enemy('shield', names.shield, hp(370), speed(32), 18, 2, arm(9)), count: 2, interval: 4, delay: 1.6, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(220), speed(39), 16, 2, arm(4)), count: 2, interval: 5, delay: 3, route: 'both' },
        { spec: enemy('runner', names.runner, hp(107), speed(80), 13, 1, arm(3)), count: 4, interval: 10.0, delay: 4, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(180), speed(52), 15, 1, arm(4)), count: 10, interval: 4.0, delay: 0.8, route: 'both' },
      ],
    },
    {
      index: 10,
      clearReward: 14,
      expectedPower: ep(9),
      restAfter: 4,
      groups: [
        { spec: enemy('elite', names.elite, hp(630), speed(29), 21, 3, arm(9)), count: 2, interval: 3, delay: 1, route: 'both' },
        { spec: enemy('shield', names.shield, hp(430), speed(32), 18, 2, arm(10)), count: 2, interval: 4, delay: 1.6, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(255), speed(39), 16, 2, arm(4)), count: 2, interval: 5, delay: 3, route: 'both' },
        { spec: enemy('runner', names.runner, hp(121), speed(81), 13, 1, arm(3)), count: 6, interval: 5.0, delay: 4, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(215), speed(52), 15, 1, arm(4)), count: 10, interval: 4.0, delay: 0.8, route: 'both' },
      ],
    },
    {
      index: 11,
      clearReward: 18,
      expectedPower: ep(10),
      restAfter: 5,
      groups: [
        { spec: enemy('elite', names.elite, hp(730), speed(29), 21, 3, arm(10)), count: 2, interval: 3, delay: 1, route: 'both' },
        { spec: enemy('shield', names.shield, hp(500), speed(33), 18, 2, arm(11)), count: 4, interval: 4, delay: 1.6, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(295), speed(40), 16, 2, arm(5)), count: 2, interval: 5, delay: 8, route: 'both' },
        { spec: enemy('runner', names.runner, hp(139), speed(82), 13, 1, arm(4)), count: 6, interval: 5.0, delay: 4, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(250), speed(53), 15, 1, arm(5)), count: 10, interval: 4.0, delay: 0.8, route: 'both' },
      ],
    },
    {
      index: 12,
      clearReward: 18,
      expectedPower: ep(11),
      restAfter: 5,
      groups: [
        { spec: enemy('elite', names.elite, hp(850), speed(29), 21, 3, arm(11)), count: 3, interval: 3, delay: 1, route: 'alternate' },
        { spec: enemy('shield', names.shield, hp(580), speed(33), 18, 2, arm(12)), count: 4, interval: 4, delay: 1.6, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(345), speed(40), 16, 2, arm(5)), count: 2, interval: 5, delay: 8, route: 'both' },
        { spec: enemy('runner', names.runner, hp(160), speed(83), 13, 1, arm(4)), count: 6, interval: 5.0, delay: 4, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(290), speed(53), 15, 1, arm(5)), count: 10, interval: 4.0, delay: 0.8, route: 'both' },
      ],
    },
    {
      index: 13,
      clearReward: 18,
      expectedPower: ep(12),
      restAfter: 5,
      groups: [
        { spec: enemy('elite', names.elite, hp(990), speed(30), 21, 3, arm(12)), count: 3, interval: 3, delay: 1, route: 'alternate' },
        { spec: enemy('shield', names.shield, hp(670), speed(34), 18, 2, arm(13)), count: 4, interval: 4, delay: 1.6, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(405), speed(41), 16, 2, arm(6)), count: 2, interval: 5, delay: 8, route: 'both' },
        { spec: enemy('runner', names.runner, hp(185), speed(84), 13, 1, arm(5)), count: 6, interval: 5.0, delay: 4, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(335), speed(54), 15, 1, arm(6)), count: 12, interval: 3.2, delay: 0.8, route: 'both' },
      ],
    },
    {
      index: 14,
      clearReward: 18,
      expectedPower: ep(13),
      restAfter: 5,
      groups: [
        { spec: enemy('elite', names.elite, hp(1150), speed(30), 21, 3, arm(13)), count: 3, interval: 3, delay: 1, route: 'alternate' },
        { spec: enemy('shield', names.shield, hp(770), speed(34), 18, 2, arm(14)), count: 4, interval: 4, delay: 1.6, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(475), speed(41), 16, 2, arm(6)), count: 2, interval: 5, delay: 8, route: 'both' },
        { spec: enemy('runner', names.runner, hp(215), speed(85), 13, 1, arm(5)), count: 6, interval: 5.0, delay: 4, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(390), speed(54), 15, 1, arm(6)), count: 12, interval: 3.2, delay: 0.8, route: 'both' },
      ],
    },
    {
      index: 15,
      clearReward: 18,
      expectedPower: ep(14),
      restAfter: 5,
      groups: [
        { spec: enemy('elite', names.elite, hp(1340), speed(30), 21, 3, arm(14)), count: 3, interval: 3, delay: 1, route: 'alternate' },
        { spec: enemy('shield', names.shield, hp(880), speed(35), 18, 2, arm(15)), count: 4, interval: 4, delay: 1.6, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(560), speed(42), 16, 2, arm(7)), count: 2, interval: 5, delay: 8, route: 'both' },
        { spec: enemy('runner', names.runner, hp(250), speed(86), 13, 1, arm(6)), count: 8, interval: 3.33, delay: 4, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(450), speed(55), 15, 1, arm(7)), count: 12, interval: 3.2, delay: 0.8, route: 'both' },
      ],
    },
    {
      index: 16,
      clearReward: 18,
      expectedPower: ep(15),
      restAfter: 5,
      groups: [
        { spec: enemy('elite', names.elite, hp(1560), speed(30), 21, 3, arm(15)), count: 4, interval: 3, delay: 1, route: 'both' },
        { spec: enemy('shield', names.shield, hp(1000), speed(35), 18, 2, arm(16)), count: 4, interval: 4, delay: 1.6, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(655), speed(42), 16, 2, arm(7)), count: 2, interval: 5, delay: 8, route: 'both' },
        { spec: enemy('runner', names.runner, hp(289), speed(87), 13, 1, arm(6)), count: 8, interval: 3.33, delay: 4, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(520), speed(55), 15, 1, arm(7)), count: 12, interval: 3.2, delay: 0.8, route: 'both' },
      ],
    },
    {
      index: 17,
      clearReward: 18,
      expectedPower: ep(16),
      restAfter: 5,
      groups: [
        { spec: enemy('elite', names.elite, hp(1820), speed(31), 21, 3, arm(16)), count: 4, interval: 3, delay: 1, route: 'both' },
        { spec: enemy('shield', names.shield, hp(1120), speed(36), 18, 2, arm(17)), count: 6, interval: 4, delay: 1.6, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(765), speed(43), 16, 2, arm(8)), count: 2, interval: 5, delay: 8, route: 'both' },
        { spec: enemy('runner', names.runner, hp(332), speed(88), 13, 1, arm(7)), count: 8, interval: 3.33, delay: 4, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(600), speed(56), 15, 1, arm(8)), count: 14, interval: 2.67, delay: 0.8, route: 'both' },
      ],
    },
    {
      index: 18,
      clearReward: 18,
      expectedPower: ep(17),
      restAfter: 5,
      groups: [
        { spec: enemy('elite', names.elite, hp(2120), speed(31), 21, 3, arm(17)), count: 4, interval: 3, delay: 1, route: 'both' },
        { spec: enemy('shield', names.shield, hp(1250), speed(36), 18, 2, arm(18)), count: 6, interval: 4, delay: 1.6, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(890), speed(43), 16, 2, arm(8)), count: 2, interval: 5, delay: 8, route: 'both' },
        { spec: enemy('runner', names.runner, hp(380), speed(89), 13, 1, arm(7)), count: 8, interval: 3.33, delay: 4, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(690), speed(56), 15, 1, arm(8)), count: 14, interval: 2.67, delay: 0.8, route: 'both' },
      ],
    },
    {
      index: 19,
      clearReward: 18,
      expectedPower: ep(18),
      restAfter: 5,
      groups: [
        { spec: enemy('elite', names.elite, hp(2460), speed(31), 21, 3, arm(18)), count: 5, interval: 3, delay: 1, route: 'alternate' },
        { spec: enemy('shield', names.shield, hp(1380), speed(37), 18, 2, arm(19)), count: 6, interval: 4, delay: 1.6, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(1030), speed(44), 16, 2, arm(9)), count: 2, interval: 5, delay: 8, route: 'both' },
        { spec: enemy('runner', names.runner, hp(435), speed(90), 13, 1, arm(8)), count: 8, interval: 3.33, delay: 4, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(790), speed(57), 15, 1, arm(9)), count: 14, interval: 2.67, delay: 0.8, route: 'both' },
      ],
    },
    {
      index: 20,
      clearReward: 18,
      expectedPower: ep(19),
      restAfter: 5,
      groups: [
        { spec: enemy('elite', names.elite, hp(2850), speed(31), 21, 3, arm(19)), count: 5, interval: 3, delay: 1, route: 'alternate' },
        { spec: enemy('shield', names.shield, hp(1520), speed(37), 18, 2, arm(20)), count: 6, interval: 4, delay: 1.6, route: 'both' },
        { spec: enemy('shaman', names.shaman, hp(1180), speed(44), 16, 2, arm(9)), count: 2, interval: 5, delay: 8, route: 'both' },
        { spec: enemy('runner', names.runner, hp(500), speed(91), 13, 1, arm(8)), count: 10, interval: 2.5, delay: 4, route: 'both' },
        { spec: enemy('grunt', names.grunt, hp(900), speed(57), 15, 1, arm(9)), count: 14, interval: 2.67, delay: 0.8, route: 'both' },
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
    bossExpectedPower: 250,
    waves: buildThemedWaves(
      {
        grunt: '林地哥布林',
        runner: '狼骑哥布林',
        shield: '重甲盾兽人',
        shaman: '藤蔓萨满',
        elite: '冥符兽人',
      },
      1,
      1,
      0,
      1,
    ),
    boss: enemy('boss', '黑曜斧王', 34000, 28, 28, 12, 22),
    baseMaxHp: 10,
    startingCrystals: 10,
    eggFirstSpawnTicks: 240,
    eggIntervalTicksByWave: [
      600, 589, 578, 567, 556,
      545, 534, 523, 512, 501,
      489, 478, 467, 456, 445,
      434, 423, 412, 401, 390,
    ],
    eggSpeed: 48,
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
    bossExpectedPower: 275,
    waves: buildThemedWaves(
      {
        grunt: '焦土哥布林',
        runner: '焦土狼骑',
        shield: '炙铁盾兽人',
        shaman: '炙藤萨满',
        elite: '炙符兽人',
      },
      1.18,
      1.06,
      2,
      1.1,
    ),
    boss: enemy('boss', '熔炉战王', 42000, 30, 29, 12, 26),
    baseMaxHp: 8,
    startingCrystals: 8,
    eggFirstSpawnTicks: 260,
    eggIntervalTicksByWave: [
      620, 609, 597, 586, 575,
      563, 552, 541, 529, 518,
      507, 496, 484, 473, 462,
      450, 439, 428, 416, 405,
    ],
    eggSpeed: 52,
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
    bossExpectedPower: 300,
    waves: buildThemedWaves(
      {
        grunt: '霜原哥布林',
        runner: '寒霜狼骑',
        shield: '寒铁盾兽人',
        shaman: '霜藤萨满',
        elite: '霜符兽人',
      },
      1.34,
      1.12,
      4,
      1.2,
    ),
    boss: enemy('boss', '凛铁战王', 50000, 32, 30, 14, 30),
    baseMaxHp: 6,
    startingCrystals: 6,
    eggFirstSpawnTicks: 280,
    eggIntervalTicksByWave: [
      640, 628, 617, 605, 594,
      582, 571, 559, 547, 536,
      524, 513, 501, 489, 478,
      466, 455, 443, 432, 420,
    ],
    eggSpeed: 55,
  },
};

export const LEVEL_LIST: LevelConfig[] = [LEVELS[1], LEVELS[2], LEVELS[3]];

export function getLevelConfig(levelId: LevelId): LevelConfig {
  return LEVELS[levelId];
}
