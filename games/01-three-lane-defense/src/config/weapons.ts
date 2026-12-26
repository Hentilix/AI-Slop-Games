export type WeaponVisualKind =
  | 'rifle'
  | 'twin'
  | 'shotgun'
  | 'railgun'
  | 'rocket'
  | 'gatling'
  | 'tesla'
  | 'plasma'
  | 'laser'
  | 'nova'
  | 'overdrive';

export type CratePreviewKind =
  | WeaponVisualKind
  | 'stat_damage'
  | 'stat_firerate'
  | 'stat_pierce'
  | 'stat_squad'
  | 'heal_wall';

export interface WeaponDef {
  tier: number;
  rank: number; // Branching power rank (0 = starter, 1..5 = two-choice weapon tiers)
  name: string;
  shortDesc: string;
  crateHp: number; // Base HP of the right-lane crate to unlock THIS weapon
  fireRate: number; // Shots per second per consolidated stream
  damage: number; // Base damage per pellet (per 1 squad power)
  pellets: number; // Projectiles per shot per stream
  spreadRad: number; // Total angular spread across pellets
  pierce: number; // Number of enemies each projectile can hit
  explosionRadius: number; // >0 triggers AOE splash
  splashFactor: number; // Splash damage multiplier
  knockback: number; // Z pushback on normal enemies
  bulletSpeed: number;
  bulletColor: number;
  bulletLength: number;
  bulletRadius: number;
  visualKind: WeaponVisualKind;
}

export const WEAPONS: readonly WeaponDef[] = [
  {
    tier: 0,
    rank: 0,
    name: '单管步枪',
    shortDesc: '基础点射',
    crateHp: 0,
    fireRate: 2.6,
    damage: 1.9,
    pellets: 1,
    spreadRad: 0,
    pierce: 1,
    explosionRadius: 0,
    splashFactor: 0,
    knockback: 0.03,
    bulletSpeed: 38,
    bulletColor: 0x38bdf8,
    bulletLength: 0.72,
    bulletRadius: 0.13,
    visualKind: 'rifle',
  },
  // Rank 1 Pair: Rapid Twin vs Knockback Shotgun
  {
    tier: 1,
    rank: 1,
    name: '双联速射枪',
    shortDesc: '双管连射·精准压制',
    crateHp: 105,
    fireRate: 3.2,
    damage: 1.38,
    pellets: 2,
    spreadRad: 0.05,
    pierce: 1,
    explosionRadius: 0,
    splashFactor: 0,
    knockback: 0.03,
    bulletSpeed: 42,
    bulletColor: 0x60a5fa,
    bulletLength: 0.78,
    bulletRadius: 0.13,
    visualKind: 'twin',
  },
  {
    tier: 2,
    rank: 1,
    name: '爆裂霰弹枪',
    shortDesc: '三发扇面·击退怪墙',
    crateHp: 110,
    fireRate: 2.35,
    damage: 1.35,
    pellets: 3,
    spreadRad: 0.25,
    pierce: 1,
    explosionRadius: 0,
    splashFactor: 0,
    knockback: 0.14,
    bulletSpeed: 40,
    bulletColor: 0xfbbf24,
    bulletLength: 0.64,
    bulletRadius: 0.15,
    visualKind: 'shotgun',
  },
  // Rank 2 Pair: Piercing Railgun vs AOE Rocket
  {
    tier: 3,
    rank: 2,
    name: '穿透磁轨炮',
    shortDesc: '高速光束·连穿3敌',
    crateHp: 1200,
    fireRate: 2.25,
    damage: 7.4,
    pellets: 1,
    spreadRad: 0,
    pierce: 3,
    explosionRadius: 0,
    splashFactor: 0,
    knockback: 0.04,
    bulletSpeed: 58,
    bulletColor: 0x22d3ee,
    bulletLength: 1.55,
    bulletRadius: 0.13,
    visualKind: 'railgun',
  },
  {
    tier: 4,
    rank: 2,
    name: '爆裂火箭炮',
    shortDesc: '范围爆破·清潮利器',
    crateHp: 1250,
    fireRate: 1.78,
    damage: 10.6,
    pellets: 1,
    spreadRad: 0,
    pierce: 1,
    explosionRadius: 1.9,
    splashFactor: 0.52,
    knockback: 0.16,
    bulletSpeed: 36,
    bulletColor: 0xf97316,
    bulletLength: 1.08,
    bulletRadius: 0.22,
    visualKind: 'rocket',
  },
  // Rank 3 Pair: Rapid Gatling vs Chain-Pierce Tesla
  {
    tier: 5,
    rank: 3,
    name: '毁灭加特林',
    shortDesc: '双链狂扫·穿透微溅',
    crateHp: 8500,
    fireRate: 4.2,
    damage: 3.7,
    pellets: 2,
    spreadRad: 0.09,
    pierce: 2,
    explosionRadius: 0.8,
    splashFactor: 0.34,
    knockback: 0.04,
    bulletSpeed: 52,
    bulletColor: 0xe879f9,
    bulletLength: 1.15,
    bulletRadius: 0.15,
    visualKind: 'gatling',
  },
  {
    tier: 6,
    rank: 3,
    name: '电弧特斯拉炮',
    shortDesc: '高压电弧·连穿4敌+电爆',
    crateHp: 8800,
    fireRate: 2.6,
    damage: 13.0,
    pellets: 1,
    spreadRad: 0,
    pierce: 4,
    explosionRadius: 1.35,
    splashFactor: 0.44,
    knockback: 0.05,
    bulletSpeed: 56,
    bulletColor: 0x38f9d7,
    bulletLength: 1.45,
    bulletRadius: 0.17,
    visualKind: 'tesla',
  },
  // Rank 4 Pair: Twin Heavy Plasma vs Orbital Piercing Laser
  {
    tier: 7,
    rank: 4,
    name: '双联重型离子炮',
    shortDesc: '双发离子团·穿透轰炸',
    crateHp: 38000,
    fireRate: 2.8,
    damage: 10.5,
    pellets: 2,
    spreadRad: 0.07,
    pierce: 3,
    explosionRadius: 1.15,
    splashFactor: 0.44,
    knockback: 0.06,
    bulletSpeed: 50,
    bulletColor: 0x4ade80,
    bulletLength: 1.25,
    bulletRadius: 0.18,
    visualKind: 'plasma',
  },
  {
    tier: 8,
    rank: 4,
    name: '轨道光束加农',
    shortDesc: '深红激光·贯通6敌',
    crateHp: 40000,
    fireRate: 2.4,
    damage: 26.5,
    pellets: 1,
    spreadRad: 0,
    pierce: 6,
    explosionRadius: 0.95,
    splashFactor: 0.4,
    knockback: 0.04,
    bulletSpeed: 66,
    bulletColor: 0xf43f5e,
    bulletLength: 2.05,
    bulletRadius: 0.16,
    visualKind: 'laser',
  },
  // Rank 5 Ultimate: Star-Core Nova Cannon
  {
    tier: 9,
    rank: 5,
    name: '星核歼星炮',
    shortDesc: '双星核弹·大范围湮灭',
    crateHp: 135000,
    fireRate: 2.35,
    damage: 23.5,
    pellets: 2,
    spreadRad: 0.09,
    pierce: 4,
    explosionRadius: 2.05,
    splashFactor: 0.52,
    knockback: 0.1,
    bulletSpeed: 54,
    bulletColor: 0xfde047,
    bulletLength: 1.5,
    bulletRadius: 0.22,
    visualKind: 'nova',
  },
];

export const WEAPON_RANK_BANDS: ReadonlyArray<readonly number[]> = [
  [1, 2], // Rank 1
  [3, 4], // Rank 2
  [5, 6], // Rank 3
  [7, 8], // Rank 4
  [9], // Rank 5 (paired with Overdrive evolution or strong buff)
];

export const MAX_WEAPON_TIER = WEAPONS.length - 1;
export const MAX_WEAPON_RANK = WEAPON_RANK_BANDS.length;
export const OVERDRIVE_BASE_CRATE_HP = 260000;
export const OVERDRIVE_HP_GROWTH = 1.75;
export const OVERDRIVE_DAMAGE_BONUS = 0.3;

const OVERDRIVE_THEMES: ReadonlyArray<{ title: string; color: number }> = [
  { title: '炽阳核炮', color: 0xfb923c },
  { title: '量子裂变炮', color: 0x22d3ee },
  { title: '反物质矩阵', color: 0xf43f5e },
  { title: '翡翠超导炮', color: 0x34d399 },
  { title: '虚空坍缩炮', color: 0xc084fc },
  { title: '星穹棱镜炮', color: 0xfef08a },
];

export function getOverdriveMeta(level: number): { name: string; color: number } {
  const safeLevel = Math.max(1, Math.floor(level));
  const theme = OVERDRIVE_THEMES[(safeLevel - 1) % OVERDRIVE_THEMES.length];
  return {
    name: `${theme.title} Mk.${safeLevel}`,
    color: theme.color,
  };
}
