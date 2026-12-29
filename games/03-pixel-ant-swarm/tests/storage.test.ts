import { expect, test } from 'bun:test';
import { loadSave, recordLevelClear, updateMuted } from '../src/storage.ts';

const progressKey = 'pixel_ant_swarm_save_v1';
const muteKey = progressKey + ':muted';

function withStorage<T>(raw: string | null, run: () => T): T {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const values = new Map<string, string>();
  if (raw !== null) values.set(progressKey, raw);
  const localStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
  Object.assign(globalThis, { window: { localStorage } });
  try {
    return run();
  } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else Reflect.deleteProperty(globalThis, 'window');
  }
}

function readSave(raw: string) {
  return withStorage(raw, loadSave);
}

test('mute writes only its own key, even before the first clear', () => {
  withStorage(null, () => {
    updateMuted(true);
    expect(window.localStorage.getItem(progressKey)).toBeNull();
    expect(window.localStorage.getItem(muteKey)).toBe('true');
    expect(loadSave().muted).toBe(true);
    recordLevelClear(1, 3, 18);
    const raw = window.localStorage.getItem(progressKey)!;
    expect(JSON.parse(raw)).toEqual({ records: { 1: { stars: 3, bestSeconds: 18 } } });
    expect(window.localStorage.getItem(muteKey)).toBe('true');
    updateMuted(false);
    expect(window.localStorage.getItem(progressKey)).toBe(raw);
    expect(loadSave().muted).toBe(false);
  });
});

test('legacy mute survives a clear until explicitly overridden by the independent key', () => {
  withStorage('{"records":{},"muted":true}', () => {
    expect(loadSave().muted).toBe(true);
    recordLevelClear(2, 2, 40);
    expect(loadSave().muted).toBe(true);
    const raw = window.localStorage.getItem(progressKey);
    updateMuted(false);
    expect(window.localStorage.getItem(progressKey)).toBe(raw);
    expect(window.localStorage.getItem(muteKey)).toBe('false');
    expect(loadSave().muted).toBe(false);
  });
});

test('a damaged progress payload cannot reset the separate mute preference', () => {
  withStorage('{', () => {
    updateMuted(true);
    expect(window.localStorage.getItem(progressKey)).toBe('{');
    expect(loadSave()).toEqual({ records: {}, muted: true });
  });
});

test('mute changes keep new clears and improved scores written by another window', () => {
  withStorage(null, () => {
    const initial = loadSave();
    recordLevelClear(1, 2, 32);
    const muted = updateMuted(!initial.muted);
    expect(muted).toEqual({ muted: true, records: { 1: { stars: 2, bestSeconds: 32 } } });
    expect(loadSave()).toEqual(muted);

    recordLevelClear(1, 3, 28);
    recordLevelClear(4, 2, 56);
    const unmuted = updateMuted(!muted.muted);
    expect(unmuted).toEqual({
      muted: false,
      records: { 1: { stars: 3, bestSeconds: 28 }, 4: { stars: 2, bestSeconds: 56 } },
    });
    expect(loadSave()).toEqual(unmuted);
  });
});

test('invalid stars do not break the drawer or erase other level records', () => {
  const good = { stars: 3, bestSeconds: 12.25 };
  const records = {
    1: { stars: 4, bestSeconds: 23 },
    2: { stars: 1.5, bestSeconds: 23 },
    3: { stars: -1, bestSeconds: 23 },
    4: { stars: 0, bestSeconds: 23 },
    5: good,
    6: { stars: '2', bestSeconds: 23 },
    7: null,
    8: {},
  };
  expect(readSave(JSON.stringify({ records, muted: true }))).toEqual({
    records: { 5: good },
    muted: true,
  });
});

test('only finite positive numeric times survive storage serialization', () => {
  const good = { stars: 1, bestSeconds: 0.5 };
  for (const bestSeconds of [0, -1, NaN, 'NaN', '12', null]) {
    const records = { 1: { stars: 1, bestSeconds }, 2: good };
    expect(readSave(JSON.stringify({ records })).records).toEqual({ 2: good });
  }
  // JSON.stringify turns NaN into null. An overflowing JSON number parses as Infinity.
  expect(readSave('{"records":{"1":{"stars":2,"bestSeconds":1e999}}}').records).toEqual({});
  expect(readSave('{"records":{"1":{"stars":2,"bestSeconds":NaN}}}').records).toEqual({});
});

test('level keys must be positive integer IDs and records must be a map', () => {
  const good = { stars: 2, bestSeconds: 23 };
  const records = { 0: good, '-2': good, '1.5': good, '2x': good, '01': good, 2: good };
  expect(readSave(JSON.stringify({ records })).records).toEqual({ 2: good });
  expect(readSave(JSON.stringify({ records: [null, good] })).records).toEqual({});
});
