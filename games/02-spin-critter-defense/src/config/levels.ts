import type { EnemySpec, LevelConfig, LevelId, Wave } from '../sim/types.ts';
import { VIEWBOX_HEIGHT, VIEWBOX_WIDTH } from './constants.ts';

function enemy(
  kind: EnemySpec['kind'],
  name: string,
  maxHp: number,
  speed: number,
  radius: number,
  baseDamage: number,
  crystalReward: number,
  armor = 0,
): EnemySpec {
  return { kind, name, maxHp, speed, radius, baseDamage, crystalReward, armor };
}

function buildLevel1Waves(): Wave[] {
  const grunt1 = enemy('grunt', '草帽史莱姆', 24, 46, 15, 1, 7, 0);
  const grunt2 = enemy('grunt', '草帽史莱姆', 38, 48, 15, 1, 8, 0);
  const grunt3 = enemy('grunt', '草帽史莱姆', 56, 50, 15, 1, 9, 0);
  const runner1 = enemy('runner', '疾风雪兔', 22, 76, 13, 1, 8, 0);
  const runner2 = enemy('runner', '疾风雪兔', 36, 80, 13, 1, 10, 0);
  const shield1 = enemy('shield', '木盾铁熊', 92, 34, 18, 2, 14, 3);
  const shield2 = enemy('shield', '木盾铁熊', 135, 35, 18, 2, 16, 4);
  const elite1 = enemy('elite', '雪角狂兽', 210, 42, 21, 3, 28, 3);
  const elite2 = enemy('elite', '雪角狂兽', 280, 44, 21, 3, 32, 4);

  return [
    { index: 1, groups: [{ spec: grunt1, count: 5, interval: 1.5, delay: 1.0 }], restAfter: 4.0 },
    { index: 2, groups: [{ spec: grunt1, count: 7, interval: 1.25, delay: 0.5 }], restAfter: 4.0 },
    {
      index: 3,
      groups: [
        { spec: grunt2, count: 5, interval: 1.2, delay: 0.4 },
        { spec: runner1, count: 4, interval: 1.1, delay: 2.2 },
      ],
      restAfter: 4.5,
    },
    {
      index: 4,
      groups: [
        { spec: shield1, count: 3, interval: 2.2, delay: 0.5 },
        { spec: grunt2, count: 6, interval: 1.1, delay: 1.2 },
      ],
      restAfter: 4.5,
    },
    {
      index: 5,
      groups: [
        { spec: runner2, count: 7, interval: 0.85, delay: 0.4 },
        { spec: shield1, count: 3, interval: 2.0, delay: 1.5 },
      ],
      restAfter: 4.5,
    },
    {
      index: 6,
      groups: [
        { spec: elite1, count: 1, interval: 1.0, delay: 0.5 },
        { spec: grunt3, count: 7, interval: 1.0, delay: 1.4 },
        { spec: runner2, count: 4, interval: 0.9, delay: 3.5 },
      ],
      restAfter: 5.0,
    },
    {
      index: 7,
      groups: [
        { spec: shield2, count: 4, interval: 1.8, delay: 0.4 },
        { spec: elite1, count: 2, interval: 3.2, delay: 2.0 },
        { spec: grunt3, count: 6, interval: 0.95, delay: 1.0 },
      ],
      restAfter: 5.0,
    },
    {
      index: 8,
      groups: [
        { spec: elite2, count: 2, interval: 2.8, delay: 0.5 },
        { spec: shield2, count: 4, interval: 1.6, delay: 1.2 },
        { spec: runner2, count: 7, interval: 0.8, delay: 2.4 },
      ],
      restAfter: 4.5,
    },
  ];
}

function buildLevel2Waves(): Wave[] {
  const grunt1 = enemy('grunt', '焦糖史莱姆', 30, 48, 15, 1, 8, 0);
  const grunt2 = enemy('grunt', '焦糖史莱姆', 48, 50, 15, 1, 9, 0);
  const grunt3 = enemy('grunt', '焦糖史莱姆', 74, 52, 15, 1, 10, 1);
  const runner1 = enemy('runner', '糖霜疾兔', 28, 78, 13, 1, 9, 0);
  const runner2 = enemy('runner', '糖霜疾兔', 46, 82, 13, 1, 11, 0);
  const shield1 = enemy('shield', '饼干盾卫', 120, 34, 18, 2, 16, 4);
  const shield2 = enemy('shield', '饼干盾卫', 180, 35, 18, 2, 19, 6);
  const elite1 = enemy('elite', '熔糖角兽', 280, 43, 21, 3, 32, 4);
  const elite2 = enemy('elite', '熔糖角兽', 380, 45, 21, 3, 38, 6);

  return [
    { index: 1, groups: [{ spec: grunt1, count: 6, interval: 1.4, delay: 0.8 }], restAfter: 4.0 },
    {
      index: 2,
      groups: [
        { spec: grunt1, count: 6, interval: 1.2, delay: 0.4 },
        { spec: runner1, count: 3, interval: 1.2, delay: 2.5 },
      ],
      restAfter: 4.0,
    },
    {
      index: 3,
      groups: [
        { spec: shield1, count: 3, interval: 2.1, delay: 0.5 },
        { spec: grunt2, count: 6, interval: 1.1, delay: 1.2 },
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
        { spec: elite1, count: 1, interval: 1.0, delay: 2.2 },
      ],
      restAfter: 4.5,
    },
    {
      index: 7,
      groups: [
        { spec: shield2, count: 4, interval: 1.8, delay: 0.4 },
        { spec: grunt3, count: 8, interval: 0.9, delay: 1.1 },
      ],
      restAfter: 4.5,
    },
    {
      index: 8,
      groups: [
        { spec: elite1, count: 2, interval: 2.6, delay: 0.5 },
        { spec: runner2, count: 7, interval: 0.8, delay: 1.5 },
        { spec: shield2, count: 3, interval: 1.8, delay: 2.4 },
      ],
      restAfter: 4.8,
    },
    {
      index: 9,
      groups: [
        { spec: elite2, count: 2, interval: 2.8, delay: 0.5 },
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
  const grunt1 = enemy('grunt', '霜晶史莱姆', 36, 50, 15, 1, 9, 0);
  const grunt2 = enemy('grunt', '霜晶史莱姆', 60, 52, 15, 1, 10, 1);
  const grunt3 = enemy('grunt', '霜晶史莱姆', 92, 54, 15, 1, 12, 2);
  const runner1 = enemy('runner', '冰锋疾兔', 34, 80, 13, 1, 10, 0);
  const runner2 = enemy('runner', '冰锋疾兔', 58, 86, 13, 1, 12, 0);
  const shield1 = enemy('shield', '寒铁盾卫', 150, 35, 18, 2, 18, 5);
  const shield2 = enemy('shield', '寒铁盾卫', 230, 36, 18, 2, 22, 7);
  const elite1 = enemy('elite', '凛冬角兽', 340, 44, 21, 3, 36, 5);
  const elite2 = enemy('elite', '凛冬角兽', 480, 46, 21, 3, 44, 7);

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
    name: '雪松双轨镇',
    subtitle: '发夹双轨 · 上下双咽喉位',
    theme: 'cedar',
    viewBox: { width: VIEWBOX_WIDTH, height: VIEWBOX_HEIGHT },
    enemyPath: [
      { x: 90, y: 95 },
      { x: 485, y: 95 },
      { x: 485, y: 290 },
      { x: 115, y: 290 },
      { x: 115, y: 510 },
      { x: 485, y: 510 },
      { x: 485, y: 665 },
    ],
    belts: [
      [
        { x: 525, y: 195 },
        { x: 190, y: 195 },
        { x: 190, y: 400 },
        { x: 510, y: 400 },
      ],
    ],
    slots: [
      { x: 225, y: 145 },
      { x: 365, y: 145 },
      { x: 260, y: 242 },
      { x: 400, y: 242 },
      { x: 280, y: 345 },
      { x: 445, y: 345 },
      { x: 240, y: 455 },
      { x: 385, y: 455 },
      { x: 415, y: 595 },
    ],
    initialSlotIndex: 0,
    waves: buildLevel1Waves(),
    boss: enemy('boss', '雪怪领主', 960, 26, 28, 10, 90, 3),
    baseMaxHp: 20,
    startingCrystals: 45,
    beltSpawnInterval: 3.1,
    beltSpeed: 38,
  },
  2: {
    id: 2,
    name: '焦糖立交桥',
    subtitle: 'S 形左轨 · 中段交汇资源带',
    theme: 'caramel',
    viewBox: { width: VIEWBOX_WIDTH, height: VIEWBOX_HEIGHT },
    enemyPath: [
      { x: 95, y: 85 },
      { x: 335, y: 85 },
      { x: 335, y: 285 },
      { x: 95, y: 285 },
      { x: 95, y: 485 },
      { x: 355, y: 485 },
      { x: 355, y: 665 },
    ],
    belts: [
      [
        { x: 525, y: 185 },
        { x: 210, y: 185 },
        { x: 210, y: 385 },
        { x: 495, y: 385 },
        { x: 495, y: 575 },
        { x: 220, y: 575 },
      ],
    ],
    slots: [
      { x: 258, y: 135 },
      { x: 425, y: 135 },
      { x: 272, y: 235 },
      { x: 152, y: 335 },
      { x: 295, y: 335 },
      { x: 430, y: 335 },
      { x: 215, y: 435 },
      { x: 398, y: 435 },
      { x: 285, y: 535 },
    ],
    initialSlotIndex: 0,
    waves: buildLevel2Waves(),
    boss: enemy('boss', '攻城重甲傀儡', 1550, 24, 30, 12, 110, 5),
    baseMaxHp: 20,
    startingCrystals: 55,
    beltSpawnInterval: 2.9,
    beltSpeed: 40,
  },
  3: {
    id: 3,
    name: '霜刃螺旋堡',
    subtitle: '内环螺旋怪道 · 外环双段输送带',
    theme: 'frost',
    viewBox: { width: VIEWBOX_WIDTH, height: VIEWBOX_HEIGHT },
    enemyPath: [
      { x: 180, y: 155 },
      { x: 445, y: 155 },
      { x: 445, y: 565 },
      { x: 155, y: 565 },
      { x: 155, y: 250 },
      { x: 350, y: 250 },
      { x: 350, y: 470 },
      { x: 250, y: 470 },
      { x: 250, y: 360 },
    ],
    belts: [
      [
        { x: 65, y: 595 },
        { x: 65, y: 65 },
        { x: 505, y: 65 },
      ],
      [
        { x: 535, y: 130 },
        { x: 535, y: 655 },
        { x: 105, y: 655 },
      ],
    ],
    slots: [
      { x: 230, y: 110 },
      { x: 385, y: 110 },
      { x: 490, y: 255 },
      { x: 490, y: 460 },
      { x: 385, y: 610 },
      { x: 220, y: 610 },
      { x: 110, y: 460 },
      { x: 110, y: 255 },
      { x: 398, y: 360 },
      { x: 202, y: 360 },
    ],
    initialSlotIndex: 0,
    waves: buildLevel3Waves(),
    boss: enemy('boss', '冰霜巨龙', 2350, 25, 30, 14, 130, 5),
    baseMaxHp: 20,
    startingCrystals: 65,
    beltSpawnInterval: 2.75,
    beltSpeed: 42,
  },
};

export const LEVEL_LIST: LevelConfig[] = [LEVELS[1], LEVELS[2], LEVELS[3]];

export function getLevelConfig(levelId: LevelId): LevelConfig {
  return LEVELS[levelId];
}
