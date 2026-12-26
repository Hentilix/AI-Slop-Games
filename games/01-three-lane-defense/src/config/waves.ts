export interface WaveDef {
  wave: number;
  duration: number; // Seconds of active spawning before wave ends
  mobCount: number;
  mobHp: number;
  mobSpeed: number;
  mobTier: 0 | 1 | 2 | 3; // Visual & armor evolution tier of normal mobs
  heavyMobRatio: number; // Fraction of mobs spawned as tanky armored heavy vanguards (2.4-2.7x HP)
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
    duration: 11.0,
    mobCount: 78,
    mobHp: 7.5,
    mobSpeed: 4.5,
    mobTier: 0,
    heavyMobRatio: 0,
    eliteCount: 0,
    eliteHp: 0,
    eliteSpeed: 0,
    leftTileSpeed: 5.4,
    leftTileValue: 1,
  },
  {
    wave: 2,
    duration: 12.0,
    mobCount: 135,
    mobHp: 20.0,
    mobSpeed: 4.85,
    mobTier: 0,
    heavyMobRatio: 0.08,
    eliteCount: 0,
    eliteHp: 0,
    eliteSpeed: 0,
    leftTileSpeed: 5.55,
    leftTileValue: 1,
  },
  {
    wave: 3,
    duration: 13.5,
    mobCount: 185,
    mobHp: 56.0,
    mobSpeed: 4.95,
    mobTier: 1,
    heavyMobRatio: 0.12,
    eliteCount: 1,
    eliteHp: 7200,
    eliteSpeed: 2.05,
    leftTileSpeed: 5.7,
    leftTileValue: 1,
  },
  {
    wave: 4,
    duration: 13.0,
    mobCount: 235,
    mobHp: 180.0,
    mobSpeed: 5.1,
    mobTier: 1,
    heavyMobRatio: 0.16,
    eliteCount: 0,
    eliteHp: 0,
    eliteSpeed: 0,
    leftTileSpeed: 5.8,
    leftTileValue: 2,
    leftBlockerHp: 480,
    leftBlockerRewardCount: 4,
  },
  {
    wave: 5,
    duration: 13.5,
    mobCount: 290,
    mobHp: 390.0,
    mobSpeed: 5.25,
    mobTier: 2,
    heavyMobRatio: 0.18,
    eliteCount: 0,
    eliteHp: 0,
    eliteSpeed: 0,
    leftTileSpeed: 5.9,
    leftTileValue: 2,
  },
  {
    wave: 6,
    duration: 14.5,
    mobCount: 340,
    mobHp: 780.0,
    mobSpeed: 5.4,
    mobTier: 2,
    heavyMobRatio: 0.2,
    eliteCount: 1,
    eliteHp: 38000,
    eliteSpeed: 2.0,
    leftTileSpeed: 6.0,
    leftTileValue: 2,
  },
  {
    wave: 7,
    duration: 14.0,
    mobCount: 390,
    mobHp: 1450.0,
    mobSpeed: 5.55,
    mobTier: 2,
    heavyMobRatio: 0.22,
    eliteCount: 0,
    eliteHp: 0,
    eliteSpeed: 0,
    leftTileSpeed: 6.1,
    leftTileValue: 3,
    leftBlockerHp: 3200,
    leftBlockerRewardCount: 5,
  },
  {
    wave: 8,
    duration: 14.5,
    mobCount: 440,
    mobHp: 2100.0,
    mobSpeed: 5.7,
    mobTier: 3,
    heavyMobRatio: 0.24,
    eliteCount: 1,
    eliteHp: 105000,
    eliteSpeed: 1.95,
    leftTileSpeed: 6.2,
    leftTileValue: 3,
  },
  {
    wave: 9,
    duration: 15.5,
    mobCount: 490,
    mobHp: 3900.0,
    mobSpeed: 5.8,
    mobTier: 3,
    heavyMobRatio: 0.26,
    eliteCount: 2,
    eliteHp: 185000,
    eliteSpeed: 1.9,
    leftTileSpeed: 6.3,
    leftTileValue: 4,
  },
  {
    wave: 10,
    duration: 17.0,
    mobCount: 550,
    mobHp: 6800.0,
    mobSpeed: 5.9,
    mobTier: 3,
    heavyMobRatio: 0.28,
    eliteCount: 2,
    eliteHp: 490000,
    vanguardEliteHp: 195000,
    eliteSpeed: 1.8,
    isBossWave: true,
    leftTileSpeed: 6.4,
    leftTileValue: 4,
    leftBlockerHp: 16000,
    leftBlockerRewardCount: 6,
  },
];

export const TOTAL_CAMPAIGN_WAVES = CAMPAIGN_WAVES.length;

export function getWaveDef(waveNumber: number): WaveDef {
  if (waveNumber <= CAMPAIGN_WAVES.length) {
    return CAMPAIGN_WAVES[waveNumber - 1];
  }
  const extra = waveNumber - CAMPAIGN_WAVES.length;
  const hpScale = Math.pow(1.36, extra);
  const mobHpScale = Math.pow(1.42, extra);
  const isBossWave = extra % 5 === 0;
  const eliteCount = isBossWave ? 2 : extra % 2 === 0 ? 2 : 1;
  return {
    wave: waveNumber,
    duration: 15.0,
    mobCount: Math.min(640, 550 + extra * 20),
    mobHp: Math.round(6800 * mobHpScale),
    mobSpeed: Math.min(7.0, 5.9 + extra * 0.07),
    mobTier: 3,
    heavyMobRatio: Math.min(0.4, 0.28 + extra * 0.02),
    eliteCount,
    eliteHp: Math.round((isBossWave ? 580000 : 225000) * hpScale),
    vanguardEliteHp: isBossWave ? Math.round(235000 * hpScale) : undefined,
    eliteSpeed: isBossWave ? 1.8 : 1.95,
    isBossWave,
    leftTileSpeed: 6.6,
    leftTileValue: Math.min(8, 4 + Math.floor(extra / 3)),
    leftBlockerHp: extra % 3 === 1 ? Math.round(20000 * hpScale) : undefined,
    leftBlockerRewardCount: extra % 3 === 1 ? 5 : undefined,
  };
}
