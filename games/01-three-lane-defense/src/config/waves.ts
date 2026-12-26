export interface WaveDef {
  wave: number;
  duration: number; // Seconds of active spawning before wave ends
  mobCount: number;
  mobHp: number;
  mobSpeed: number;
  eliteCount: number;
  eliteHp: number;
  eliteSpeed: number;
  isBossWave?: boolean;
  leftTileInterval: number; // Seconds between left-lane reinforcement tiles
  leftTileValue: number; // +1, +2, +3
  leftBlockerHp?: number; // Optional low-HP blocker on left lane guarding bonus burst
  leftBlockerRewardCount?: number; // Number of bonus tiles queued behind blocker
}

export const CAMPAIGN_WAVES: readonly WaveDef[] = [
  {
    wave: 1,
    duration: 9.0,
    mobCount: 16,
    mobHp: 3.6,
    mobSpeed: 4.3,
    eliteCount: 0,
    eliteHp: 0,
    eliteSpeed: 0,
    leftTileInterval: 1.35,
    leftTileValue: 1,
  },
  {
    wave: 2,
    duration: 9.5,
    mobCount: 28,
    mobHp: 5.5,
    mobSpeed: 4.6,
    eliteCount: 0,
    eliteHp: 0,
    eliteSpeed: 0,
    leftTileInterval: 1.25,
    leftTileValue: 1,
  },
  {
    wave: 3,
    duration: 11.5,
    mobCount: 34,
    mobHp: 8.0,
    mobSpeed: 4.8,
    eliteCount: 1,
    eliteHp: 260,
    eliteSpeed: 2.55,
    leftTileInterval: 1.2,
    leftTileValue: 1,
  },
  {
    wave: 4,
    duration: 10.0,
    mobCount: 44,
    mobHp: 11.5,
    mobSpeed: 5.0,
    eliteCount: 0,
    eliteHp: 0,
    eliteSpeed: 0,
    leftTileInterval: 1.2,
    leftTileValue: 1,
    leftBlockerHp: 24,
    leftBlockerRewardCount: 4,
  },
  {
    wave: 5,
    duration: 10.5,
    mobCount: 54,
    mobHp: 16.0,
    mobSpeed: 5.2,
    eliteCount: 0,
    eliteHp: 0,
    eliteSpeed: 0,
    leftTileInterval: 1.15,
    leftTileValue: 2,
  },
  {
    wave: 6,
    duration: 12.5,
    mobCount: 58,
    mobHp: 22.0,
    mobSpeed: 5.3,
    eliteCount: 1,
    eliteHp: 950,
    eliteSpeed: 2.45,
    leftTileInterval: 1.15,
    leftTileValue: 2,
  },
  {
    wave: 7,
    duration: 11.0,
    mobCount: 68,
    mobHp: 29.0,
    mobSpeed: 5.4,
    eliteCount: 0,
    eliteHp: 0,
    eliteSpeed: 0,
    leftTileInterval: 1.1,
    leftTileValue: 2,
    leftBlockerHp: 90,
    leftBlockerRewardCount: 5,
  },
  {
    wave: 8,
    duration: 11.5,
    mobCount: 80,
    mobHp: 38.0,
    mobSpeed: 5.5,
    eliteCount: 0,
    eliteHp: 0,
    eliteSpeed: 0,
    leftTileInterval: 1.1,
    leftTileValue: 2,
  },
  {
    wave: 9,
    duration: 13.0,
    mobCount: 84,
    mobHp: 48.0,
    mobSpeed: 5.6,
    eliteCount: 2,
    eliteHp: 1850,
    eliteSpeed: 2.35,
    leftTileInterval: 1.05,
    leftTileValue: 3,
  },
  {
    wave: 10,
    duration: 14.5,
    mobCount: 95,
    mobHp: 62.0,
    mobSpeed: 5.6,
    eliteCount: 1,
    eliteHp: 5200,
    eliteSpeed: 2.05,
    isBossWave: true,
    leftTileInterval: 1.0,
    leftTileValue: 3,
    leftBlockerHp: 220,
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
  const isBossWave = extra % 5 === 0;
  const eliteCount = isBossWave ? 1 : extra % 2 === 0 ? 2 : 1;
  return {
    wave: waveNumber,
    duration: 13.0,
    mobCount: Math.min(180, 95 + extra * 10),
    mobHp: Math.round(62 * hpScale),
    mobSpeed: Math.min(6.8, 5.6 + extra * 0.08),
    eliteCount,
    eliteHp: Math.round((isBossWave ? 5800 : 2200) * hpScale),
    eliteSpeed: isBossWave ? 2.1 : 2.4,
    isBossWave,
    leftTileInterval: 0.95,
    leftTileValue: Math.min(6, 3 + Math.floor(extra / 3)),
    leftBlockerHp: extra % 3 === 1 ? Math.round(280 * hpScale) : undefined,
    leftBlockerRewardCount: extra % 3 === 1 ? 5 : undefined,
  };
}
