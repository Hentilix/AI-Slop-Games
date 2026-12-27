import type { CratePreviewKind } from '../config/weapons';

export type GamePhase = 'title' | 'playing' | 'victory' | 'gameover';

export type GameMode = 'classic' | 'gates';

export type EnemyKind = 'mob' | 'elite' | 'boss';

export type CrateRewardKind = 'weapon' | 'stat' | 'heal';

export type StatBuffKind = 'damage' | 'firerate' | 'pierce' | 'squad';

export interface SquadUnitSlot {
  x: number;
  z: number;
  isGold: boolean;
  powerWeight: number;
  recoil: number; // 0..1 visual fire kickback
}

export interface Enemy {
  id: number;
  kind: EnemyKind;
  x: number;
  z: number;
  radius: number;
  hp: number;
  maxHp: number;
  speed: number;
  hitFlash: number; // seconds remaining
  wobblePhase: number;
  mobTier?: number; // 0..3 visual & armor tier for normal mobs
  isHeavy?: boolean; // Heavy armored vanguard mob (2.4-2.7x HP + shield silhouette)
}

export interface Bullet {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  damage: number;
  pierceLeft: number;
  hitIds: number[];
  explosionRadius: number;
  splashFactor: number;
  knockback: number;
  color: number;
  length: number;
  radius: number;
  fromGold: boolean;
  passedGateIds: number[];
  amplifiedMult: number;
}

export interface MultiplierGate {
  id: number;
  x: number;
  z: number;
  halfW: number;
  multiplier: 2 | 3;
  vx: number;
  minX: number;
  maxX: number;
  pulseTimer: number;
  remainingTime: number;
  maxTime: number;
  triggersCount: number;
}

export interface ReinforcementTile {
  id: number;
  x: number;
  z: number;
  value: number;
  speed: number;
  heldByBlocker: boolean;
}

export interface LeftLaneBlocker {
  active: boolean;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  hitFlash: number;
  shake: number;
  rewardCount: number;
  rewardValue: number;
}

export interface WeaponCrate {
  id: number;
  pairId: number;
  slotIndex: 0 | 1;
  x: number;
  z: number;
  dropY: number; // >0 while dropping in from above
  hp: number;
  maxHp: number;
  rewardKind: CrateRewardKind;
  targetTier: number; // WEAPONS index for weapon crates
  isOverdrive: boolean;
  overdriveLevel: number; // 0 for normal tiers, >=1 for procedural overdrive tiers
  overdriveVariant?: 'blast' | 'pierce';
  statKind?: StatBuffKind;
  statAmount?: number;
  healAmount?: number;
  tag: string;
  title: string;
  subtitle: string;
  accentColor: number;
  visualKind: CratePreviewKind;
  hitFlash: number;
  shake: number;
}

export interface SimEvent {
  type:
    | 'shoot'
    | 'enemy_hit'
    | 'enemy_kill'
    | 'explosion'
    | 'pickup'
    | 'crate_hit'
    | 'crate_break'
    | 'crate_dismiss'
    | 'heal'
    | 'blocker_hit'
    | 'blocker_break'
    | 'breach'
    | 'elite_spawn'
    | 'elite_wipe'
    | 'gate_multiply'
    | 'kill_streak'
    | 'victory';
  x: number;
  z: number;
  value?: number;
  color?: number;
  label?: string;
  radius?: number;
  isElite?: boolean;
}

export interface SimStats {
  kills: number;
  eliteKills: number;
  peakSquad: number;
  cratesBroken: number;
  gatesTriggered: number;
  bestStreak: number;
  elapsedTime: number;
}

export interface SimState {
  phase: GamePhase;
  mode: GameMode;
  paused: boolean;
  endlessMode: boolean;
  wave: number;
  waveElapsed: number;
  waveMobsSpawned: number;
  waveElitesSpawned: number;
  waveBannerTimer: number;

  playerX: number;
  targetX: number;
  playerTilt: number;
  squadCount: number;
  squadSlots: SquadUnitSlot[];
  squadHalfWidth: number;
  upgradeGlowTimer: number;

  defenseHp: number;
  maxDefenseHp: number;
  defenseAlertTimer: number;
  breachFlashTimer: number;

  weaponTier: number;
  weaponRank: number;
  overdriveLevel: number;
  damageMultiplier: number;
  fireRateMultiplier: number;
  bonusPierce: number;
  bonusSplashRadius: number;
  fireCooldown: number;
  pickupCombo: number;
  pickupComboTimer: number;
  killStreak: number;
  killStreakTimer: number;
  hitStopTimer: number;

  enemies: Enemy[];
  bullets: Bullet[];
  reinforcementTiles: ReinforcementTile[];
  leftBlocker: LeftLaneBlocker;
  crates: WeaponCrate[];
  activeCrateId: number | null;
  rightConveyorOffset: number;
  activeCrateSlot: -1 | 0 | 1;
  multiplierGates: MultiplierGate[];

  conveyorOffset: number;
  stats: SimStats;
  events: SimEvent[];
}
