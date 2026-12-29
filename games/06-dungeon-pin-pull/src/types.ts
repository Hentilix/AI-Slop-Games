export type SubstanceKind = 'lava' | 'water' | 'gold' | 'obsidian';

export type GameStatus = 'playing' | 'victory' | 'defeat';

export type FailReason =
  | null
  | 'hero_burned'
  | 'hero_crushed'
  | 'hero_slain'
  | 'gold_melted';

export interface WallSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thickness?: number;
}

export interface PinDef {
  id: string;
  /** Handle/ring end (pin slides toward this direction). */
  ax: number;
  ay: number;
  /** Tip end inside the dungeon. */
  bx: number;
  by: number;
  pullDistance?: number;
  label?: string;
}

export interface ClusterDef {
  kind: SubstanceKind;
  x: number;
  y: number;
  cols: number;
  rows: number;
  spacing?: number;
}

export interface BoulderDef {
  x: number;
  y: number;
  radius?: number;
}

export interface GoblinDef {
  id: string;
  x: number;
  y: number;
  radius?: number;
}

export interface TorchDef {
  x: number;
  y: number;
}

export interface LevelDef {
  id: number;
  title: string;
  subtitle: string;
  objective: string;
  walls: WallSegment[];
  pins: PinDef[];
  clusters: ClusterDef[];
  boulders: BoulderDef[];
  goblins: GoblinDef[];
  hero: { x: number; y: number; radius?: number };
  requiredGold: number;
  /** Recommended winning pin pull sequence (used for Hint & automated tests). */
  solution: string[];
  torches?: TorchDef[];
}

export interface PinState {
  id: string;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  ux: number;
  uy: number;
  length: number;
  pullDistance: number;
  state: 'closed' | 'pulling' | 'removed';
  pullProgress: number;
  label?: string;
}

export interface Particle {
  id: number;
  kind: SubstanceKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  coolingCharges: number;
  phase: number;
}

export interface BoulderState {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  angle: number;
  omega: number;
}

export interface GoblinState {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alive: boolean;
  facing: number;
  deathTimer: number;
}

export interface HeroState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alive: boolean;
  facing: number;
  celebrateTimer: number;
  walkCycle: number;
}

export type FxKind = 'steam' | 'spark' | 'coin' | 'poof' | 'ember';

export interface VisualFx {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  kind: FxKind;
}

export type SoundEvent =
  | 'pinPull'
  | 'sizzle'
  | 'coin'
  | 'goblinDie'
  | 'boulderHit'
  | 'victory'
  | 'defeat';

export interface SimState {
  levelId: number;
  level: LevelDef;
  width: number;
  height: number;
  time: number;
  status: GameStatus;
  failReason: FailReason;
  walls: WallSegment[];
  pins: PinState[];
  particles: Particle[];
  boulders: BoulderState[];
  goblins: GoblinState[];
  hero: HeroState;
  fx: VisualFx[];
  goldCollected: number;
  totalGoldSpawned: number;
  requiredGold: number;
  pinsPulled: string[];
  events: SoundEvent[];
  rngState: number;
  nextEntityId: number;
  screenShake: number;
}
