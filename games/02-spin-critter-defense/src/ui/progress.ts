import { PROGRESS_STORAGE_KEY } from '../config/constants.ts';
import type { GameEvent, LevelId } from '../sim/types.ts';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface ProgressData {
  stars: Record<LevelId, number>;
}

const EMPTY_PROGRESS: ProgressData = {
  stars: { 1: 0, 2: 0, 3: 0 },
};

// Per-storage in-memory fallback when browser localStorage is blocked or quota-exceeded
const memoryFallback = new WeakMap<StorageLike, ProgressData>();

const defaultMemoryStore = new Map<string, string>();
const defaultMemoryStorage: StorageLike = {
  getItem(key: string): string | null {
    return defaultMemoryStore.get(key) ?? null;
  },
  setItem(key: string, value: string): void {
    defaultMemoryStore.set(key, value);
  },
};

function isLiveBrowserStorage(storage: StorageLike): boolean {
  try {
    return (
      typeof globalThis !== 'undefined' &&
      'localStorage' in globalThis &&
      globalThis.localStorage === storage
    );
  } catch {
    return false;
  }
}

/**
 * Safely acquires browser localStorage at the storage boundary.
 * Falls back to an in-memory store if Privacy Mode / SecurityError blocks access.
 */
export function getBrowserStorage(): StorageLike {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    return defaultMemoryStorage;
  }
  return defaultMemoryStorage;
}

function sanitizeStars(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(3, Math.floor(value)));
}

function cloneProgress(data: ProgressData): ProgressData {
  return { stars: { 1: data.stars[1], 2: data.stars[2], 3: data.stars[3] } };
}

function mergeHighest(a: ProgressData, b: ProgressData): ProgressData {
  return {
    stars: {
      1: Math.max(a.stars[1], b.stars[1]),
      2: Math.max(a.stars[2], b.stars[2]),
      3: Math.max(a.stars[3], b.stars[3]),
    },
  };
}

function starsEqual(a: ProgressData, b: ProgressData): boolean {
  return a.stars[1] === b.stars[1] && a.stars[2] === b.stars[2] && a.stars[3] === b.stars[3];
}

function readPersisted(storage: StorageLike): { ok: true; data: ProgressData } | { ok: false } {
  let raw: string | null;
  try {
    raw = storage.getItem(PROGRESS_STORAGE_KEY);
  } catch {
    return { ok: false };
  }

  if (!raw) {
    return { ok: true, data: cloneProgress(EMPTY_PROGRESS) };
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { ok: true, data: cloneProgress(EMPTY_PROGRESS) };
    }
    const record = (parsed as { stars?: Record<string, unknown> }).stars;
    return {
      ok: true,
      data: {
        stars: {
          1: sanitizeStars(record?.['1']),
          2: sanitizeStars(record?.['2']),
          3: sanitizeStars(record?.['3']),
        },
      },
    };
  } catch {
    return { ok: true, data: cloneProgress(EMPTY_PROGRESS) };
  }
}

function getFallbackOverlay(storage: StorageLike): ProgressData | null {
  let overlay = memoryFallback.get(storage) ?? null;
  if (isLiveBrowserStorage(storage) && defaultMemoryStore.has(PROGRESS_STORAGE_KEY)) {
    const fallbackPersisted = readPersisted(defaultMemoryStorage);
    if (fallbackPersisted.ok) {
      overlay = overlay ? mergeHighest(overlay, fallbackPersisted.data) : fallbackPersisted.data;
    }
  }
  return overlay;
}

export function loadProgress(storage: StorageLike): ProgressData {
  const overlay = getFallbackOverlay(storage);
  const persisted = readPersisted(storage);
  if (!persisted.ok) {
    return overlay ? cloneProgress(overlay) : cloneProgress(EMPTY_PROGRESS);
  }
  if (!overlay) {
    return persisted.data;
  }
  const merged = mergeHighest(persisted.data, overlay);
  // Opportunistically flush recovered browser fallback stars into real localStorage when behind
  if (isLiveBrowserStorage(storage) && !starsEqual(merged, persisted.data)) {
    try {
      storage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(merged));
      memoryFallback.delete(storage);
      defaultMemoryStore.delete(PROGRESS_STORAGE_KEY);
    } catch {
      memoryFallback.set(storage, cloneProgress(merged));
    }
  }
  return merged;
}

export function saveLevelStars(storage: StorageLike, levelId: LevelId, earnedStars: number): ProgressData {
  const clamped = sanitizeStars(earnedStars);
  const overlay = getFallbackOverlay(storage);
  const persisted = readPersisted(storage);

  // Never overwrite potentially existing persisted data when getItem fails
  if (!persisted.ok) {
    const fallback = overlay ? cloneProgress(overlay) : cloneProgress(EMPTY_PROGRESS);
    if (clamped > fallback.stars[levelId]) {
      fallback.stars[levelId] = clamped;
    }
    memoryFallback.set(storage, cloneProgress(fallback));
    return fallback;
  }

  const merged = overlay ? mergeHighest(persisted.data, overlay) : cloneProgress(persisted.data);
  if (clamped > merged.stars[levelId]) {
    merged.stars[levelId] = clamped;
  }

  // Persist whenever merged differs from actual persisted storage (including flushing previously failed writes)
  if (!starsEqual(merged, persisted.data)) {
    try {
      storage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(merged));
      memoryFallback.delete(storage);
      if (isLiveBrowserStorage(storage)) {
        defaultMemoryStore.delete(PROGRESS_STORAGE_KEY);
      }
    } catch {
      memoryFallback.set(storage, cloneProgress(merged));
    }
  }

  return merged;
}

export function getBestStars(storage: StorageLike, levelId: LevelId): number {
  return loadProgress(storage).stars[levelId];
}

/**
 * Synchronously persists victory stars upon consuming a `gameWon` event,
 * returning true once persisted so each match records its victory at most once.
 */
export function persistVictoryEvents(
  storage: StorageLike,
  levelId: LevelId,
  events: readonly GameEvent[],
  alreadyPersisted: boolean,
): boolean {
  if (alreadyPersisted) return true;
  const winEvent = events.find((e) => e.type === 'gameWon');
  if (!winEvent || winEvent.type !== 'gameWon') return false;
  saveLevelStars(storage, levelId, winEvent.stars);
  return true;
}
