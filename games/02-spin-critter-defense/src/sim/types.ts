export type LevelId = 1 | 2 | 3;
export type Point = { x: number; y: number };
export type Phase = 'running' | 'paused' | 'evolving' | 'won' | 'lost';
export type Skill = 'meteor' | 'freeze' | 'beltStop';
export type LevelTheme = 'cedar' | 'caramel' | 'frost';
export type EnemyKind = 'grunt' | 'shield' | 'runner' | 'elite' | 'boss';
export type PetVariant = 'normal' | 'safe' | 'mutation';
export type ResourceKind = 'egg' | 'crystal';

export interface EnemySpec {
  kind: EnemyKind;
  name: string;
  maxHp: number;
  speed: number;
  radius: number;
  baseDamage: number;
  crystalReward: number;
  armor: number;
}

export interface WaveSpawnGroup {
  spec: EnemySpec;
  count: number;
  interval: number;
  delay: number;
}

export interface Wave {
  index: number;
  groups: WaveSpawnGroup[];
  restAfter: number;
}

export interface LevelConfig {
  id: LevelId;
  name: string;
  subtitle: string;
  theme: LevelTheme;
  viewBox: { width: number; height: number };
  enemyPath: Point[];
  belts: Point[][];
  slots: Point[];
  initialSlotIndex: number;
  waves: Wave[];
  boss: EnemySpec;
  baseMaxHp: number;
  startingCrystals: number;
  beltSpawnInterval: number;
  beltSpeed: number;
}

export interface Pet {
  id: number;
  tier: number;
  slotId: number | null;
  angle: number;
  attackMultiplier: number;
  variant: PetVariant;
}

export interface Enemy {
  id: number;
  kind: EnemyKind;
  name: string;
  x: number;
  y: number;
  distance: number;
  hp: number;
  maxHp: number;
  speed: number;
  radius: number;
  baseDamage: number;
  crystalReward: number;
  armor: number;
  hitFlash: number;
}

export interface ResourceItem {
  id: number;
  kind: ResourceKind;
  beltIndex: number;
  x: number;
  y: number;
  distance: number;
  hp: number;
  maxHp: number;
  speed: number;
  radius: number;
  crystalValue: number;
  hitFlash: number;
}

export interface PendingEvolution {
  sourcePetId: number;
  targetPetId: number;
  slotId: number;
  tier: number;
  mutationChance: number;
}

export interface UpgradeState {
  attack: number;
  rotation: number;
}

export interface ActiveEffects {
  freezeRemaining: number;
  beltStopRemaining: number;
}

export interface GameState {
  phase: Phase;
  tick: number;
  elapsed: number;
  levelId: LevelId;
  wave: number;
  totalWaves: number;
  bossSpawned: boolean;
  bossDefeated: boolean;
  baseHp: number;
  maxBaseHp: number;
  crystals: number;
  pets: Pet[];
  enemies: Enemy[];
  resources: ResourceItem[];
  upgrades: UpgradeState;
  cooldowns: Record<Skill, number>;
  activeEffects: ActiveEffects;
  evolutionCount: number;
  pendingEvolution: PendingEvolution | null;
  stars: number;
  summonCount: number;
  summonCost: number;
  attackUpgradeCost: number;
  rotationUpgradeCost: number;
  kills: number;
  eggsHatched: number;
  crystalsBroken: number;
}

export type Command =
  | { type: 'drop'; petId: number; slotId: number }
  | { type: 'evolve'; choice: 'safe' | 'mutation' }
  | { type: 'summon' }
  | { type: 'upgrade'; stat: 'attack' | 'rotation' }
  | { type: 'cast'; skill: Skill; target?: Point }
  | { type: 'pause' | 'resume' };

export type GameEvent =
  | { type: 'bladeHit'; targetKind: 'enemy' | 'resource'; targetId: number; x: number; y: number; damage: number; petTier: number }
  | { type: 'enemyKilled'; enemyId: number; kind: EnemyKind; x: number; y: number; reward: number }
  | { type: 'eggHatched'; resourceId: number; petId: number; slotId: number | null; x: number; y: number }
  | { type: 'crystalBroken'; resourceId: number; amount: number; x: number; y: number }
  | { type: 'resourceDestroyed'; resourceId: number; kind: ResourceKind; x: number; y: number }
  | { type: 'baseHit'; enemyId: number; kind: EnemyKind; damage: number; x: number; y: number }
  | { type: 'petSummoned'; petId: number; slotId: number | null; cost: number }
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
  | { type: 'upgraded'; stat: 'attack' | 'rotation'; level: number; cost: number }
  | { type: 'skillCast'; skill: Skill; x?: number; y?: number; radius?: number; hits?: number }
  | { type: 'waveStarted'; wave: number; totalWaves: number }
  | { type: 'bossSpawned'; name: string; x: number; y: number }
  | { type: 'gameWon'; stars: number; baseHp: number; maxBaseHp: number }
  | { type: 'gameLost' };
