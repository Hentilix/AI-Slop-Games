import type { ItemDef, ItemDefId, Rotation } from './types';

export const MAX_TIER = 4;

export const ITEM_DEFS: Record<ItemDefId, ItemDef> = {
  dagger: {
    id: 'dagger',
    name: '飞刃匕首',
    enName: 'Dagger',
    category: 'weapon',
    baseW: 1,
    baseH: 1,
    baseCost: 4,
    baseCooldown: 1.0,
    basePower: 9,
    color: '#d8e3ee',
    tag: '极速投掷',
    desc: '1×1 轻量飞刃，高频投掷单体目标',
  },
  sword: {
    id: 'sword',
    name: '铁血长剑',
    enName: 'Longsword',
    category: 'weapon',
    baseW: 1,
    baseH: 2,
    baseCost: 5,
    baseCooldown: 1.55,
    basePower: 18,
    color: '#f2b84b',
    tag: '重斩溅射',
    desc: '1×2 强力顺劈，对前排范围造成斩击伤害',
  },
  bow: {
    id: 'bow',
    name: '猎手长弓',
    enName: 'Hunter Bow',
    category: 'weapon',
    baseW: 1,
    baseH: 2,
    baseCost: 6,
    baseCooldown: 1.45,
    basePower: 16,
    color: '#7cd96f',
    tag: '穿透暴击',
    desc: '1×2 远程穿刺箭矢，穿透 2 名敌人并高暴击',
  },
  frost: {
    id: 'frost',
    name: '寒冰法杖',
    enName: 'Frost Staff',
    category: 'weapon',
    baseW: 1,
    baseH: 2,
    baseCost: 6,
    baseCooldown: 1.75,
    basePower: 15,
    color: '#5ad2f4',
    tag: '冰霜减速',
    desc: '1×2 冰霜法球，范围减速敌人 45%',
  },
  shield: {
    id: 'shield',
    name: '橡木战盾',
    enName: 'Oak Shield',
    category: 'shield',
    baseW: 2,
    baseH: 1,
    baseCost: 5,
    baseCooldown: 2.1,
    basePower: 16,
    color: '#63a4ff',
    tag: '护盾格挡',
    desc: '2×1 周期生成护盾并击退贴脸敌人',
  },
  blunderbuss: {
    id: 'blunderbuss',
    name: '矮人火铳',
    enName: 'Blunderbuss',
    category: 'weapon',
    baseW: 2,
    baseH: 1,
    baseCost: 7,
    baseCooldown: 2.25,
    basePower: 9, // x4 pellets = 36 total burst!
    color: '#ff7a45',
    tag: '散射爆发',
    desc: '2×1 齐射 4 发铁弹，附带强力击退',
  },
  haste: {
    id: 'haste',
    name: '疾风宝石',
    enName: 'Haste Gem',
    category: 'relic',
    baseW: 1,
    baseH: 1,
    baseCost: 5,
    baseCooldown: 0,
    basePower: 0.25, // +25% speed per tier
    color: '#45e59d',
    tag: '相邻+攻速',
    desc: '1×1 圣物：上下左右相邻装备攻速 +25%/级',
    starKind: 'haste',
  },
  forge: {
    id: 'forge',
    name: '熔炉符文',
    enName: 'Forge Rune',
    category: 'relic',
    baseW: 1,
    baseH: 1,
    baseCost: 5,
    baseCooldown: 0,
    basePower: 0.3, // +30% power per tier
    color: '#ff9f43',
    tag: '相邻+伤害',
    desc: '1×1 圣物：上下左右相邻装备威力 +30%/级',
    starKind: 'forge',
  },
  armor: {
    id: 'armor',
    name: '壁垒符文',
    enName: 'Armor Rune',
    category: 'relic',
    baseW: 1,
    baseH: 1,
    baseCost: 5,
    baseCooldown: 0,
    basePower: 22, // +22 start shield per tier & +35%/tier to adjacent shields
    color: '#73b3ff',
    tag: '开局护盾',
    desc: '1×1 圣物：开局 +22/级护盾，相邻盾牌 +35%/级',
    starKind: 'armor',
  },
};

export const ALL_ITEM_IDS: ItemDefId[] = Object.keys(ITEM_DEFS) as ItemDefId[];

export const TIER_COLORS: Record<number, { border: string; bg: string; badge: string; label: string }> = {
  1: { border: '#a87d52', bg: '#3e2b1d', badge: '#c89b6e', label: 'Lv.1' },
  2: { border: '#5fa8ff', bg: '#20334d', badge: '#7bc0ff', label: 'Lv.2' },
  3: { border: '#c47dff', bg: '#36204a', badge: '#dca6ff', label: 'Lv.3' },
  4: { border: '#ffd152', bg: '#4d3812', badge: '#ffe384', label: 'Lv.4' },
};

export function getItemFootprint(defId: ItemDefId, rotation: Rotation): { w: number; h: number } {
  const def = ITEM_DEFS[defId];
  return rotation === 0
    ? { w: def.baseW, h: def.baseH }
    : { w: def.baseH, h: def.baseW };
}

export function getTierPowerMultiplier(tier: number): number {
  const table = [1, 1.9, 3.5, 6.4];
  return table[Math.max(0, Math.min(table.length - 1, tier - 1))];
}

export function getTierCooldownScale(tier: number): number {
  const table = [1.0, 0.94, 0.88, 0.82];
  return table[Math.max(0, Math.min(table.length - 1, tier - 1))];
}

export function getItemPower(defId: ItemDefId, tier: number): number {
  const def = ITEM_DEFS[defId];
  if (def.category === 'relic') {
    return def.basePower * tier;
  }
  return Math.round(def.basePower * getTierPowerMultiplier(tier));
}

export function getItemCooldown(defId: ItemDefId, tier: number): number {
  const def = ITEM_DEFS[defId];
  if (def.baseCooldown <= 0) return 0;
  return Number((def.baseCooldown * getTierCooldownScale(tier)).toFixed(2));
}

export function getItemSellValue(defId: ItemDefId, tier: number): number {
  const def = ITEM_DEFS[defId];
  return Math.max(2, Math.floor(def.baseCost * Math.pow(1.75, tier - 1) * 0.6));
}
