import { solveLevel } from './sim';
import type { LevelDef, MonsterKind, RoomDef, RoomEntity, TowerDef } from './types';

export const CAMPAIGN_LEVELS: LevelDef[] = [
  {
    id: 'lvl-1',
    index: 1,
    name: '试炼石塔',
    subtitle: 'First Steps · 吸收战力',
    startPower: 10,
    towers: [
      {
        id: 't1',
        name: '哨戒塔',
        theme: 'stone',
        rooms: [
          { id: 'r1-1', entities: [{ type: 'monster', kind: 'goblin', value: 6 }] },
          { id: 'r1-2', entities: [{ type: 'monster', kind: 'orc', value: 35 }] },
          { id: 'r1-3', entities: [{ type: 'add', value: 5 }] },
          { id: 'r1-4', entities: [{ type: 'monster', kind: 'skeleton', value: 18 }] },
        ],
      },
    ],
  },
  {
    id: 'lvl-2',
    index: 2,
    name: '战旗倍增',
    subtitle: 'Banner of Might · 善用 ×2',
    startPower: 12,
    towers: [
      {
        id: 't1',
        name: '军械塔',
        theme: 'stone',
        rooms: [
          { id: 'r2-1', entities: [{ type: 'monster', kind: 'goblin', value: 9 }] },
          { id: 'r2-2', entities: [{ type: 'mul', value: 2 }] },
          { id: 'r2-3', entities: [{ type: 'sword', value: 10 }] },
          { id: 'r2-4', entities: [{ type: 'monster', kind: 'skeleton', value: 25 }] },
          { id: 'r2-5', entities: [{ type: 'monster', kind: 'knight', value: 95 }] },
        ],
      },
    ],
  },
  {
    id: 'lvl-3',
    index: 3,
    name: '双塔抉择',
    subtitle: 'Twin Towers · 护盾与双线',
    startPower: 15,
    towers: [
      {
        id: 't1',
        name: '左哨塔',
        theme: 'stone',
        rooms: [
          { id: 'r3-1', entities: [{ type: 'monster', kind: 'goblin', value: 12 }] },
          { id: 'r3-2', entities: [{ type: 'shield', value: 6 }] },
          { id: 'r3-3', entities: [{ type: 'monster', kind: 'orc', value: 65 }] },
        ],
      },
      {
        id: 't2',
        name: '右堡垒',
        theme: 'crimson',
        rooms: [
          { id: 'r3-4', entities: [{ type: 'monster', kind: 'skeleton', value: 33 }] },
          { id: 'r3-5', entities: [{ type: 'mul', value: 2 }] },
          { id: 'r3-6', entities: [{ type: 'monster', kind: 'knight', value: 180 }] },
        ],
      },
    ],
  },
  {
    id: 'lvl-4',
    index: 4,
    name: '诅咒军械库',
    subtitle: 'Cursed Armory · 陷阱与权衡',
    startPower: 20,
    towers: [
      {
        id: 't1',
        name: '咒印塔',
        theme: 'shadow',
        rooms: [
          { id: 'r4-1', entities: [{ type: 'monster', kind: 'goblin', value: 15 }] },
          {
            id: 'r4-2',
            entities: [
              { type: 'sub', value: 12 },
              { type: 'mul', value: 2 },
            ],
          },
          { id: 'r4-3', entities: [{ type: 'sword', value: 18 }] },
          { id: 'r4-4', entities: [{ type: 'monster', kind: 'orc', value: 80 }] },
        ],
      },
      {
        id: 't2',
        name: '藏宝塔',
        theme: 'crimson',
        rooms: [
          { id: 'r4-5', entities: [{ type: 'shield', value: 10 }] },
          { id: 'r4-6', entities: [{ type: 'chest', value: 2, multiplier: true }] },
          { id: 'r4-7', entities: [{ type: 'monster', kind: 'demon', value: 360 }] },
        ],
      },
    ],
  },
  {
    id: 'lvl-5',
    index: 5,
    name: '毒雾秘境',
    subtitle: 'Venom Sanctum · 破除 ÷2 剧毒',
    startPower: 25,
    towers: [
      {
        id: 't1',
        name: '毒雾塔',
        theme: 'shadow',
        rooms: [
          { id: 'r5-1', entities: [{ type: 'monster', kind: 'skeleton', value: 20 }] },
          {
            id: 'r5-2',
            entities: [
              { type: 'div', value: 2 },
              { type: 'sword', value: 35 },
            ],
          },
          { id: 'r5-3', entities: [{ type: 'shield', value: 15 }] },
          { id: 'r5-4', entities: [{ type: 'monster', kind: 'orc', value: 90 }] },
        ],
      },
      {
        id: 't2',
        name: '绯红塔',
        theme: 'crimson',
        rooms: [
          { id: 'r5-5', entities: [{ type: 'mul', value: 2 }] },
          {
            id: 'r5-6',
            entities: [
              { type: 'sub', value: 30 },
              { type: 'monster', kind: 'knight', value: 160 },
            ],
          },
          { id: 'r5-7', entities: [{ type: 'mul', value: 2 }] },
          { id: 'r5-8', entities: [{ type: 'monster', kind: 'demon', value: 780 }] },
        ],
      },
    ],
  },
  {
    id: 'lvl-6',
    index: 6,
    name: '三塔远征',
    subtitle: 'Three-Tower Siege · 三线算术',
    startPower: 30,
    towers: [
      {
        id: 't1',
        name: '前哨塔',
        theme: 'stone',
        rooms: [
          { id: 'r6-1', entities: [{ type: 'monster', kind: 'goblin', value: 24 }] },
          { id: 'r6-2', entities: [{ type: 'sword', value: 26 }] },
          { id: 'r6-3', entities: [{ type: 'monster', kind: 'orc', value: 110 }] },
        ],
      },
      {
        id: 't2',
        name: '暗影塔',
        theme: 'shadow',
        rooms: [
          {
            id: 'r6-4',
            entities: [
              { type: 'sub', value: 25 },
              { type: 'mul', value: 2 },
            ],
          },
          { id: 'r6-5', entities: [{ type: 'monster', kind: 'knight', value: 240 }] },
          { id: 'r6-6', entities: [{ type: 'shield', value: 30 }] },
        ],
      },
      {
        id: 't3',
        name: '魔神塔',
        theme: 'crimson',
        rooms: [
          { id: 'r6-7', entities: [{ type: 'mul', value: 3 }] },
          { id: 'r6-8', entities: [{ type: 'monster', kind: 'demon', value: 900 }] },
          { id: 'r6-9', entities: [{ type: 'monster', kind: 'demon', value: 2100 }] },
        ],
      },
    ],
  },
  {
    id: 'lvl-7',
    index: 7,
    name: '圣剑觉醒',
    subtitle: 'Blade of Legends · 战力破千',
    startPower: 40,
    towers: [
      {
        id: 't1',
        name: '锻炉塔',
        theme: 'stone',
        rooms: [
          { id: 'r7-1', entities: [{ type: 'monster', kind: 'skeleton', value: 32 }] },
          { id: 'r7-2', entities: [{ type: 'sword', value: 48 }] },
          { id: 'r7-3', entities: [{ type: 'monster', kind: 'orc', value: 115 }] },
        ],
      },
      {
        id: 't2',
        name: '诅咒塔',
        theme: 'shadow',
        rooms: [
          { id: 'r7-4', entities: [{ type: 'shield', value: 25 }] },
          {
            id: 'r7-5',
            entities: [
              { type: 'div', value: 2 },
              { type: 'mul', value: 3 },
            ],
          },
          { id: 'r7-6', entities: [{ type: 'monster', kind: 'knight', value: 380 }] },
          {
            id: 'r7-7',
            entities: [
              { type: 'sub', value: 60 },
              { type: 'chest', value: 2, multiplier: true },
            ],
          },
        ],
      },
      {
        id: 't3',
        name: '深渊塔',
        theme: 'crimson',
        rooms: [
          { id: 'r7-8', entities: [{ type: 'monster', kind: 'demon', value: 1100 }] },
          { id: 'r7-9', entities: [{ type: 'mul', value: 2 }] },
          { id: 'r7-10', entities: [{ type: 'monster', kind: 'dragon', value: 4500 }] },
        ],
      },
    ],
  },
  {
    id: 'lvl-8',
    index: 8,
    name: '巨龙终焉',
    subtitle: "Dragon's Citadel · 破万斩龙",
    startPower: 50,
    towers: [
      {
        id: 't1',
        name: '誓约塔',
        theme: 'stone',
        rooms: [
          { id: 'r8-1', entities: [{ type: 'monster', kind: 'goblin', value: 42 }] },
          { id: 'r8-2', entities: [{ type: 'sword', value: 58 }] },
          { id: 'r8-3', entities: [{ type: 'monster', kind: 'orc', value: 140 }] },
          { id: 'r8-4', entities: [{ type: 'mul', value: 2 }] },
        ],
      },
      {
        id: 't2',
        name: '血月塔',
        theme: 'shadow',
        rooms: [
          { id: 'r8-5', entities: [{ type: 'shield', value: 50 }] },
          {
            id: 'r8-6',
            entities: [
              { type: 'sub', value: 80 },
              { type: 'mul', value: 3 },
            ],
          },
          { id: 'r8-7', entities: [{ type: 'monster', kind: 'knight', value: 650 }] },
          { id: 'r8-8', entities: [{ type: 'monster', kind: 'demon', value: 1800 }] },
        ],
      },
      {
        id: 't3',
        name: '龙王圣殿',
        theme: 'dragon',
        lockedUntilPrevCleared: true,
        rooms: [
          { id: 'r8-9', entities: [{ type: 'chest', value: 2, multiplier: true }] },
          { id: 'r8-10', entities: [{ type: 'monster', kind: 'demon', value: 4200 }] },
          { id: 'r8-11', entities: [{ type: 'monster', kind: 'dragon', value: 11500 }] },
        ],
      },
    ],
  },
];

/** Deterministic Mulberry32 PRNG */
function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickMonsterKind(ratioToBoss: number, isBoss: boolean): MonsterKind {
  if (isBoss) return 'dragon';
  if (ratioToBoss >= 0.65) return 'demon';
  if (ratioToBoss >= 0.4) return 'knight';
  if (ratioToBoss >= 0.22) return 'orc';
  if (ratioToBoss >= 0.1) return 'skeleton';
  return 'goblin';
}

function buildEndlessCandidate(stage: number, seed: number): LevelDef {
  const rng = createRng(seed);
  const randInt = (min: number, max: number) => min + Math.floor(rng() * (max - min + 1));

  const towerCount = stage <= 2 ? 2 : 3;
  const totalRooms = Math.min(11, 6 + Math.floor(stage / 2));
  const startPower = 12 + stage * 6 + randInt(0, 8);

  // Build along a guaranteed golden solution path
  let simPower = startPower;
  let simShields = 0;
  const nonBossRooms: RoomDef[] = [];
  const stepCount = totalRooms - 1;

  for (let i = 0; i < stepCount; i++) {
    const id = `e${stage}-r${i + 1}`;
    const roll = rng();
    const isLastBeforeBoss = i === stepCount - 1;

    if (i === 0) {
      // First room: approachable monster
      const val = Math.max(2, Math.floor(simPower * (0.65 + rng() * 0.25)));
      simPower += val;
      nonBossRooms.push({
        id,
        entities: [{ type: 'monster', kind: 'goblin', value: val }],
      });
    } else if (isLastBeforeBoss && roll < 0.55) {
      // Big multiplier right before boss
      const mult = stage >= 4 && rng() < 0.35 ? 3 : 2;
      simPower *= mult;
      nonBossRooms.push({ id, entities: [{ type: 'mul', value: mult }] });
    } else if (roll < 0.48) {
      // Monster room
      const val = Math.max(2, Math.floor(simPower * (0.58 + rng() * 0.32)));
      simPower += val;
      nonBossRooms.push({
        id,
        entities: [{ type: 'monster', kind: pickMonsterKind((i + 1) / stepCount, false), value: val }],
      });
    } else if (roll < 0.64) {
      // Sword or Potion
      const bonus = Math.max(5, Math.floor(simPower * (0.28 + rng() * 0.35)));
      simPower += bonus;
      const isSword = rng() < 0.55;
      nonBossRooms.push({
        id,
        entities: [isSword ? { type: 'sword', value: bonus } : { type: 'add', value: bonus }],
      });
    } else if (roll < 0.78) {
      // Battle Banner or Chest multiplier
      const mult = stage >= 3 && rng() < 0.25 ? 3 : 2;
      simPower *= mult;
      const isChest = rng() < 0.35;
      nonBossRooms.push({
        id,
        entities: [isChest ? { type: 'chest', value: mult, multiplier: true } : { type: 'mul', value: mult }],
      });
    } else if (roll < 0.89 && simShields < 2) {
      // Shield room
      const bonus = Math.max(4, Math.floor(simPower * 0.2));
      simPower += bonus;
      simShields += 1;
      nonBossRooms.push({
        id,
        entities: [{ type: 'shield', value: bonus }],
      });
    } else {
      // Trap + Reward combo room
      const useDiv = stage >= 2 && rng() < 0.4;
      const entities: RoomEntity[] = [];
      if (useDiv) {
        entities.push({ type: 'div', value: 2 });
        if (simShields > 0) {
          simShields -= 1;
        } else {
          simPower = Math.max(1, Math.floor(simPower / 2));
        }
        const mult = 3;
        entities.push({ type: 'mul', value: mult });
        simPower *= mult;
      } else {
        const subVal = Math.max(3, Math.floor(simPower * (0.18 + rng() * 0.2)));
        entities.push({ type: 'sub', value: subVal });
        if (simShields > 0) {
          simShields -= 1;
        } else {
          simPower = Math.max(1, simPower - subVal);
        }
        entities.push({ type: 'mul', value: 2 });
        simPower *= 2;
      }
      nonBossRooms.push({ id, entities });
    }
  }

  // Boss room at the top of the final tower
  const bossPower = Math.max(simPower - 1, Math.floor(simPower * (0.78 + rng() * 0.16)));
  const bossRoom: RoomDef = {
    id: `e${stage}-boss`,
    entities: [{ type: 'monster', kind: stage >= 3 ? 'dragon' : 'demon', value: Math.min(simPower - 1, bossPower) }],
  };

  // Shuffle non-boss rooms deterministically
  for (let i = nonBossRooms.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [nonBossRooms[i], nonBossRooms[j]] = [nonBossRooms[j], nonBossRooms[i]];
  }

  // Distribute across towers
  const themes: TowerDef['theme'][] =
    towerCount === 2 ? ['stone', 'crimson'] : ['stone', 'shadow', 'dragon'];
  const names = towerCount === 2 ? ['西翼塔', '魔王塔'] : ['前哨塔', '暗影塔', '龙王塔'];

  const buckets: RoomDef[][] = Array.from({ length: towerCount }, () => []);
  nonBossRooms.forEach((room, idx) => {
    buckets[idx % towerCount].push(room);
  });
  buckets[towerCount - 1].push(bossRoom);

  const towers: TowerDef[] = buckets.map((rooms, ti) => ({
    id: `et-${ti + 1}`,
    name: names[ti],
    theme: themes[ti],
    rooms,
  }));

  return {
    id: `endless-${stage}`,
    index: stage,
    name: `无尽第 ${stage} 层`,
    subtitle: `Endless Tower #${stage}`,
    startPower,
    towers,
    isEndless: true,
    seed,
  };
}

/**
 * Generates a deterministic, solver-verified solvable Endless Mode level.
 */
export function generateEndlessLevel(stage: number, baseSeed = 1337): LevelDef {
  for (let attempt = 0; attempt < 25; attempt++) {
    const seed = ((stage * 2654435761) ^ (baseSeed * 1597334677) ^ (attempt * 374761393)) >>> 0;
    const candidate = buildEndlessCandidate(stage, seed);
    const solution = solveLevel(candidate);
    if (solution && solution.length > 0) {
      return candidate;
    }
  }
  // Guaranteed fallback: scale campaign level 3
  return {
    ...CAMPAIGN_LEVELS[2],
    id: `endless-${stage}`,
    index: stage,
    name: `无尽第 ${stage} 层`,
    subtitle: `Endless Tower #${stage}`,
    isEndless: true,
    seed: baseSeed,
  };
}
