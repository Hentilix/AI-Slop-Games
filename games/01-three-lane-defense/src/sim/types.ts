import type { WeaponVisualKind } from '../config/weapons';

export type GamePhase = 'title' | 'playing' | 'victory' | 'gameover';

export type EnemyKind = 'mob' | 'elite' | 'boss';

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
  x: number;
  z: number;
  dropY: number; // >0 while dropping in from above
  hp: number;
  maxHp: number;
  targetTier: number; // next weapon tier, or MAX_WEAPON_TIER for overdrive
  isOverdrive: boolean;
  overdriveLevel: number; // 0 for normal tiers, >=1 for procedural overdrive tiers
  visualKind: WeaponVisualKind;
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
    | 'blocker_hit'
    | 'blocker_break'
    | 'breach'
    | 'elite_spawn'
    | 'elite_wipe'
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
  elapsedTime: number;
}

export interface SimState {
  phase: GamePhase;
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
  overdriveLevel: number;
  damageMultiplier: number;
  fireCooldown: number;
  pickupCombo: number;
  pickupComboTimer: number;
  hitStopTimer: number;

  enemies: Enemy[];
  bullets: Bullet[];
  reinforcementTiles: ReinforcementTile[];
  leftBlocker: LeftLaneBlocker;
  crate: WeaponCrate;

  conveyorOffset: number;
  stats: SimStats;
  events: SimEvent[];
}
