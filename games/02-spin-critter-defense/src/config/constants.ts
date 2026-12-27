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
export const MAX_CRIT_CHANCE = 0.55;
export const MAX_PET_TIER = 6;
export const MAX_ATTACK_BONUS = 0.90;
export const MAX_SPEED_BONUS = 0.60;
export const MAX_CRIT_MULTIPLIER_BONUS = 1.20;
export const MAX_ENHANCE_TOTAL_STACKS = 8;
export const ENHANCE_INHERIT_SECONDARY_RATIO = 0.5;
export const MUTATION_FAIL_TIER_DROP = 2;
export const BASE_CRIT_MULTIPLIER = 1.5;

export const MAX_ENHANCE_PER_TIER = 2;
export const ENHANCE_MUTATION_CHANCE = 0.15;
export const MUTATION_FAIL_REFUND = 8;

export const MUTATION_BASE_CHANCE = 0.55;
export const MUTATION_DECAY_PER_EVOLUTION = 0.1;
export const MUTATION_MIN_CHANCE = 0.35;
export const MUTATION_ATTACK_MULTIPLIER = 1.5;

export const FRENZY_DURATION_TICKS = 480;
export const FRENZY_SPEED_MULTIPLIER = 1.35;
export const FRENZY_ATTACK_MULTIPLIER = 1.25;

export const SLOW_DURATION_TICKS = 300;
export const SLOW_SPEED_FACTOR = 0.5;

export const KNOCKBACK_DISTANCE = 120;

export const BLADE_HALF_WIDTH = 5;
export const BLADE_INNER_RADIUS = 10;
export const HIT_FLASH_DURATION = 0.14;
export const EGG_RADIUS = 17;

export const MIN_EGG_INTERVAL_TICKS = 300; // 5.0s strict floor
export const SHAMAN_INITIAL_CAST_TICKS = 45;
export const SHAMAN_CAST_COOLDOWN_TICKS = 270;
export const SHAMAN_CAST_RANGE = 190;
export const SHAMAN_BIND_DURATION_TICKS = 300;
export const ELITE_REVIVE_TICKS = 48;
export const ELITE_REVIVE_HP_RATIO = 0.6;
export const ELITE_REVIVE_SPEED_MULT = 1.25;
export const ADAPTIVE_POWER_WEIGHT = 0.55;
export const ADAPTIVE_SCALE_MAX = 2.4;

const TIER_POWER_BASE = [0, 1.0, 2.8, 7.2, 16.0, 32.0, 62.0] as const;

export const ENHANCE_AFFIX_STATS: readonly EnhanceAffixStat[] = [
  'attack',
  'speed',
  'critChance',
  'critMultiplier',
];

/** Integer percentage ranges [minPct, maxPct] for regular vs mutated enhancement rolls. */
export const ENHANCE_NORMAL_RANGES: Record<EnhanceAffixStat, readonly [number, number]> = {
  attack: [10, 16],
  speed: [8, 14],
  critChance: [5, 9],
  critMultiplier: [18, 30],
};

export const ENHANCE_MUTATION_RANGES: Record<EnhanceAffixStat, readonly [number, number]> = {
  attack: [15, 24],
  speed: [12, 20],
  critChance: [8, 13],
  critMultiplier: [26, 42],
};

export interface PetTierSpec {
  name: string;
  bladeCount: number;
  baseDamage: number;
  baseAngularSpeed: number;
  orbitRadius: number;
}

const BASE_TIER_SPECS: Record<number, PetTierSpec> = {
  1: { name: '橡果剑鼠', bladeCount: 1, baseDamage: 18, baseAngularSpeed: 3.6, orbitRadius: 78 },
  2: { name: '翠羽游狐', bladeCount: 2, baseDamage: 27, baseAngularSpeed: 3.9, orbitRadius: 84 },
  3: { name: '斗笠浣熊', bladeCount: 3, baseDamage: 42, baseAngularSpeed: 4.2, orbitRadius: 90 },
  4: { name: '金狮圣骑', bladeCount: 4, baseDamage: 64, baseAngularSpeed: 4.5, orbitRadius: 98 },
  5: { name: '翡翠森卫', bladeCount: 5, baseDamage: 96, baseAngularSpeed: 4.8, orbitRadius: 108 },
  6: { name: '圣翼龙王', bladeCount: 6, baseDamage: 140, baseAngularSpeed: 5.1, orbitRadius: 114 },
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

export function canPetCrossElevation(tier: number, variant: PetVariant): boolean {
  return tier >= 6 || (tier === 5 && variant === 'mutation');
}

export function computePetPower(pet: Pet): number {
  const tier = Math.min(MAX_PET_TIER, Math.max(1, pet.tier));
  const base = BASE_TIER_SPECS[tier];
  const stats = getPetEffectiveStats(pet, false);
  // Blade count and 2π cancel for the same tier.
  const baseDps = base.baseDamage * base.baseAngularSpeed * (1 + BASE_CRIT_CHANCE * (BASE_CRIT_MULTIPLIER - 1));
  const effDps = stats.damage * stats.angularSpeed * (1 + stats.critChance * (stats.critMultiplier - 1));
  return TIER_POWER_BASE[tier] * (effDps / baseDps) * (stats.canCrossElevation ? 1.15 : 1);
}

export function computeBoardPower(pets: readonly Pet[]): number {
  let sum = 0;
  for (const pet of pets) {
    sum += computePetPower(pet);
  }
  return Math.round(sum * 100) / 100;
}

export function computeAdaptiveScaling(
  boardPower: number,
  expectedPower: number,
): { hpScale: number; armorBonus: number } {
  if (expectedPower <= 0 || boardPower <= expectedPower) {
    return { hpScale: 1, armorBonus: 0 };
  }
  const ratio = boardPower / expectedPower;
  const rawScale = 1 + ADAPTIVE_POWER_WEIGHT * (ratio - 1);
  const hpScale = Math.min(ADAPTIVE_SCALE_MAX, rawScale);
  const armorBonus = Math.floor((hpScale - 1) / 0.20 + 1e-9);
  return { hpScale, armorBonus };
}

export function getEggHpForWave(wave: number): number {
  const w = Math.max(1, wave);
  return Math.round(
    42 + (w - 1) * 26 + Math.pow(Math.max(0, w - 3), 2) * 6.5 + Math.pow(Math.max(0, w - 12), 2) * 8,
  );
}

export function getPetTierSpec(tier: number, variant: PetVariant = 'normal'): PetTierSpec {
  const spec = BASE_TIER_SPECS[Math.min(MAX_PET_TIER, Math.max(1, tier))];
  return tier === 5 && variant === 'mutation' ? { ...spec, name: '炎翼魔龙' } : spec;
}

export function getEnhanceSuccessRate(tier: number): number {
  if (tier < 4) return 0;
  return Math.max(0.35, Number((0.85 - 0.15 * (tier - 4)).toFixed(2)));
}

export function getEnhanceCost(tier: number): number {
  return 16 + 6 * Math.max(0, tier - 4);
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
    canCrossElevation: canPetCrossElevation(pet.tier, pet.variant),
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
    cost: 14,
    cooldown: 16,
    cooldownTicks: 960,
    knockbackDistance: KNOCKBACK_DISTANCE,
  },
  slow: {
    name: '时间缓滞',
    cost: 16,
    cooldown: 20,
    cooldownTicks: 1200,
    duration: 5,
    durationTicks: SLOW_DURATION_TICKS,
  },
  meteor: {
    name: '陨石轰击',
    cost: 20,
    cooldown: 20,
    cooldownTicks: 1200,
    radius: 110,
    baseDamage: 160,
  },
  frenzy: {
    name: '狂热旋刃',
    cost: 24,
    cooldown: 32,
    cooldownTicks: 1920,
    duration: 8,
    durationTicks: FRENZY_DURATION_TICKS,
  },
};

export const PROGRESS_STORAGE_KEY = 'spin-critter-defense:v1';

export function getMeteorDamageForWave(wave: number): number {
  return SKILL_SPECS.meteor.baseDamage! + Math.max(0, wave - 1) * 35;
}
