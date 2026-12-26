import type { PetVariant, Skill } from '../sim/types.ts';

export const SIM_DT = 1 / 60;
export const MAX_FRAME_DT = 0.1;

export const VIEWBOX_WIDTH = 600;
export const VIEWBOX_HEIGHT = 840;
export const MAP_HEIGHT = 720;
export const BENCH_Y = 782;

export const BASE_SUMMON_COST = 15;
export const SUMMON_COST_STEP = 2;

export const UPGRADE_BASE_COST = 25;
export const UPGRADE_COST_STEP = 18;
export const ATTACK_UPGRADE_BONUS = 0.22;
export const ROTATION_UPGRADE_BONUS = 0.16;

export const MUTATION_BASE_CHANCE = 0.75;
export const MUTATION_DECAY_PER_EVOLUTION = 0.1;
export const MUTATION_MIN_CHANCE = 0.5;
export const MUTATION_ATTACK_MULTIPLIER = 1.5;

export const BLADE_HALF_WIDTH = 5;
export const BLADE_INNER_RADIUS = 10;
export const HIT_FLASH_DURATION = 0.14;

export interface PetTierSpec {
  name: string;
  bladeCount: number;
  baseDamage: number;
  baseAngularSpeed: number;
  orbitRadius: number;
}

const BASE_TIER_SPECS: Record<number, PetTierSpec> = {
  1: { name: '葱猫', bladeCount: 1, baseDamage: 16, baseAngularSpeed: 3.4, orbitRadius: 76 },
  2: { name: '双刃猫', bladeCount: 2, baseDamage: 24, baseAngularSpeed: 3.7, orbitRadius: 82 },
  3: { name: '三镖狸', bladeCount: 3, baseDamage: 38, baseAngularSpeed: 4.0, orbitRadius: 88 },
  4: { name: '四刃剑兽', bladeCount: 4, baseDamage: 58, baseAngularSpeed: 4.3, orbitRadius: 96 },
  5: { name: '翡翠巨灵', bladeCount: 5, baseDamage: 92, baseAngularSpeed: 4.7, orbitRadius: 106 },
};

export function getPetTierSpec(tier: number, variant: PetVariant = 'normal'): PetTierSpec {
  if (tier <= 4) {
    return BASE_TIER_SPECS[Math.max(1, tier)];
  }
  const extra = tier - 5;
  const name = variant === 'mutation' ? '陨炎暴龙' : '翡翠巨灵';
  return {
    name,
    bladeCount: Math.min(6, 5 + extra),
    baseDamage: Math.round(92 * Math.pow(1.55, extra)),
    baseAngularSpeed: 4.7 + extra * 0.3,
    orbitRadius: Math.min(116, 106 + extra * 4),
  };
}

export function getMutationChance(evolutionCount: number): number {
  const raw = MUTATION_BASE_CHANCE - MUTATION_DECAY_PER_EVOLUTION * evolutionCount;
  return Math.max(MUTATION_MIN_CHANCE, Number(raw.toFixed(2)));
}

export function isMutationSuccess(roll: number, evolutionCount: number): boolean {
  return roll < getMutationChance(evolutionCount);
}

export function getSummonCost(summonCount: number): number {
  return BASE_SUMMON_COST + summonCount * SUMMON_COST_STEP;
}

export function getUpgradeCost(level: number): number {
  return UPGRADE_BASE_COST + level * UPGRADE_COST_STEP;
}

export interface SkillSpec {
  name: string;
  cost: number;
  cooldown: number;
  radius?: number;
  baseDamage?: number;
  duration?: number;
}

export const SKILL_SPECS: Record<Skill, SkillSpec> = {
  meteor: {
    name: '陨石轰击',
    cost: 35,
    cooldown: 14,
    radius: 120,
    baseDamage: 110,
  },
  freeze: {
    name: '寒霜冻结',
    cost: 30,
    cooldown: 16,
    duration: 4.5,
  },
  beltStop: {
    name: '输送急停',
    cost: 25,
    cooldown: 14,
    duration: 5.0,
  },
};

export const EGG_SPAWN_CHANCE = 0.38;
export const EGG_BASE_HP = 24;
export const CRYSTAL_SMALL_HP = 22;
export const CRYSTAL_SMALL_VALUE = 18;
export const CRYSTAL_LARGE_HP = 40;
export const CRYSTAL_LARGE_VALUE = 32;
export const CRYSTAL_LARGE_CHANCE = 0.32;

export const PROGRESS_STORAGE_KEY = 'spin-critter-defense:v1';
