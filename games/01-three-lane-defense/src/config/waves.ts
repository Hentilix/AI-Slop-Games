export interface WaveDef {
  wave: number;
  duration: number; // Seconds of active spawning before wave ends
  mobCount: number;
  mobHp: number;
  mobSpeed: number;
  mobTier: 0 | 1 | 2 | 3; // Visual & armor evolution tier of normal mobs
  heavyMobRatio: number; // Fraction of mobs spawned as tanky armored heavy vanguards (2.2-2.5x HP)
  eliteCount: number;
  eliteHp: number;
  eliteSpeed: number;
  vanguardEliteHp?: number; // Optional escort elite HP on boss waves
  isBossWave?: boolean;
  leftTileSpeed: number; // Conveyor belt speed (tightly packed tiles ride continuously at this speed)
  leftTileValue: number; // +1, +2, +3, +4...
  leftBlockerHp?: number; // Optional blocker on left lane guarding bonus burst
  leftBlockerRewardCount?: number; // Number of front queued tiles upgraded when blocker breaks
}

export const CAMPAIGN_WAVES: readonly WaveDef[] = [
  {
    wave: 1,
    duration: 14.0,
    mobCount: 168,
    mobHp: 2,
    mobSpeed: 1.5,
    mobTier: 0,
    heavyMobRatio: 0,
    eliteCount: 0,
    eliteHp: 0,
    eliteSpeed: 0,
    leftTileSpeed: 6.2,
    leftTileValue: 1,
  },
  {
    wave: 2,
    duration: 14.5,
    mobCount: 196,
    mobHp: 2,
    mobSpeed: 1.55,
    mobTier: 0,
    heavyMobRatio: 0.03,
    eliteCount: 0,
    eliteHp: 0,
    eliteSpeed: 0,
    leftTileSpeed: 6.3,
    leftTileValue: 2,
  },
  {
    wave: 3,
    duration: 15.0,
    mobCount: 217,
    mobHp: 2,
    mobSpeed: 1.6,
    mobTier: 0,
    heavyMobRatio: 0.06,
    eliteCount: 1,
    eliteHp: 1200,
    eliteSpeed: 1.15,
    leftTileSpeed: 6.4,
    leftTileValue: 2,
  },
  {
    wave: 4,
    duration: 15.5,
    mobCount: 238,
    mobHp: 40,
    mobSpeed: 1.65,
    mobTier: 1,
    heavyMobRatio: 0.09,
    eliteCount: 0,
    eliteHp: 0,
    eliteSpeed: 0,
    leftTileSpeed: 6.5,
    leftTileValue: 3,
    leftBlockerHp: 260,
    leftBlockerRewardCount: 5,
  },
  {
    wave: 5,
    duration: 16.0,
    mobCount: 259,
    mobHp: 40,
    mobSpeed: 1.7,
    mobTier: 1,
    heavyMobRatio: 0.12,
    eliteCount: 0,
    eliteHp: 0,
    eliteSpeed: 0,
    leftTileSpeed: 6.6,
    leftTileValue: 3,
  },
  {
    wave: 6,
    duration: 16.5,
    mobCount: 280,
    mobHp: 40,
    mobSpeed: 1.8,
    mobTier: 1,
    heavyMobRatio: 0.15,
    eliteCount: 1,
    eliteHp: 7500,
    eliteSpeed: 1.15,
    leftTileSpeed: 6.7,
    leftTileValue: 4,
  },
  {
    wave: 7,
    duration: 17.0,
    mobCount: 301,
    mobHp: 220,
    mobSpeed: 1.85,
    mobTier: 2,
    heavyMobRatio: 0.18,
    eliteCount: 0,
    eliteHp: 0,
    eliteSpeed: 0,
    leftTileSpeed: 6.8,
    leftTileValue: 4,
    leftBlockerHp: 1400,
    leftBlockerRewardCount: 6,
  },
  {
    wave: 8,
    duration: 17.5,
    mobCount: 322,
    mobHp: 220,
    mobSpeed: 1.9,
    mobTier: 2,
    heavyMobRatio: 0.2,
    eliteCount: 1,
    eliteHp: 22000,
    eliteSpeed: 1.1,
    leftTileSpeed: 6.9,
    leftTileValue: 5,
  },
  {
    wave: 9,
    duration: 18.0,
    mobCount: 350,
    mobHp: 220,
    mobSpeed: 2,
    mobTier: 2,
    heavyMobRatio: 0.22,
    eliteCount: 2,
    eliteHp: 36000,
    eliteSpeed: 1.1,
    leftTileSpeed: 7,
    leftTileValue: 5,
  },
  {
    wave: 10,
    duration: 18.5,
    mobCount: 385,
    mobHp: 220,
    mobSpeed: 2.05,
    mobTier: 3,
    heavyMobRatio: 0.24,
    eliteCount: 2,
    eliteHp: 115000,
    vanguardEliteHp: 45000,
    eliteSpeed: 1,
    isBossWave: true,
    leftTileSpeed: 7.2,
    leftTileValue: 6,
    leftBlockerHp: 6000,
    leftBlockerRewardCount: 6,
  },
];

export const TOTAL_CAMPAIGN_WAVES = CAMPAIGN_WAVES.length;

export function getWaveDef(waveNumber: number): WaveDef {
  if (waveNumber <= CAMPAIGN_WAVES.length) {
    return CAMPAIGN_WAVES[waveNumber - 1];
  }
  const extra = waveNumber - CAMPAIGN_WAVES.length;
  const hpScale = Math.pow(1.28, extra);
  const mobHpScale = Math.pow(1.22, extra);
  const isBossWave = extra % 5 === 0;
  const eliteCount = isBossWave ? 2 : extra % 2 === 0 ? 2 : 1;
  return {
    wave: waveNumber,
    duration: 18.5,
    mobCount: Math.min(520, 385 + extra * 18),
    mobHp: Math.round(220 * mobHpScale),
    mobSpeed: Math.min(2.6, 2.05 + extra * 0.05),
    mobTier: 3,
    heavyMobRatio: Math.min(0.4, 0.24 + extra * 0.02),
    eliteCount,
    eliteHp: Math.round((isBossWave ? 115000 : 45000) * hpScale),
    vanguardEliteHp: isBossWave ? Math.round(45000 * hpScale) : undefined,
    eliteSpeed: isBossWave ? 1 : 1.1,
    isBossWave,
    leftTileSpeed: 7.2,
    leftTileValue: Math.min(8, 6 + Math.floor(extra / 3)),
    leftBlockerHp: extra % 3 === 1 ? Math.round(6000 * hpScale) : undefined,
    leftBlockerRewardCount: extra % 3 === 1 ? 5 : undefined,
  };
}
