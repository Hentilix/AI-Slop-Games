export interface LevelRecord {
  stars: number;
  bestSeconds: number;
}

export interface SaveData {
  records: Record<number, LevelRecord>;
  muted: boolean;
}

const STORAGE_KEY = 'pixel_ant_swarm_save_v1';
const MUTED_KEY = `${STORAGE_KEY}:muted`;

export function loadSave(): SaveData {
  let muted: string | null = null;
  let parsed: Partial<SaveData> | null = null;
  try {
    muted = window.localStorage.getItem(MUTED_KEY);
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) parsed = JSON.parse(raw);
  } catch {
    return { records: {}, muted: muted === 'true' };
  }

  const records: SaveData['records'] = {};
  const saved = parsed?.records;
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
    for (const [key, record] of Object.entries(saved)) {
      const id = Number(key);
      if (!Number.isSafeInteger(id) || id <= 0 || String(id) !== key) continue;
      if (!record || typeof record !== 'object') continue;
      const { stars, bestSeconds } = record;
      if (!Number.isInteger(stars) || stars < 1 || stars > 3) continue;
      if (!Number.isFinite(bestSeconds) || bestSeconds <= 0) continue;
      records[id] = { stars, bestSeconds };
    }
  }
  return { records, muted: muted === null ? Boolean(parsed?.muted) : muted === 'true' };
}

export function saveProgress(data: SaveData): void {
  try {
    // Preserve a legacy mute preference until the first separate mute write.
    const legacy = data.muted && window.localStorage.getItem(MUTED_KEY) === null;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(legacy ? data : { records: data.records }));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function updateMuted(muted: boolean): SaveData {
  try {
    window.localStorage.setItem(MUTED_KEY, String(muted));
  } catch {
    // Keep the current session's setting when storage is unavailable.
  }
  return { records: loadSave().records, muted };
}

export function recordLevelClear(
  levelId: number,
  stars: number,
  seconds: number,
): SaveData {
  const data = loadSave();
  const prev = data.records[levelId];
  data.records[levelId] = {
    stars: Math.max(prev?.stars ?? 0, stars),
    bestSeconds:
      prev && prev.bestSeconds > 0
        ? Math.min(prev.bestSeconds, seconds)
        : seconds,
  };
  saveProgress(data);
  return data;
}
