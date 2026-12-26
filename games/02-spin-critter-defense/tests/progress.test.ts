import { describe, expect, test } from 'bun:test';
import { SoundSynth } from '../src/audio/synth.ts';
import { PROGRESS_STORAGE_KEY } from '../src/config/constants.ts';
import {
  getBestStars,
  getBrowserStorage,
  loadProgress,
  persistVictoryEvents,
  saveLevelStars,
  type StorageLike,
} from '../src/ui/progress.ts';

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

describe('progress storage', () => {
  test('uses isolated storage key spin-critter-defense:v1 and defaults to 0 stars', () => {
    const storage = new MemoryStorage();
    expect(PROGRESS_STORAGE_KEY).toBe('spin-critter-defense:v1');
    const data = loadProgress(storage);
    expect(data.stars).toEqual({ 1: 0, 2: 0, 3: 0 });
  });

  test('keeps highest stars per level and never overwrites high stars with lower replay stars', () => {
    const storage = new MemoryStorage();
    saveLevelStars(storage, 1, 2);
    expect(getBestStars(storage, 1)).toBe(2);

    saveLevelStars(storage, 1, 3);
    expect(getBestStars(storage, 1)).toBe(3);

    // Replaying with 1 or 2 stars must NOT overwrite 3 stars
    saveLevelStars(storage, 1, 1);
    saveLevelStars(storage, 1, 2);
    expect(getBestStars(storage, 1)).toBe(3);

    // Other levels remain independent
    saveLevelStars(storage, 2, 2);
    saveLevelStars(storage, 3, 1);
    expect(loadProgress(storage).stars).toEqual({ 1: 3, 2: 2, 3: 1 });

    // Confirm raw payload lives under the required isolated key
    const raw = storage.getItem('spin-critter-defense:v1');
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw!).stars).toEqual({ '1': 3, '2': 2, '3': 1 });
  });

  test('recovers cleanly from corrupt JSON and clamps out-of-range star counts', () => {
    const storage = new MemoryStorage();
    storage.setItem(PROGRESS_STORAGE_KEY, '{invalid-json');
    expect(loadProgress(storage).stars).toEqual({ 1: 0, 2: 0, 3: 0 });

    saveLevelStars(storage, 2, 99);
    expect(getBestStars(storage, 2)).toBe(3);
  });

  test('handles getItem SecurityError and setItem QuotaExceededError without throwing by falling back to memory', () => {
    const quotaStorage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };

    expect(loadProgress(quotaStorage).stars).toEqual({ 1: 0, 2: 0, 3: 0 });
    expect(() => saveLevelStars(quotaStorage, 1, 3)).not.toThrow();
    expect(getBestStars(quotaStorage, 1)).toBe(3);

    // Lower replay must still not overwrite the in-memory high score
    saveLevelStars(quotaStorage, 1, 1);
    expect(getBestStars(quotaStorage, 1)).toBe(3);

    const fullyBlockedStorage: StorageLike = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('SecurityError');
      },
    };

    expect(loadProgress(fullyBlockedStorage).stars).toEqual({ 1: 0, 2: 0, 3: 0 });
    expect(() => saveLevelStars(fullyBlockedStorage, 2, 2)).not.toThrow();
    expect(getBestStars(fullyBlockedStorage, 2)).toBe(2);
  });

  test('flushes cached high stars to underlying storage once QuotaExceededError recovers (survives reload)', () => {
    const backing = new Map<string, string>();
    let failWrites = true;
    const flakyStorage: StorageLike = {
      getItem: (k) => backing.get(k) ?? null,
      setItem: (k, v) => {
        if (failWrites) throw new Error('QuotaExceededError');
        backing.set(k, v);
      },
    };

    // First 3-star clear fails write -> kept in memory fallback, backing still empty
    saveLevelStars(flakyStorage, 1, 3);
    expect(backing.get(PROGRESS_STORAGE_KEY)).toBeUndefined();
    expect(getBestStars(flakyStorage, 1)).toBe(3);

    // Storage recovers; saving 3 stars again MUST flush to backing storage
    failWrites = false;
    saveLevelStars(flakyStorage, 1, 3);
    expect(backing.get(PROGRESS_STORAGE_KEY)).toBeDefined();

    // Simulate full page reload with a fresh StorageLike reading the same backing store
    const reloadedStorage: StorageLike = {
      getItem: (k) => backing.get(k) ?? null,
      setItem: (k, v) => {
        backing.set(k, v);
      },
    };
    expect(getBestStars(reloadedStorage, 1)).toBe(3);
  });

  test('does not overwrite persisted high stars when getItem temporarily throws SecurityError during a low-star save', () => {
    const backing = new Map<string, string>([
      [PROGRESS_STORAGE_KEY, JSON.stringify({ stars: { 1: 3, 2: 2, 3: 1 } })],
    ]);
    let failReads = true;
    let writeCallsDuringOutage = 0;

    const flakyReadStorage: StorageLike = {
      getItem: (k) => {
        if (failReads) throw new Error('SecurityError');
        return backing.get(k) ?? null;
      },
      setItem: (k, v) => {
        if (failReads) writeCallsDuringOutage += 1;
        backing.set(k, v);
      },
    };

    // Low-star replay while getItem throws MUST NOT call setItem or clobber persisted {1:3, 2:2, 3:1}
    expect(() => saveLevelStars(flakyReadStorage, 1, 1)).not.toThrow();
    expect(writeCallsDuringOutage).toBe(0);
    expect(JSON.parse(backing.get(PROGRESS_STORAGE_KEY)!).stars).toEqual({ 1: 3, 2: 2, 3: 1 });

    // Once getItem recovers, original {1:3, 2:2, 3:1} is completely intact
    failReads = false;
    expect(loadProgress(flakyReadStorage).stars).toEqual({ 1: 3, 2: 2, 3: 1 });
  });

  test('getBrowserStorage safely falls back when globalThis.localStorage getter throws SecurityError', () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('SecurityError: localStorage disabled');
      },
    });
    try {
      const storage = getBrowserStorage();
      expect(() => saveLevelStars(storage, 3, 2)).not.toThrow();
      expect(getBestStars(storage, 3)).toBe(2);
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(globalThis, 'localStorage', originalDescriptor);
      } else {
        delete (globalThis as Record<string, unknown>).localStorage;
      }
    }
  });

  test('preserves and flushes fallback high stars when globalThis.localStorage getter recovers from SecurityError', () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const backing = new Map<string, string>();
    const recoveredStorage: StorageLike = {
      getItem: (k) => backing.get(k) ?? null,
      setItem: (k, v) => {
        backing.set(k, v);
      },
    };
    let blockGetter = true;

    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        if (blockGetter) {
          throw new Error('SecurityError: localStorage disabled');
        }
        return recoveredStorage;
      },
    });

    try {
      // 1. Getter throws SecurityError -> save 3 stars on Level 1 into fallback
      saveLevelStars(getBrowserStorage(), 1, 3);
      expect(getBestStars(getBrowserStorage(), 1)).toBe(3);
      expect(backing.get(PROGRESS_STORAGE_KEY)).toBeUndefined();

      // 2. Getter recovers -> reading through real localStorage MUST still return 3 stars
      blockGetter = false;
      expect(getBestStars(getBrowserStorage(), 1)).toBe(3);

      // 3. Lower replay (1 star) MUST keep and persist 3 stars in underlying localStorage
      saveLevelStars(getBrowserStorage(), 1, 1);
      const raw = backing.get(PROGRESS_STORAGE_KEY);
      expect(raw).toBeDefined();
      expect(JSON.parse(raw!).stars['1']).toBe(3);
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(globalThis, 'localStorage', originalDescriptor);
      } else {
        delete (globalThis as Record<string, unknown>).localStorage;
      }
    }
  });

  test('persistVictoryEvents synchronously records gameWon stars before returning to menu and is idempotent', () => {
    let writeCount = 0;
    const backing = new Map<string, string>();
    const storage: StorageLike = {
      getItem: (k) => backing.get(k) ?? null,
      setItem: (k, v) => {
        writeCount += 1;
        backing.set(k, v);
      },
    };

    // Non-win events do not persist
    let persisted = persistVictoryEvents(
      storage,
      1,
      [{ type: 'skillCast', skill: 'meteor', x: 300, y: 300, radius: 120, hits: 1 }],
      false,
    );
    expect(persisted).toBe(false);
    expect(writeCount).toBe(0);

    // Synchronous gameWon event persists immediately (before any rAF / before returning to menu)
    persisted = persistVictoryEvents(
      storage,
      1,
      [{ type: 'gameWon', stars: 3, baseHp: 20, maxBaseHp: 20 }],
      persisted,
    );
    expect(persisted).toBe(true);
    expect(writeCount).toBe(1);
    // Simulating immediate return to menu: loadProgress already reflects 3 stars
    expect(loadProgress(storage).stars[1]).toBe(3);

    // Subsequent duplicate call with alreadyPersisted=true does not write again or overwrite
    persisted = persistVictoryEvents(
      storage,
      1,
      [{ type: 'gameWon', stars: 1, baseHp: 5, maxBaseHp: 20 }],
      persisted,
    );
    expect(persisted).toBe(true);
    expect(writeCount).toBe(1);
    expect(getBestStars(storage, 1)).toBe(3);
  });
});

describe('SoundSynth browser boundary safety', () => {
  test('degrades silently when AudioContext constructor throws or resume rejects', async () => {
    const originalAudioContext = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
    const originalWebkit = Object.getOwnPropertyDescriptor(globalThis, 'webkitAudioContext');

    try {
      // Case 1: AudioContext constructor throws
      Object.defineProperty(globalThis, 'AudioContext', {
        configurable: true,
        value: class ThrowingAudioContext {
          constructor() {
            throw new Error('NotAllowedError: AudioContext blocked');
          }
        },
      });
      delete (globalThis as Record<string, unknown>).webkitAudioContext;

      const synth1 = new SoundSynth();
      expect(() => synth1.unlock()).not.toThrow();
      expect(() =>
        synth1.consumeEvents([{ type: 'gameWon', stars: 3, baseHp: 20, maxBaseHp: 20 }]),
      ).not.toThrow();

      // Case 2: AudioContext.resume() rejects
      Object.defineProperty(globalThis, 'AudioContext', {
        configurable: true,
        value: class RejectingAudioContext {
          state = 'suspended';
          resume() {
            return Promise.reject(new Error('Audio resume rejected'));
          }
        },
      });

      const synth2 = new SoundSynth();
      expect(() => synth2.unlock()).not.toThrow();
      await Promise.resolve();
      expect(() =>
        synth2.consumeEvents([
          { type: 'bladeHit', targetKind: 'enemy', targetId: 1, x: 0, y: 0, damage: 10, petTier: 1, isCrit: false },
        ]),
      ).not.toThrow();
    } finally {
      if (originalAudioContext) {
        Object.defineProperty(globalThis, 'AudioContext', originalAudioContext);
      } else {
        delete (globalThis as Record<string, unknown>).AudioContext;
      }
      if (originalWebkit) {
        Object.defineProperty(globalThis, 'webkitAudioContext', originalWebkit);
      } else {
        delete (globalThis as Record<string, unknown>).webkitAudioContext;
      }
    }
  });
});
