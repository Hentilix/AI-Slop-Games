export interface SaveData {
  bestWave: number;
  victories: number;
  bestScore: number;
  muted: boolean;
}

const STORAGE_KEY = 'bag-fight-save-v1';

const DEFAULT_SAVE: SaveData = {
  bestWave: 1,
  victories: 0,
  bestScore: 0,
  muted: false,
};

export function loadSave(): SaveData {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_SAVE };
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SAVE };
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    return {
      bestWave: typeof parsed.bestWave === 'number' ? parsed.bestWave : 1,
      victories: typeof parsed.victories === 'number' ? parsed.victories : 0,
      bestScore: typeof parsed.bestScore === 'number' ? parsed.bestScore : 0,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : false,
    };
  } catch {
    return { ...DEFAULT_SAVE };
  }
}

export function writeSave(data: SaveData): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

export function recordRunProgress(
  current: SaveData,
  wave: number,
  score: number,
  won: boolean,
): SaveData {
  const next: SaveData = {
    ...current,
    bestWave: Math.max(current.bestWave, wave),
    bestScore: Math.max(current.bestScore, score),
    victories: current.victories + (won ? 1 : 0),
  };
  writeSave(next);
  return next;
}
