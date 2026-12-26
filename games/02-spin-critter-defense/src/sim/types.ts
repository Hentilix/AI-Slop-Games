export type LevelId = 1 | 2 | 3;
export type Point = { x: number; y: number };
export type Phase = 'running' | 'paused' | 'evolving' | 'won' | 'lost';
export type Skill = 'knockback' | 'slow' | 'meteor' | 'frenzy';
export type LevelTheme = 'woodland' | 'caramel' | 'frost';
export type Elevation = 0 | 1;
export type RouteId = 'upper' | 'lower';
export type WaveRouteMode = 'upper' | 'lower' | 'alternate' | 'both';
export type EnemyKind = 'grunt' | 'runner' | 'shield' | 'shaman' | 'elite' | 'boss';
export type ReviveState = 'none' | 'ready' | 'reviving' | 'revived';
export type UnbindReason = 'caster_killed' | 'expired' | 'caster_exited';
export type PetVariant = 'normal' | 'safe' | 'mutation';
export type EnhanceAffixStat = 'attack' | 'speed' | 'critChance' | 'critMultiplier';

export interface PathWaypoint {
  x: number;
  y: number;
  /** Segment [i -> i+1] elevation; last waypoint defines arrival elevation. */
  elevation: Elevation;
}

export interface SlotConfig {
  x: number;
  y: number;
  elevation: Elevation;
}

export interface PlateauConfig {
  x: number;
  y: number;
  width: number;
  height: number;
  cliffHeight: number;
  sideSlope: { side: 'west' | 'east'; width: number };
  entryStairs: { from: Point; to: Point };
  exitStairs: { from: Point; to: Point };
}

export interface EnhanceAffix {
  stat: EnhanceAffixStat;
  delta: number;
}

export interface PetEnhancements {
  attackBonus: number;
  speedBonus: number;
  critChanceBonus: number;
  critMultiplierBonus: number;
  totalSuccesses: number;
}

export interface PetEffectiveStats {
  name: string;
  bladeCount: number;
  damage: number;
  angularSpeed: number;
  orbitRadius: number;
  critChance: number;
  critMultiplier: number;
  canCrossElevation: boolean;
}

export interface EnemySpec {
  kind: EnemyKind;
  name: string;
  maxHp: number;
  speed: number;
  radius: number;
  baseDamage: number;
  crystalDrop: number;
  armor: number;
  canRevive?: boolean;
  castRange?: number;
  castCooldownTicks?: number;
  bindDurationTicks?: number;
}

export interface WaveSpawnGroup {
  spec: EnemySpec;
  count: number;
  interval: number;
  delay: number;
  route: WaveRouteMode;
}

export interface Wave {
  index: number;
  groups: WaveSpawnGroup[];
  restAfter: number;
  clearReward: number;
  expectedPower: number;
}

export interface LevelConfig {
  id: LevelId;
  name: string;
  subtitle: string;
  artBadge: string;
  hasHandPaintedMap: boolean;
  theme: LevelTheme;
  viewBox: { width: number; height: number };
  roadWidth: number;
  slotRadius: number;
  routes: Record<RouteId, PathWaypoint[]>;
  plateau: PlateauConfig;
  slots: SlotConfig[];
  initialSlots: number[];
  bossRoute: RouteId;
  bossExpectedPower: number;
  waves: Wave[];
  boss: EnemySpec;
  baseMaxHp: number;
  startingCrystals: number;
  eggFirstSpawnTicks: number;
  eggIntervalTicksByWave: number[];
  eggSpeed: number;
}

export interface Pet {
  id: number;
  tier: number;
  slotId: number | null;
  angle: number;
  attackMultiplier: number;
  variant: PetVariant;
  enhanceCountAtTier: number;
  enhancements: PetEnhancements;
  boundTicks: number;
  boundByEnemyId: number | null;
}

export interface Enemy {
  id: number;
  kind: EnemyKind;
  name: string;
  routeId: RouteId;
  elevation: Elevation;
  originWave: number;
  x: number;
  y: number;
  distance: number;
  hp: number;
  maxHp: number;
  speed: number;
  radius: number;
  baseDamage: number;
  crystalDrop: number;
  armor: number;
  reviveState: ReviveState;
  reviveTicks: number;
  castCooldownTicks: number;
  hitFlash: number;
}

export interface PetEgg {
  id: number;
  routeId: RouteId;
  elevation: Elevation;
  x: number;
  y: number;
  distance: number;
  hp: number;
  maxHp: number;
  speed: number;
  radius: number;
  hitFlash: number;
}

export interface PendingEvolution {
  sourcePetId: number;
  targetPetId: number;
  slotId: number;
  tier: number;
  mutationChance: number;
}

export interface ActiveEffects {
  slowRemaining: number;
  slowTicks: number;
  frenzyRemaining: number;
  frenzyTicks: number;
}

export interface GameState {
  phase: Phase;
  tick: number;
  elapsed: number;
  levelId: LevelId;
  wave: number;
  totalWaves: number;
  boardPower: number;
  waveThreatScale: number;
  waveArmorBonus: number;
  bossSpawned: boolean;
  bossDefeated: boolean;
  baseHp: number;
  maxBaseHp: number;
  crystals: number;
  totalCrystalsEarned: number;
  pets: Pet[];
  enemies: Enemy[];
  eggs: PetEgg[];
  cooldowns: Record<Skill, number>;
  cooldownTicks: Record<Skill, number>;
  activeEffects: ActiveEffects;
  evolutionCount: number;
  pendingEvolution: PendingEvolution | null;
  stars: number;
  kills: number;
  eggsHatched: number;
  eggsMissed: number;
  enhanceAttempts: number;
  enhanceSuccesses: number;
}

export type Command =
  | { type: 'drop'; petId: number; slotId: number }
  | { type: 'evolve'; choice: 'safe' | 'mutation' }
  | { type: 'enhance'; petId: number }
  | { type: 'cast'; skill: Skill; target?: Point }
  | { type: 'pause' | 'resume' };

export type GameEvent =
  | {
      type: 'bladeHit';
      targetKind: 'enemy' | 'egg';
      targetId: number;
      x: number;
      y: number;
      damage: number;
      petTier: number;
      isCrit: boolean;
    }
  | { type: 'enemyKilled'; enemyId: number; kind: EnemyKind; x: number; y: number; reward: number }
  | { type: 'enemyReviving'; enemyId: number; x: number; y: number; durationTicks: number }
  | { type: 'enemyRevived'; enemyId: number; x: number; y: number; hp: number; maxHp: number }
  | {
      type: 'towerBound';
      petId: number;
      slotId: number;
      casterId: number;
      x: number;
      y: number;
      casterX: number;
      casterY: number;
      durationTicks: number;
    }
  | {
      type: 'towerUnbound';
      petId: number;
      slotId: number;
      casterId: number;
      reason: UnbindReason;
      x: number;
      y: number;
    }
  | { type: 'eggHatched'; eggId: number; petId: number; slotId: number | null; x: number; y: number }
  | { type: 'eggMissed'; eggId: number; x: number; y: number }
  | { type: 'baseHit'; enemyId: number; kind: EnemyKind; damage: number; x: number; y: number }
  | { type: 'petMoved'; petId: number; slotId: number }
  | { type: 'petSwapped'; petIdA: number; petIdB: number }
  | { type: 'petMerged'; petId: number; tier: number; slotId: number; x: number; y: number }
  | { type: 'evolutionPrompted'; tier: number; slotId: number; mutationChance: number }
  | {
      type: 'evolutionResolved';
      choice: 'safe' | 'mutation';
      outcome: 'safe' | 'mutation_success' | 'mutation_fail';
      petId: number;
      tier: number;
      slotId: number;
      refund: number;
      x: number;
      y: number;
    }
  | {
      type: 'petEnhanced';
      petId: number;
      petName: string;
      tier: number;
      cost: number;
      success: boolean;
      mutated: boolean;
      successRate: number;
      enhanceCountAtTier: number;
      affixes: EnhanceAffix[];
      x: number;
      y: number;
    }
  | { type: 'skillCast'; skill: Skill; x?: number; y?: number; radius?: number; hits?: number }
  | {
      type: 'waveStarted';
      wave: number;
      totalWaves: number;
      threatScale: number;
      armorBonus: number;
    }
  | { type: 'waveCleared'; wave: number; reward: number }
  | { type: 'bossSpawned'; name: string; x: number; y: number; routeId: RouteId; threatScale: number }
  | { type: 'gameWon'; stars: number; baseHp: number; maxBaseHp: number }
  | { type: 'gameLost' };
