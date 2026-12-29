import type { EnemyKind, WaveSpawnEntry } from './types';

export interface EnemyTemplate {
  kind: EnemyKind;
  name: string;
  hp: number;
  speed: number;
  damage: number;
  attackCooldown: number;
  radius: number;
  knockbackResist: number;
  isBoss: boolean;
}

export const ENEMY_TEMPLATES: Record<EnemyKind, EnemyTemplate> = {
  goblin: {
    kind: 'goblin',
    name: '哥布林',
    hp: 26,
    speed: 44,
    damage: 6,
    attackCooldown: 1.05,
    radius: 13,
    knockbackResist: 0.0,
    isBoss: false,
  },
  orc: {
    kind: 'orc',
    name: '兽人战士',
    hp: 64,
    speed: 30,
    damage: 11,
    attackCooldown: 1.35,
    radius: 16,
    knockbackResist: 0.25,
    isBoss: false,
  },
  shieldbearer: {
    kind: 'shieldbearer',
    name: '重盾卫士',
    hp: 118,
    speed: 22,
    damage: 9,
    attackCooldown: 1.5,
    radius: 18,
    knockbackResist: 0.72,
    isBoss: false,
  },
  bomber: {
    kind: 'bomber',
    name: '爆破工兵',
    hp: 38,
    speed: 52,
    damage: 24,
    attackCooldown: 0.9,
    radius: 14,
    knockbackResist: 0.05,
    isBoss: false,
  },
  miniboss: {
    kind: 'miniboss',
    name: '钢铁督军',
    hp: 360,
    speed: 23,
    damage: 18,
    attackCooldown: 1.45,
    radius: 24,
    knockbackResist: 0.75,
    isBoss: true,
  },
  boss: {
    kind: 'boss',
    name: '黑曜霸主',
    hp: 1080,
    speed: 19,
    damage: 26,
    attackCooldown: 1.55,
    radius: 28,
    knockbackResist: 0.85,
    isBoss: true,
  },
};

export interface WaveConfig {
  wave: number;
  title: string;
  goldReward: number;
  expandReward: number;
  hpScale: number;
  dmgScale: number;
  spawns: Array<{
    kind: EnemyKind;
    count: number;
    startTime: number;
    interval: number;
  }>;
}

export const MAX_WAVES = 10;

export const WAVE_CONFIGS: WaveConfig[] = [
  {
    wave: 1,
    title: '哥布林斥候',
    goldReward: 10,
    expandReward: 2,
    hpScale: 1.0,
    dmgScale: 1.0,
    spawns: [{ kind: 'goblin', count: 4, startTime: 0.4, interval: 1.6 }],
  },
  {
    wave: 2,
    title: '掠夺小队',
    goldReward: 12,
    expandReward: 2,
    hpScale: 1.05,
    dmgScale: 1.0,
    spawns: [
      { kind: 'goblin', count: 5, startTime: 0.4, interval: 1.35 },
      { kind: 'orc', count: 2, startTime: 2.2, interval: 2.5 },
    ],
  },
  {
    wave: 3,
    title: '铁盾突击',
    goldReward: 14,
    expandReward: 2,
    hpScale: 1.12,
    dmgScale: 1.05,
    spawns: [
      { kind: 'shieldbearer', count: 2, startTime: 0.5, interval: 3.4 },
      { kind: 'goblin', count: 6, startTime: 1.0, interval: 1.2 },
      { kind: 'orc', count: 2, startTime: 3.0, interval: 2.4 },
    ],
  },
  {
    wave: 4,
    title: '爆破先锋',
    goldReward: 15,
    expandReward: 2,
    hpScale: 1.2,
    dmgScale: 1.08,
    spawns: [
      { kind: 'orc', count: 3, startTime: 0.4, interval: 2.2 },
      { kind: 'bomber', count: 3, startTime: 1.6, interval: 2.2 },
      { kind: 'goblin', count: 6, startTime: 0.8, interval: 1.15 },
    ],
  },
  {
    wave: 5,
    title: 'BOSS · 钢铁督军',
    goldReward: 20,
    expandReward: 2,
    hpScale: 1.25,
    dmgScale: 1.1,
    spawns: [
      { kind: 'goblin', count: 5, startTime: 0.4, interval: 1.4 },
      { kind: 'miniboss', count: 1, startTime: 2.4, interval: 1 },
      { kind: 'orc', count: 2, startTime: 4.0, interval: 2.6 },
    ],
  },
  {
    wave: 6,
    title: '重装兵团',
    goldReward: 17,
    expandReward: 2,
    hpScale: 1.38,
    dmgScale: 1.15,
    spawns: [
      { kind: 'shieldbearer', count: 3, startTime: 0.5, interval: 2.8 },
      { kind: 'orc', count: 4, startTime: 1.2, interval: 1.9 },
      { kind: 'bomber', count: 3, startTime: 2.4, interval: 2.3 },
    ],
  },
  {
    wave: 7,
    title: '狂潮突袭',
    goldReward: 18,
    expandReward: 2,
    hpScale: 1.5,
    dmgScale: 1.2,
    spawns: [
      { kind: 'goblin', count: 10, startTime: 0.3, interval: 0.85 },
      { kind: 'bomber', count: 4, startTime: 1.5, interval: 1.8 },
      { kind: 'orc', count: 4, startTime: 2.0, interval: 1.8 },
    ],
  },
  {
    wave: 8,
    title: '钢铁防线',
    goldReward: 20,
    expandReward: 2,
    hpScale: 1.65,
    dmgScale: 1.25,
    spawns: [
      { kind: 'shieldbearer', count: 4, startTime: 0.4, interval: 2.2 },
      { kind: 'orc', count: 5, startTime: 1.0, interval: 1.6 },
      { kind: 'bomber', count: 4, startTime: 2.2, interval: 1.8 },
    ],
  },
  {
    wave: 9,
    title: '王庭禁卫',
    goldReward: 22,
    expandReward: 2,
    hpScale: 1.8,
    dmgScale: 1.3,
    spawns: [
      { kind: 'shieldbearer', count: 4, startTime: 0.4, interval: 2.1 },
      { kind: 'miniboss', count: 1, startTime: 2.2, interval: 1 },
      { kind: 'bomber', count: 5, startTime: 1.2, interval: 1.65 },
      { kind: 'orc', count: 4, startTime: 3.0, interval: 1.7 },
    ],
  },
  {
    wave: 10,
    title: '最终 BOSS · 黑曜霸主',
    goldReward: 30,
    expandReward: 0,
    hpScale: 1.95,
    dmgScale: 1.35,
    spawns: [
      { kind: 'shieldbearer', count: 3, startTime: 0.4, interval: 2.5 },
      { kind: 'boss', count: 1, startTime: 2.2, interval: 1 },
      { kind: 'orc', count: 4, startTime: 3.2, interval: 2.1 },
      { kind: 'bomber', count: 4, startTime: 4.5, interval: 2.2 },
    ],
  },
];

export function buildWaveSpawnQueue(wave: number): WaveSpawnEntry[] {
  const cfg = WAVE_CONFIGS[Math.max(0, Math.min(WAVE_CONFIGS.length - 1, wave - 1))];
  const entries: WaveSpawnEntry[] = [];
  let laneCursor = 0;

  for (const group of cfg.spawns) {
    for (let i = 0; i < group.count; i++) {
      entries.push({
        time: Number((group.startTime + i * group.interval).toFixed(2)),
        kind: group.kind,
        lane: group.kind === 'boss' || group.kind === 'miniboss' ? 1 : laneCursor % 3,
      });
      laneCursor++;
    }
  }

  entries.sort((a, b) => a.time - b.time);
  return entries;
}
