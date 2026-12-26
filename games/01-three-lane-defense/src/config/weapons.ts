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

export interface WeaponDef {
  tier: number;
  name: string;
  shortDesc: string;
  crateHp: number; // HP of the right-lane crate to unlock THIS tier (0 for starter)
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
  {
    tier: 1,
    name: '双联速射枪',
    shortDesc: '双管齐发·压制提速',
    crateHp: 85,
    fireRate: 3.1,
    damage: 1.2,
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
    name: '爆裂霰弹枪',
    shortDesc: '三发扇面·击退怪墙',
    crateHp: 460,
    fireRate: 2.3,
    damage: 1.6,
    pellets: 3,
    spreadRad: 0.25,
    pierce: 1,
    explosionRadius: 0,
    splashFactor: 0,
    knockback: 0.12,
    bulletSpeed: 40,
    bulletColor: 0xfbbf24,
    bulletLength: 0.64,
    bulletRadius: 0.15,
    visualKind: 'shotgun',
  },
  {
    tier: 3,
    name: '穿透磁轨炮',
    shortDesc: '高速光束·连穿3敌',
    crateHp: 1500,
    fireRate: 2.2,
    damage: 7.0,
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
    name: '爆裂火箭炮',
    shortDesc: '范围爆破·清潮利器',
    crateHp: 4200,
    fireRate: 1.75,
    damage: 12.2,
    pellets: 1,
    spreadRad: 0,
    pierce: 1,
    explosionRadius: 1.8,
    splashFactor: 0.5,
    knockback: 0.16,
    bulletSpeed: 35,
    bulletColor: 0xf97316,
    bulletLength: 1.08,
    bulletRadius: 0.22,
    visualKind: 'rocket',
  },
  {
    tier: 5,
    name: '毁灭加特林',
    shortDesc: '双链狂扫·穿透微溅',
    crateHp: 10500,
    fireRate: 4.2,
    damage: 3.6,
    pellets: 2,
    spreadRad: 0.09,
    pierce: 2,
    explosionRadius: 0.75,
    splashFactor: 0.32,
    knockback: 0.04,
    bulletSpeed: 52,
    bulletColor: 0xe879f9,
    bulletLength: 1.15,
    bulletRadius: 0.15,
    visualKind: 'gatling',
  },
  {
    tier: 6,
    name: '电弧特斯拉炮',
    shortDesc: '高压电弧·连穿4敌+电爆',
    crateHp: 23500,
    fireRate: 2.6,
    damage: 15.8,
    pellets: 1,
    spreadRad: 0,
    pierce: 4,
    explosionRadius: 1.3,
    splashFactor: 0.42,
    knockback: 0.05,
    bulletSpeed: 56,
    bulletColor: 0x38f9d7,
    bulletLength: 1.45,
    bulletRadius: 0.17,
    visualKind: 'tesla',
  },
  {
    tier: 7,
    name: '双联重型离子炮',
    shortDesc: '双发离子团·穿透轰炸',
    crateHp: 48000,
    fireRate: 2.8,
    damage: 10.2,
    pellets: 2,
    spreadRad: 0.07,
    pierce: 3,
    explosionRadius: 1.1,
    splashFactor: 0.42,
    knockback: 0.06,
    bulletSpeed: 50,
    bulletColor: 0x4ade80,
    bulletLength: 1.25,
    bulletRadius: 0.18,
    visualKind: 'plasma',
  },
  {
    tier: 8,
    name: '轨道光束加农',
    shortDesc: '深红激光·贯通6敌',
    crateHp: 90000,
    fireRate: 2.4,
    damage: 32.5,
    pellets: 1,
    spreadRad: 0,
    pierce: 6,
    explosionRadius: 0.9,
    splashFactor: 0.38,
    knockback: 0.04,
    bulletSpeed: 66,
    bulletColor: 0xf43f5e,
    bulletLength: 2.05,
    bulletRadius: 0.16,
    visualKind: 'laser',
  },
  {
    tier: 9,
    name: '星核歼星炮',
    shortDesc: '双星核弹·大范围湮灭',
    crateHp: 165000,
    fireRate: 2.3,
    damage: 23.0,
    pellets: 2,
    spreadRad: 0.09,
    pierce: 4,
    explosionRadius: 2.0,
    splashFactor: 0.5,
    knockback: 0.1,
    bulletSpeed: 54,
    bulletColor: 0xfde047,
    bulletLength: 1.5,
    bulletRadius: 0.22,
    visualKind: 'nova',
  },
];

export const MAX_WEAPON_TIER = WEAPONS.length - 1;
export const OVERDRIVE_BASE_CRATE_HP = 240000;
export const OVERDRIVE_HP_GROWTH = 1.6;
export const OVERDRIVE_DAMAGE_BONUS = 0.28;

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
