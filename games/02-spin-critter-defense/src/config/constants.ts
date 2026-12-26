import type {
  EnhanceAffixStat,
  Pet,
  PetEffectiveStats,
  PetEnhancements,
  PetVariant,
  Skill,
} from '../sim/types.ts';

export const SIM_DT = 1 / 60;
export const MAX_FRAME_DT = 0.1;

export const VIEWBOX_WIDTH = 600;
export const MAP_HEIGHT = 750;
export const VIEWBOX_HEIGHT = 860;
export const BENCH_Y = 808;

export const BASE_CRIT_CHANCE = 0.05;
export const MAX_CRIT_CHANCE = 0.75;
export const BASE_CRIT_MULTIPLIER = 1.5;

export const MAX_ENHANCE_PER_TIER = 2;
export const ENHANCE_MUTATION_CHANCE = 0.15;
export const MUTATION_FAIL_REFUND = 12;

export const MUTATION_BASE_CHANCE = 0.75;
export const MUTATION_DECAY_PER_EVOLUTION = 0.1;
export const MUTATION_MIN_CHANCE = 0.5;
export const MUTATION_ATTACK_MULTIPLIER = 1.5;

export const FRENZY_DURATION_TICKS = 900;
export const FRENZY_SPEED_MULTIPLIER = 1.45;
export const FRENZY_ATTACK_MULTIPLIER = 1.3;

export const SLOW_DURATION_TICKS = 360;
export const SLOW_SPEED_FACTOR = 0.45;

export const KNOCKBACK_DISTANCE = 150;

export const BLADE_HALF_WIDTH = 5;
export const BLADE_INNER_RADIUS = 10;
export const HIT_FLASH_DURATION = 0.14;
export const EGG_RADIUS = 17;

export const ENHANCE_AFFIX_STATS: readonly EnhanceAffixStat[] = [
  'attack',
  'speed',
  'critChance',
  'critMultiplier',
];

/** Integer percentage ranges [minPct, maxPct] for regular vs mutated enhancement rolls. */
export const ENHANCE_NORMAL_RANGES: Record<EnhanceAffixStat, readonly [number, number]> = {
  attack: [12, 22],
  speed: [10, 18],
  critChance: [6, 12],
  critMultiplier: [25, 45],
};

export const ENHANCE_MUTATION_RANGES: Record<EnhanceAffixStat, readonly [number, number]> = {
  attack: [18, 30],
  speed: [15, 25],
  critChance: [10, 16],
  critMultiplier: [35, 60],
};

export interface PetTierSpec {
  name: string;
  bladeCount: number;
  baseDamage: number;
  baseAngularSpeed: number;
  orbitRadius: number;
}

const BASE_TIER_SPECS: Record<number, PetTierSpec> = {
  1: { name: '葱猫', bladeCount: 1, baseDamage: 18, baseAngularSpeed: 3.6, orbitRadius: 78 },
  2: { name: '双刃猫', bladeCount: 2, baseDamage: 27, baseAngularSpeed: 3.9, orbitRadius: 84 },
  3: { name: '三镖狸', bladeCount: 3, baseDamage: 42, baseAngularSpeed: 4.2, orbitRadius: 90 },
  4: { name: '四刃剑兽', bladeCount: 4, baseDamage: 66, baseAngularSpeed: 4.5, orbitRadius: 98 },
  5: { name: '翡翠巨灵', bladeCount: 5, baseDamage: 105, baseAngularSpeed: 4.9, orbitRadius: 108 },
};

export function createEmptyEnhancements(): PetEnhancements {
  return {
    attackBonus: 0,
    speedBonus: 0,
    critChanceBonus: 0,
    critMultiplierBonus: 0,
    totalSuccesses: 0,
  };
}

export function getPetTierSpec(tier: number, variant: PetVariant = 'normal'): PetTierSpec {
  if (tier <= 4) {
    return BASE_TIER_SPECS[Math.max(1, tier)];
  }
  if (tier === 5) {
    return {
      ...BASE_TIER_SPECS[5],
      name: variant === 'mutation' ? '陨炎暴龙' : '翡翠巨灵',
    };
  }
  const extra = tier - 5;
  return {
    name: '星穹战神',
    bladeCount: Math.min(6, 5 + extra),
    baseDamage: Math.round(105 * Math.pow(1.55, extra)),
    baseAngularSpeed: 4.9 + extra * 0.3,
    orbitRadius: Math.min(118, 108 + extra * 4),
  };
}

export function getEnhanceSuccessRate(tier: number): number {
  if (tier < 4) return 0;
  return Math.max(0.3, Number((0.9 - 0.1 * (tier - 4)).toFixed(2)));
}

export function getEnhanceCost(tier: number): number {
  return 14 + 4 * Math.max(0, tier - 4);
}

export function getPetEffectiveStats(pet: Pet, frenzyActive: boolean): PetEffectiveStats {
  const spec = getPetTierSpec(pet.tier, pet.variant);
  const atkScale = (1 + pet.enhancements.attackBonus) * (frenzyActive ? FRENZY_ATTACK_MULTIPLIER : 1);
  const spdScale = (1 + pet.enhancements.speedBonus) * (frenzyActive ? FRENZY_SPEED_MULTIPLIER : 1);
  const critChance = Math.min(
    MAX_CRIT_CHANCE,
    Number((BASE_CRIT_CHANCE + pet.enhancements.critChanceBonus).toFixed(4)),
  );
  const critMultiplier = Number((BASE_CRIT_MULTIPLIER + pet.enhancements.critMultiplierBonus).toFixed(4));

  return {
    name: spec.name,
    bladeCount: spec.bladeCount,
    damage: Math.round(spec.baseDamage * pet.attackMultiplier * atkScale),
    angularSpeed: spec.baseAngularSpeed * spdScale,
    orbitRadius: spec.orbitRadius,
    critChance,
    critMultiplier,
  };
}

export function getMutationChance(evolutionCount: number): number {
  const raw = MUTATION_BASE_CHANCE - MUTATION_DECAY_PER_EVOLUTION * evolutionCount;
  return Math.max(MUTATION_MIN_CHANCE, Number(raw.toFixed(2)));
}

export function isMutationSuccess(roll: number, evolutionCount: number): boolean {
  return roll < getMutationChance(evolutionCount);
}

export interface SkillSpec {
  name: string;
  cost: number;
  cooldown: number;
  cooldownTicks: number;
  knockbackDistance?: number;
  radius?: number;
  baseDamage?: number;
  duration?: number;
  durationTicks?: number;
}

export const SKILL_SPECS: Record<Skill, SkillSpec> = {
  knockback: {
    name: '震荡击退',
    cost: 12,
    cooldown: 12,
    cooldownTicks: 720,
    knockbackDistance: KNOCKBACK_DISTANCE,
  },
  slow: {
    name: '时间缓滞',
    cost: 14,
    cooldown: 15,
    cooldownTicks: 900,
    duration: 6,
    durationTicks: SLOW_DURATION_TICKS,
  },
  meteor: {
    name: '陨石轰击',
    cost: 18,
    cooldown: 16,
    cooldownTicks: 960,
    radius: 125,
    baseDamage: 200,
  },
  frenzy: {
    name: '狂热旋刃',
    cost: 20,
    cooldown: 25,
    cooldownTicks: 1500,
    duration: 15,
    durationTicks: FRENZY_DURATION_TICKS,
  },
};

export const PROGRESS_STORAGE_KEY = 'spin-critter-defense:v1';
