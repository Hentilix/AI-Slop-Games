export interface WaveDef {
  wave: number;
  duration: number; // Seconds of active spawning before wave ends
  mobCount: number;
  mobHp: number;
  mobSpeed: number;
  eliteCount: number;
  eliteHp: number;
  eliteSpeed: number;
  vanguardEliteHp?: number; // Optional escort elite HP on boss waves
  isBossWave?: boolean;
  leftTileInterval: number; // Seconds between left-lane reinforcement tiles
  leftTileValue: number; // +1, +2, +3, +4...
  leftBlockerHp?: number; // Optional blocker on left lane guarding bonus burst
  leftBlockerRewardCount?: number; // Number of bonus tiles queued behind blocker
}

export const CAMPAIGN_WAVES: readonly WaveDef[] = [
  {
    wave: 1,
    duration: 11.0,
    mobCount: 72,
    mobHp: 2.3,
    mobSpeed: 4.2,
    eliteCount: 0,
    eliteHp: 0,
    eliteSpeed: 0,
    leftTileInterval: 1.95,
    leftTileValue: 1,
  },
  {
    wave: 2,
    duration: 12.0,
    mobCount: 125,
    mobHp: 4.6,
    mobSpeed: 4.6,
    eliteCount: 0,
    eliteHp: 0,
    eliteSpeed: 0,
    leftTileInterval: 1.88,
    leftTileValue: 1,
  },
  {
    wave: 3,
    duration: 13.5,
    mobCount: 175,
    mobHp: 8.5,
    mobSpeed: 4.85,
    eliteCount: 1,
    eliteHp: 2100,
    eliteSpeed: 2.05,
    leftTileInterval: 1.82,
    leftTileValue: 1,
  },
  {
    wave: 4,
    duration: 13.0,
    mobCount: 225,
    mobHp: 15.0,
    mobSpeed: 5.05,
    eliteCount: 0,
    eliteHp: 0,
    eliteSpeed: 0,
    leftTileInterval: 1.78,
    leftTileValue: 2,
    leftBlockerHp: 140,
    leftBlockerRewardCount: 4,
  },
  {
    wave: 5,
    duration: 13.5,
    mobCount: 280,
    mobHp: 26.0,
    mobSpeed: 5.2,
    eliteCount: 0,
    eliteHp: 0,
    eliteSpeed: 0,
    leftTileInterval: 1.74,
    leftTileValue: 2,
  },
  {
    wave: 6,
    duration: 14.5,
    mobCount: 330,
    mobHp: 56.0,
    mobSpeed: 5.4,
    eliteCount: 1,
    eliteHp: 12500,
    eliteSpeed: 2.0,
    leftTileInterval: 1.7,
    leftTileValue: 2,
  },
  {
    wave: 7,
    duration: 14.0,
    mobCount: 380,
    mobHp: 92.0,
    mobSpeed: 5.55,
    eliteCount: 0,
    eliteHp: 0,
    eliteSpeed: 0,
    leftTileInterval: 1.66,
    leftTileValue: 3,
    leftBlockerHp: 850,
    leftBlockerRewardCount: 5,
  },
  {
    wave: 8,
    duration: 14.5,
    mobCount: 430,
    mobHp: 145.0,
    mobSpeed: 5.7,
    eliteCount: 1,
    eliteHp: 36000,
    eliteSpeed: 1.95,
    leftTileInterval: 1.62,
    leftTileValue: 3,
  },
  {
    wave: 9,
    duration: 15.5,
    mobCount: 480,
    mobHp: 220.0,
    mobSpeed: 5.8,
    eliteCount: 2,
    eliteHp: 65000,
    eliteSpeed: 1.9,
    leftTileInterval: 1.58,
    leftTileValue: 4,
  },
  {
    wave: 10,
    duration: 17.0,
    mobCount: 540,
    mobHp: 330.0,
    mobSpeed: 5.9,
    eliteCount: 2,
    eliteHp: 185000,
    vanguardEliteHp: 68000,
    eliteSpeed: 1.8,
    isBossWave: true,
    leftTileInterval: 1.54,
    leftTileValue: 4,
    leftBlockerHp: 4500,
    leftBlockerRewardCount: 6,
  },
];

export const TOTAL_CAMPAIGN_WAVES = CAMPAIGN_WAVES.length;

export function getWaveDef(waveNumber: number): WaveDef {
  if (waveNumber <= CAMPAIGN_WAVES.length) {
    return CAMPAIGN_WAVES[waveNumber - 1];
  }
  const extra = waveNumber - CAMPAIGN_WAVES.length;
  const hpScale = Math.pow(1.32, extra);
  const isBossWave = extra % 5 === 0;
  const eliteCount = isBossWave ? 2 : extra % 2 === 0 ? 2 : 1;
  return {
    wave: waveNumber,
    duration: 15.0,
    mobCount: Math.min(640, 540 + extra * 20),
    mobHp: Math.round(330 * hpScale),
    mobSpeed: Math.min(6.9, 5.9 + extra * 0.07),
    eliteCount,
    eliteHp: Math.round((isBossWave ? 220000 : 82000) * hpScale),
    vanguardEliteHp: isBossWave ? Math.round(85000 * hpScale) : undefined,
    eliteSpeed: isBossWave ? 1.75 : 1.95,
    isBossWave,
    leftTileInterval: 1.48,
    leftTileValue: Math.min(8, 4 + Math.floor(extra / 3)),
    leftBlockerHp: extra % 3 === 1 ? Math.round(5800 * hpScale) : undefined,
    leftBlockerRewardCount: extra % 3 === 1 ? 5 : undefined,
  };
}
