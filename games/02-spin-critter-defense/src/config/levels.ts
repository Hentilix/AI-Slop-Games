import type { EnemySpec, LevelConfig, LevelId, Point, Wave } from '../sim/types.ts';
import { VIEWBOX_HEIGHT, VIEWBOX_WIDTH } from './constants.ts';
import level1LayoutJson from './level1-layout.json';

interface LayoutFile {
  width: number;
  height: number;
  roadWidth: number;
  slotRadius: number;
  enemyPath: Point[];
  slots: Point[];
  initialSlots: number[];
}

const level1Layout: LayoutFile = level1LayoutJson;

function enemy(
  kind: EnemySpec['kind'],
  name: string,
  maxHp: number,
  speed: number,
  radius: number,
  baseDamage: number,
  armor = 0,
): EnemySpec {
  let crystalDropMin = 1;
  let crystalDropMax = 2;
  if (kind === 'elite') {
    crystalDropMin = 3;
    crystalDropMax = 5;
  } else if (kind === 'boss') {
    crystalDropMin = 8;
    crystalDropMax = 10;
  }
  return {
    kind,
    name,
    maxHp,
    speed,
    radius,
    baseDamage,
    crystalDropMin,
    crystalDropMax,
    armor,
  };
}

function buildLevel1Waves(): Wave[] {
  const grunt1 = enemy('grunt', '橡果史莱姆', 34, 48, 15, 1, 0);
  const grunt2 = enemy('grunt', '橡果史莱姆', 52, 50, 15, 1, 1);
  const grunt3 = enemy('grunt', '橡果史莱姆', 86, 52, 15, 1, 2);
  const runner1 = enemy('runner', '疾风林兔', 44, 82, 13, 1, 0);
  const runner2 = enemy('runner', '疾风林兔', 72, 88, 13, 1, 1);
  const shield1 = enemy('shield', '橡木盾熊', 140, 35, 18, 2, 5);
  const shield2 = enemy('shield', '橡木盾熊', 235, 36, 18, 2, 8);
  const elite1 = enemy('elite', '林角狂兽', 360, 44, 21, 3, 5);
  const elite2 = enemy('elite', '林角狂兽', 500, 46, 21, 3, 7);

  return [
    { index: 1, groups: [{ spec: grunt1, count: 6, interval: 1.4, delay: 0.9 }], restAfter: 4.0 },
    { index: 2, groups: [{ spec: grunt1, count: 8, interval: 1.2, delay: 0.5 }], restAfter: 4.0 },
    {
      index: 3,
      groups: [
        { spec: grunt2, count: 6, interval: 1.15, delay: 0.4 },
        { spec: runner1, count: 4, interval: 1.05, delay: 2.0 },
      ],
      restAfter: 4.5,
    },
    {
      index: 4,
      groups: [
        { spec: shield1, count: 4, interval: 2.0, delay: 0.5 },
        { spec: grunt2, count: 6, interval: 1.05, delay: 1.2 },
      ],
      restAfter: 4.5,
    },
    {
      index: 5,
      groups: [
        { spec: runner2, count: 8, interval: 0.85, delay: 0.4 },
        { spec: shield1, count: 4, interval: 1.85, delay: 1.5 },
      ],
      restAfter: 4.5,
    },
    {
      index: 6,
      groups: [
        { spec: elite1, count: 2, interval: 3.0, delay: 0.5 },
        { spec: grunt3, count: 7, interval: 0.95, delay: 1.3 },
        { spec: runner2, count: 4, interval: 0.85, delay: 3.2 },
      ],
      restAfter: 4.8,
    },
    {
      index: 7,
      groups: [
        { spec: shield2, count: 5, interval: 1.7, delay: 0.4 },
        { spec: elite1, count: 2, interval: 3.0, delay: 1.8 },
        { spec: grunt3, count: 6, interval: 0.9, delay: 1.0 },
      ],
      restAfter: 5.0,
    },
    {
      index: 8,
      groups: [
        { spec: elite2, count: 3, interval: 2.6, delay: 0.5 },
        { spec: shield2, count: 5, interval: 1.5, delay: 1.2 },
        { spec: runner2, count: 7, interval: 0.78, delay: 2.2 },
      ],
      restAfter: 4.5,
    },
  ];
}

function buildLevel2Waves(): Wave[] {
  const grunt1 = enemy('grunt', '焦糖史莱姆', 40, 50, 15, 1, 0);
  const grunt2 = enemy('grunt', '焦糖史莱姆', 64, 52, 15, 1, 1);
  const grunt3 = enemy('grunt', '焦糖史莱姆', 102, 54, 15, 1, 3);
  const runner1 = enemy('runner', '糖霜疾兔', 50, 84, 13, 1, 0);
  const runner2 = enemy('runner', '糖霜疾兔', 84, 90, 13, 1, 1);
  const shield1 = enemy('shield', '饼干盾卫', 175, 35, 18, 2, 6);
  const shield2 = enemy('shield', '饼干盾卫', 285, 36, 18, 2, 9);
  const elite1 = enemy('elite', '熔糖角兽', 440, 44, 21, 3, 6);
  const elite2 = enemy('elite', '熔糖角兽', 620, 46, 21, 3, 8);

  return [
    { index: 1, groups: [{ spec: grunt1, count: 6, interval: 1.35, delay: 0.8 }], restAfter: 4.0 },
    {
      index: 2,
      groups: [
        { spec: grunt1, count: 6, interval: 1.2, delay: 0.4 },
        { spec: runner1, count: 4, interval: 1.1, delay: 2.2 },
      ],
      restAfter: 4.0,
    },
    {
      index: 3,
      groups: [
        { spec: shield1, count: 3, interval: 2.0, delay: 0.5 },
        { spec: grunt2, count: 6, interval: 1.05, delay: 1.2 },
      ],
      restAfter: 4.2,
    },
    {
      index: 4,
      groups: [
        { spec: runner1, count: 7, interval: 0.85, delay: 0.4 },
        { spec: grunt2, count: 5, interval: 1.0, delay: 1.6 },
      ],
      restAfter: 4.2,
    },
    {
      index: 5,
      groups: [
        { spec: elite1, count: 1, interval: 1.0, delay: 0.5 },
        { spec: shield1, count: 4, interval: 1.8, delay: 1.4 },
        { spec: grunt2, count: 6, interval: 1.0, delay: 2.0 },
      ],
      restAfter: 4.5,
    },
    {
      index: 6,
      groups: [
        { spec: runner2, count: 8, interval: 0.8, delay: 0.4 },
        { spec: elite1, count: 2, interval: 2.8, delay: 2.0 },
      ],
      restAfter: 4.5,
    },
    {
      index: 7,
      groups: [
        { spec: shield2, count: 4, interval: 1.75, delay: 0.4 },
        { spec: grunt3, count: 8, interval: 0.9, delay: 1.1 },
      ],
      restAfter: 4.5,
    },
    {
      index: 8,
      groups: [
        { spec: elite1, count: 2, interval: 2.6, delay: 0.5 },
        { spec: runner2, count: 7, interval: 0.8, delay: 1.5 },
        { spec: shield2, count: 4, interval: 1.7, delay: 2.4 },
      ],
      restAfter: 4.8,
    },
    {
      index: 9,
      groups: [
        { spec: elite2, count: 2, interval: 2.7, delay: 0.5 },
        { spec: shield2, count: 5, interval: 1.5, delay: 1.0 },
        { spec: grunt3, count: 8, interval: 0.85, delay: 2.0 },
      ],
      restAfter: 5.0,
    },
    {
      index: 10,
      groups: [
        { spec: elite2, count: 3, interval: 2.4, delay: 0.4 },
        { spec: runner2, count: 8, interval: 0.75, delay: 1.2 },
        { spec: shield2, count: 4, interval: 1.6, delay: 2.2 },
      ],
      restAfter: 4.5,
    },
  ];
}

function buildLevel3Waves(): Wave[] {
  const grunt1 = enemy('grunt', '霜晶史莱姆', 46, 52, 15, 1, 0);
  const grunt2 = enemy('grunt', '霜晶史莱姆', 74, 54, 15, 1, 2);
  const grunt3 = enemy('grunt', '霜晶史莱姆', 118, 56, 15, 1, 4);
  const runner1 = enemy('runner', '冰锋疾兔', 56, 86, 13, 1, 0);
  const runner2 = enemy('runner', '冰锋疾兔', 96, 92, 13, 1, 2);
  const shield1 = enemy('shield', '寒铁盾卫', 210, 36, 18, 2, 7);
  const shield2 = enemy('shield', '寒铁盾卫', 330, 37, 18, 2, 10);
  const elite1 = enemy('elite', '凛冬角兽', 520, 45, 21, 3, 7);
  const elite2 = enemy('elite', '凛冬角兽', 740, 47, 21, 3, 9);

  return [
    { index: 1, groups: [{ spec: grunt1, count: 6, interval: 1.35, delay: 0.8 }], restAfter: 4.0 },
    {
      index: 2,
      groups: [
        { spec: grunt1, count: 6, interval: 1.2, delay: 0.4 },
        { spec: runner1, count: 4, interval: 1.1, delay: 2.0 },
      ],
      restAfter: 4.0,
    },
    {
      index: 3,
      groups: [
        { spec: shield1, count: 3, interval: 2.0, delay: 0.4 },
        { spec: grunt2, count: 6, interval: 1.05, delay: 1.2 },
      ],
      restAfter: 4.2,
    },
    {
      index: 4,
      groups: [
        { spec: runner1, count: 8, interval: 0.8, delay: 0.4 },
        { spec: shield1, count: 3, interval: 1.9, delay: 1.5 },
      ],
      restAfter: 4.2,
    },
    {
      index: 5,
      groups: [
        { spec: elite1, count: 1, interval: 1.0, delay: 0.5 },
        { spec: grunt2, count: 8, interval: 0.95, delay: 1.2 },
      ],
      restAfter: 4.5,
    },
    {
      index: 6,
      groups: [
        { spec: shield1, count: 5, interval: 1.6, delay: 0.4 },
        { spec: runner2, count: 6, interval: 0.85, delay: 1.8 },
      ],
      restAfter: 4.5,
    },
    {
      index: 7,
      groups: [
        { spec: elite1, count: 2, interval: 2.6, delay: 0.4 },
        { spec: grunt3, count: 8, interval: 0.9, delay: 1.2 },
      ],
      restAfter: 4.5,
    },
    {
      index: 8,
      groups: [
        { spec: shield2, count: 4, interval: 1.7, delay: 0.4 },
        { spec: runner2, count: 8, interval: 0.78, delay: 1.4 },
      ],
      restAfter: 4.5,
    },
    {
      index: 9,
      groups: [
        { spec: elite1, count: 2, interval: 2.4, delay: 0.4 },
        { spec: shield2, count: 5, interval: 1.5, delay: 1.2 },
        { spec: grunt3, count: 7, interval: 0.85, delay: 2.0 },
      ],
      restAfter: 4.8,
    },
    {
      index: 10,
      groups: [
        { spec: elite2, count: 2, interval: 2.5, delay: 0.4 },
        { spec: runner2, count: 9, interval: 0.72, delay: 1.4 },
      ],
      restAfter: 4.8,
    },
    {
      index: 11,
      groups: [
        { spec: elite2, count: 2, interval: 2.4, delay: 0.4 },
        { spec: shield2, count: 5, interval: 1.45, delay: 1.0 },
        { spec: grunt3, count: 9, interval: 0.8, delay: 2.0 },
      ],
      restAfter: 5.0,
    },
    {
      index: 12,
      groups: [
        { spec: elite2, count: 3, interval: 2.2, delay: 0.4 },
        { spec: shield2, count: 5, interval: 1.4, delay: 1.2 },
        { spec: runner2, count: 8, interval: 0.75, delay: 2.2 },
      ],
      restAfter: 4.5,
    },
  ];
}

export const LEVELS: Record<LevelId, LevelConfig> = {
  1: {
    id: 1,
    name: '橡果林荫道',
    subtitle: '林间石板单轨 · 蛇形咽喉攻防',
    artBadge: '手绘完全体',
    hasHandPaintedMap: true,
    theme: 'woodland',
    viewBox: { width: VIEWBOX_WIDTH, height: VIEWBOX_HEIGHT },
    roadWidth: level1Layout.roadWidth,
    slotRadius: level1Layout.slotRadius,
    enemyPath: level1Layout.enemyPath,
    slots: level1Layout.slots,
    initialSlots: level1Layout.initialSlots,
    waves: buildLevel1Waves(),
    boss: enemy('boss', '黑橡大王', 1950, 27, 28, 12, 7),
    baseMaxHp: 20,
    startingCrystals: 10,
    eggFirstSpawnTicks: 90,
    eggSpawnIntervalTicks: 258,
    eggSpeed: 44,
    eggBaseHp: 38,
    eggHpPerWave: 8,
  },
  2: {
    id: 2,
    name: '焦糖立交桥',
    subtitle: '曲折拱桥单轨 · 多弯道交叉火力',
    artBadge: '经典路径 · 待精绘',
    hasHandPaintedMap: false,
    theme: 'caramel',
    viewBox: { width: VIEWBOX_WIDTH, height: VIEWBOX_HEIGHT },
    roadWidth: 44,
    slotRadius: 24,
    enemyPath: [
      { x: 96, y: 95 },
      { x: 420, y: 95 },
      { x: 420, y: 265 },
      { x: 140, y: 265 },
      { x: 140, y: 455 },
      { x: 475, y: 455 },
      { x: 475, y: 668 },
    ],
    slots: [
      { x: 210, y: 155 },
      { x: 355, y: 155 },
      { x: 275, y: 208 },
      { x: 482, y: 215 },
      { x: 205, y: 332 },
      { x: 355, y: 332 },
      { x: 265, y: 396 },
      { x: 412, y: 396 },
      { x: 412, y: 560 },
    ],
    initialSlots: [0, 2],
    waves: buildLevel2Waves(),
    boss: enemy('boss', '攻城重甲傀儡', 2850, 25, 30, 12, 8),
    baseMaxHp: 20,
    startingCrystals: 14,
    eggFirstSpawnTicks: 90,
    eggSpawnIntervalTicks: 260,
    eggSpeed: 45,
    eggBaseHp: 38,
    eggHpPerWave: 8,
  },
  3: {
    id: 3,
    name: '霜刃螺旋堡',
    subtitle: '向心螺旋单轨 · 终极高阶试炼',
    artBadge: '经典路径 · 待精绘',
    hasHandPaintedMap: false,
    theme: 'frost',
    viewBox: { width: VIEWBOX_WIDTH, height: VIEWBOX_HEIGHT },
    roadWidth: 44,
    slotRadius: 24,
    enemyPath: [
      { x: 110, y: 120 },
      { x: 485, y: 120 },
      { x: 485, y: 615 },
      { x: 115, y: 615 },
      { x: 115, y: 245 },
      { x: 365, y: 245 },
      { x: 365, y: 490 },
      { x: 245, y: 490 },
      { x: 245, y: 370 },
    ],
    slots: [
      { x: 235, y: 180 },
      { x: 395, y: 180 },
      { x: 425, y: 325 },
      { x: 425, y: 465 },
      { x: 365, y: 552 },
      { x: 215, y: 552 },
      { x: 178, y: 425 },
      { x: 178, y: 310 },
      { x: 305, y: 310 },
      { x: 305, y: 428 },
    ],
    initialSlots: [0, 1],
    waves: buildLevel3Waves(),
    boss: enemy('boss', '冰霜巨龙', 4200, 26, 30, 14, 10),
    baseMaxHp: 20,
    startingCrystals: 18,
    eggFirstSpawnTicks: 84,
    eggSpawnIntervalTicks: 246,
    eggSpeed: 46,
    eggBaseHp: 42,
    eggHpPerWave: 9,
  },
};

export const LEVEL_LIST: LevelConfig[] = [LEVELS[1], LEVELS[2], LEVELS[3]];

export function getLevelConfig(levelId: LevelId): LevelConfig {
  return LEVELS[levelId];
}
