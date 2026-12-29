export type ItemCategory = 'weapon' | 'shield' | 'relic';

export type ItemDefId =
  | 'dagger'
  | 'sword'
  | 'bow'
  | 'frost'
  | 'shield'
  | 'blunderbuss'
  | 'haste'
  | 'forge'
  | 'armor';

export type Rotation = 0 | 1;

export interface ItemDef {
  id: ItemDefId;
  name: string;
  enName: string;
  category: ItemCategory;
  baseW: number;
  baseH: number;
  baseCost: number;
  /** Base cooldown in seconds (0 for passive relics). */
  baseCooldown: number;
  /** Base damage or shield value at Tier 1. */
  basePower: number;
  /** Visual accent color */
  color: string;
  /** Short Chinese tag */
  tag: string;
  /** Short Chinese description */
  desc: string;
  /** Whether this item projects star synergy to orthogonal neighbors */
  starKind?: 'haste' | 'forge' | 'armor';
}

export interface GridItem {
  id: string;
  defId: ItemDefId;
  tier: number; // 1..4
  col: number;
  row: number;
  rotation: Rotation;
  /** Runtime battle cooldown accumulator */
  cooldownTimer: number;
  /** Visual pulse timer when fired or merged */
  pulseTimer: number;
  /** Total damage or shield contributed in current battle */
  battleStat: number;
}

export interface ShopSlot {
  defId: ItemDefId;
  tier: number;
  cost: number;
  locked: boolean;
  sold: boolean;
}

export interface SynergyLink {
  sourceId: string;
  targetId: string;
  kind: 'haste' | 'forge' | 'armor';
  value: number;
}

export interface ItemSynergyBonus {
  speedMult: number;
  powerMult: number;
  starCount: number;
}

export interface SynergyResult {
  links: SynergyLink[];
  bonuses: Record<string, ItemSynergyBonus>;
  heroStartShield: number;
}

export type EnemyKind =
  | 'goblin'
  | 'orc'
  | 'shieldbearer'
  | 'bomber'
  | 'miniboss'
  | 'boss';

export interface EnemyEntity {
  id: string;
  kind: EnemyKind;
  name: string;
  x: number;
  y: number;
  radius: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  attackCooldown: number;
  attackTimer: number;
  chillTimer: number;
  hitFlash: number;
  knockbackResist: number;
  isBoss: boolean;
  summonTimer: number;
  walkPhase: number;
}

export type ProjectileKind = 'dagger' | 'arrow' | 'frost' | 'pellet';

export interface Projectile {
  id: string;
  kind: ProjectileKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  damage: number;
  pierceLeft: number;
  hitIds: string[];
  chillDuration: number;
  splashRadius: number;
  knockback: number;
  color: string;
  sourceItemId: string;
}

export interface FloatingText {
  id: string;
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface SlashEffect {
  x: number;
  y: number;
  radius: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface HeroState {
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  hitFlash: number;
  attackAnim: number;
}

export interface WaveSpawnEntry {
  time: number;
  kind: EnemyKind;
  lane: number; // 0, 1, 2
}

export type GamePhase = 'prep' | 'battle' | 'victory' | 'defeat';

export type SimEvent =
  | { type: 'attack'; defId: ItemDefId; itemId: string }
  | { type: 'shield'; amount: number; itemId: string }
  | { type: 'hit'; kind: EnemyKind; amount: number; crit?: boolean }
  | { type: 'chill'; enemyId: string }
  | { type: 'enemy_die'; kind: EnemyKind; isBoss: boolean }
  | { type: 'hero_hit'; damage: number; blocked: number }
  | { type: 'merge'; defId: ItemDefId; newTier: number; col: number; row: number }
  | { type: 'expand'; col: number; row: number }
  | { type: 'buy'; defId: ItemDefId; cost: number }
  | { type: 'sell'; defId: ItemDefId; refund: number }
  | { type: 'refresh'; cost: number }
  | { type: 'wave_start'; wave: number }
  | { type: 'wave_clear'; wave: number; goldReward: number; expandReward: number }
  | { type: 'victory'; wave: number; score: number }
  | { type: 'defeat'; wave: number; score: number };

export interface GameState {
  phase: GamePhase;
  wave: number;
  maxWaves: number;
  gold: number;
  refreshCost: number;
  expandTokens: number;
  score: number;
  totalKills: number;
  totalMerges: number;
  /** 6 cols x 5 rows boolean unlock mask: unlocked[row][col] */
  unlocked: boolean[][];
  items: GridItem[];
  shop: ShopSlot[];
  hero: HeroState;
  enemies: EnemyEntity[];
  projectiles: Projectile[];
  floatingTexts: FloatingText[];
  particles: Particle[];
  slashes: SlashEffect[];
  spawnQueue: WaveSpawnEntry[];
  battleTime: number;
  waveTotalEnemies: number;
  waveKilledEnemies: number;
  seed: number;
  nextId: number;
  events: SimEvent[];
}
