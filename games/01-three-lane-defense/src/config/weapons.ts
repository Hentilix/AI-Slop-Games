export type WeaponVisualKind =
  | 'rifle'
  | 'twin'
  | 'shotgun'
  | 'railgun'
  | 'rocket'
  | 'gatling';

export interface WeaponDef {
  tier: number;
  name: string;
  shortDesc: string;
  crateHp: number; // HP of the right-lane crate to unlock THIS tier (0 for starter)
  fireRate: number; // Shots per second per unit
  damage: number; // Base damage per pellet
  pellets: number; // Projectiles per shot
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
    shortDesc: '稳定点射',
    crateHp: 0,
    fireRate: 3.3,
    damage: 2.0,
    pellets: 1,
    spreadRad: 0,
    pierce: 1,
    explosionRadius: 0,
    splashFactor: 0,
    knockback: 0.12,
    bulletSpeed: 38,
    bulletColor: 0x38bdf8,
    bulletLength: 0.72,
    bulletRadius: 0.13,
    visualKind: 'rifle',
  },
  {
    tier: 1,
    name: '双联速射枪',
    shortDesc: '双管齐发·射速飙升',
    crateHp: 25,
    fireRate: 4.3,
    damage: 1.7,
    pellets: 2,
    spreadRad: 0.04,
    pierce: 1,
    explosionRadius: 0,
    splashFactor: 0,
    knockback: 0.14,
    bulletSpeed: 42,
    bulletColor: 0x60a5fa,
    bulletLength: 0.78,
    bulletRadius: 0.13,
    visualKind: 'twin',
  },
  {
    tier: 2,
    name: '爆裂霰弹枪',
    shortDesc: '三发扇形·强力击退',
    crateHp: 130,
    fireRate: 2.9,
    damage: 3.1,
    pellets: 3,
    spreadRad: 0.24,
    pierce: 1,
    explosionRadius: 0,
    splashFactor: 0,
    knockback: 0.42,
    bulletSpeed: 40,
    bulletColor: 0xfbbf24,
    bulletLength: 0.62,
    bulletRadius: 0.15,
    visualKind: 'shotgun',
  },
  {
    tier: 3,
    name: '穿透磁轨炮',
    shortDesc: '高速光束·连穿3敌',
    crateHp: 420,
    fireRate: 2.7,
    damage: 8.2,
    pellets: 1,
    spreadRad: 0,
    pierce: 3,
    explosionRadius: 0,
    splashFactor: 0,
    knockback: 0.22,
    bulletSpeed: 58,
    bulletColor: 0x22d3ee,
    bulletLength: 1.55,
    bulletRadius: 0.12,
    visualKind: 'railgun',
  },
  {
    tier: 4,
    name: '爆裂火箭炮',
    shortDesc: '大范围轰炸·清潮利器',
    crateHp: 1100,
    fireRate: 1.95,
    damage: 17.0,
    pellets: 1,
    spreadRad: 0,
    pierce: 1,
    explosionRadius: 2.0,
    splashFactor: 0.65,
    knockback: 0.55,
    bulletSpeed: 34,
    bulletColor: 0xf97316,
    bulletLength: 1.05,
    bulletRadius: 0.22,
    visualKind: 'rocket',
  },
  {
    tier: 5,
    name: '毁灭加特林',
    shortDesc: '狂暴弹幕·穿透溅射',
    crateHp: 2600,
    fireRate: 6.2,
    damage: 7.4,
    pellets: 2,
    spreadRad: 0.11,
    pierce: 2,
    explosionRadius: 0.9,
    splashFactor: 0.4,
    knockback: 0.2,
    bulletSpeed: 52,
    bulletColor: 0xe879f9,
    bulletLength: 1.15,
    bulletRadius: 0.15,
    visualKind: 'gatling',
  },
];

export const MAX_WEAPON_TIER = WEAPONS.length - 1;
export const OVERDRIVE_BASE_CRATE_HP = 3600;
export const OVERDRIVE_HP_GROWTH = 1.45;
export const OVERDRIVE_DAMAGE_BONUS = 0.25;
