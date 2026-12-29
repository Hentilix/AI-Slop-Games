import { describe, expect, test } from 'bun:test';
import { buildLevelQueues, LEVELS } from '../src/levels.ts';
import { getHoveredQueueColumn, hitTest } from '../src/renderer.ts';
import {
  getCellCenter,
  calculateStars,
  compactSlotsLeft,
  getSlotRect,
  buildAntPath,
  getPatrolTrackBounds,
  computeExposedPixels,
  createLevelState,
  deployFromColumn,
  stepSim,
  toggleSpeed,
  useExpandSlot,
  useRainbowAnts,
  useShuffleQueue,
} from '../src/sim.ts';
import { LAYOUT, type AntJar, type ColorId, type SimState } from '../src/types.ts';

function runTicks(state: SimState, seconds: number, dt = 1 / 60): void {
  const steps = Math.ceil(seconds / dt);
  for (let i = 0; i < steps; i++) {
    stepSim(state, dt);
  }
}

describe('Level integrity & conservation invariants', () => {
  for (const level of LEVELS) {
    test(`Level ${level.id} (${level.name}) conserves ants === pixels and has valid links`, () => {
      const width = level.art[0].length;
      for (const row of level.art) {
        expect(row.length).toBe(width);
      }

      const { columns, totalPixels, colorCounts } = buildLevelQueues(level);
      expect(totalPixels).toBeGreaterThan(100);

      const jarTotals: Record<string, number> = {};
      const linkCounts = new Map<string, number>();

      for (const col of columns) {
        for (const jar of col) {
          expect(jar.count).toBeGreaterThan(0);
          jarTotals[jar.color] = (jarTotals[jar.color] ?? 0) + jar.count;
          if (jar.linkId) {
            linkCounts.set(jar.linkId, (linkCounts.get(jar.linkId) ?? 0) + 1);
          }
        }
      }

      const pixels = level.art
        .join('')
        .split('')
        .map((ch) => level.legend[ch])
        .filter(Boolean);
      expect(totalPixels).toBe(pixels.length);
      for (const [color, pxCount] of Object.entries(colorCounts)) {
        expect(pxCount).toBe(pixels.filter((c) => c === color).length);
        expect(jarTotals[color] ?? 0).toBe(pxCount);
      }

      expect(columns).toEqual(buildLevelQueues(level).columns);
      expect(linkCounts.size).toBe(level.linkPairs);
      for (const linkId of linkCounts.keys()) {
        const coords = columns.flatMap((col, x) =>
          col.flatMap((jar, y) => (jar.linkId === linkId ? [{ x, y, color: jar.color }] : [])),
        );
        expect(coords).toHaveLength(2);
        expect(coords[1].x).toBe(coords[0].x + 1);
        expect(coords[1].y).toBe(coords[0].y);
        expect(coords[1].color).not.toBe(coords[0].color);
      }
      for (const [, count] of linkCounts.entries()) {
        expect(count).toBe(2);
      }

      // Opening front row must include at least one currently exposed outer color
      const state = createLevelState(level.id);
      const exposed = computeExposedPixels(state);
      const topColors = state.columns.map((c) => c[0]?.color).filter(Boolean);
      expect(topColors.some((c) => exposed.has(c as ColorId))).toBe(true);
    });
  }
});

describe('Simulation mechanics & powerups', () => {
  test('only exterior-reachable pixels are exposed initially and inner pixels unlock after peeling', () => {
    const state = createLevelState(1);
    let exposedCount = 0;
    let hiddenCount = 0;
    for (const row of state.grid) {
      for (const cell of row) {
        if (cell.state === 'present') {
          if (cell.exposed) exposedCount++;
          else hiddenCount++;
        }
      }
    }
    expect(exposedCount).toBeGreaterThan(0);
    expect(hiddenCount).toBeGreaterThan(0);
  });

  test('staging slots cap at 5, expand powerup adds 6th slot, and rainbow powerup clears stalled jar', () => {
    const state = createLevelState(1);
    // Deploy up to 5 jars from columns
    let deployed = 0;
    for (let i = 0; i < 12 && deployed < 5; i++) {
      const col = i % 4;
      if (state.columns[col].length > 0 && deployFromColumn(state, col)) {
        deployed++;
      }
    }
    expect(deployed).toBe(5);
    // 6th deploy without expand should fail
    const blockedCol = state.columns.findIndex((c) => c.length > 0);
    expect(deployFromColumn(state, blockedCol)).toBe(false);

    // Expand slot to 6
    expect(useExpandSlot(state)).toBe(true);
    expect(state.maxSlots).toBe(6);
    expect(useExpandSlot(state)).toBe(false); // only 1 charge

    // Rainbow ants should immediately launch ants from an occupied slot
    const antsBefore = state.ants.length;
    expect(useRainbowAnts(state)).toBe(true);
    expect(state.ants.length).toBeGreaterThan(antsBefore);
  });

  test('shuffle powerup brings exposed colors to the top row', () => {
    const state = createLevelState(2);
    expect(useShuffleQueue(state)).toBe(true);
    const exposed = computeExposedPixels(state);
    const topMatches = state.columns.filter((c) => c[0] && exposed.has(c[0].color)).length;
    expect(topMatches).toBeGreaterThan(0);
  });

  test('speed toggle switches between 1x and 2x', () => {
    const state = createLevelState(1);
    expect(state.speedMultiplier).toBe(1);
    expect(toggleSpeed(state)).toBe(2);
    expect(toggleSpeed(state)).toBe(1);
  });
});

describe.each([1, 2] as const)('Zero-powerup bot at %ix', (speed) => {
  for (const level of LEVELS) {
    test(`Bot completes Level ${level.id} (${level.name}) to victory`, () => {
      const state = createLevelState(level.id);
      if (speed === 2) toggleSpeed(state);

      for (let step = 0; step < 3600 && state.status === 'playing'; step++) {
        const exposed = new Set(
          state.grid
            .flat()
            .filter((cell) => cell.state === 'present' && cell.exposed)
            .map((cell) => cell.color),
        );
        const freeSlots = state.slots.filter((s) => s.jar === null).length;

        if (freeSlots > 0) {
          // Prefer a top jar matching an exposed color (and ready if linked)
          let picked = -1;
          for (let c = 0; c < state.columns.length; c++) {
            const jar = state.columns[c][0];
            if (!jar) continue;
            if (exposed.has(jar.color)) {
              if (deployFromColumn(state, c)) {
                picked = c;
                break;
              }
            }
          }

          // If none matched exposed colors and we have >=2 free slots, deploy any ready column to uncover next row
          if (picked === -1 && freeSlots >= 2) {
            for (let c = 0; c < state.columns.length; c++) {
              if (state.columns[c].length > 0 && deployFromColumn(state, c)) {
                break;
              }
            }
          }
        }

        for (let frame = 0; frame < 9; frame++) {
          stepSim(state, 1 / 60);
          checkBalance(state);
          state.events.length = 0;
        }
      }

      expect(state.slots.every((slot) => slot.jar === null)).toBe(true);
      expect(state.columns.flat()).toHaveLength(0);
      expect(state.usedPowerups).toBe(0);
      expect(state.status).toBe('victory');
      expect(state.deliveredPixels).toBe(state.totalPixels);
      expect(state.ants.length).toBe(0);
    });
  }
});

function jar(id: string, color: ColorId, count: number, linkId: string | null = null): AntJar {
  return { id, color, count, maxCount: count, linkId };
}

function board(art: string[]): SimState {
  const state = createLevelState(1);
  state.rows = art.length;
  state.cols = art[0].length;
  state.grid = art.map((line, row) =>
    [...line].map((ch, col) => ({
      row,
      col,
      color: LEVELS[0].legend[ch] ?? null,
      state: ch === '.' ? 'empty' : 'present',
      exposed: false,
      popFlash: 0,
    })),
  );
  state.totalPixels = state.grid.flat().filter((cell) => cell.color).length;
  state.columns = [[], [], [], []];
  computeExposedPixels(state);
  return state;
}

function checkBalance(state: SimState): void {
  const balance = new Map<ColorId, number>();
  let remaining = 0;
  let claimed = 0;
  for (const row of state.grid) {
    for (const cell of row) {
      if (cell.state !== 'present' && cell.state !== 'claimed') continue;
      remaining++;
      if (cell.state === 'claimed') claimed++;
      balance.set(cell.color!, (balance.get(cell.color!) ?? 0) + 1);
    }
  }
  const debit = (c: ColorId, n: number) => balance.set(c, (balance.get(c) ?? 0) - n);
  for (const col of state.columns) for (const j of col) debit(j.color, j.count);
  for (const [i, slot] of state.slots.entries()) {
    if (!slot.jar) continue;
    const j = slot.jar;
    debit(j.color, j.count);
    if (j.linkId) {
      const partner = state.slots.findIndex((s, k) => k !== i && s.jar?.linkId === j.linkId);
      expect(Math.abs(partner - i)).toBe(1);
      expect(partner).toBeGreaterThanOrEqual(0);
      expect(state.slots[partner].jar!.count + j.count).toBeGreaterThan(0);
    }
  }
  let carrying = 0;
  for (const ant of state.ants) {
    if (ant.phase === 'carrying') carrying++;
    else debit(ant.color, 1);
  }
  expect([...balance.values()].every((n) => n === 0)).toBe(true);
  expect(claimed).toBe(state.ants.length - carrying);
  expect(remaining + carrying + state.deliveredPixels).toBe(state.totalPixels);
  expect(state.bittenPixels).toBe(carrying + state.deliveredPixels);
  if (state.ants.length) expect(state.status).toBe('playing');
}

test('left-only target requires all four CCW sides, then one straight return', () => {
  const s = board(['KKK', 'SKK', 'KKK']);
  s.columns[0].push(jar('a', 'pink', 1), jar('b', 'black', 8));
  deployFromColumn(s, 0);
  stepSim(s, 1 / 60);
  const a = s.ants[0];
  const { originX, originY, x, y, cellSize } = getCellCenter(s, 1, 0);
  const left = originX - 11,
    top = originY - 11;
  const right = originX + cellSize * 3 + 11,
    bottom = originY + cellSize * 3 + 11;
  expect(a.waypoints).toEqual([
    { x: getSlotRect(0, 5).cx, y: a.y, phase: 'entering' },
    { x: left + 8, y: bottom, phase: 'entering' },
    { x: right, y: bottom, phase: 'patrolling' },
    { x: right, y: top, phase: 'patrolling' },
    { x: left, y: top, phase: 'patrolling' },
    { x: left, y, phase: 'patrolling' },
    { x, y, phase: 'turning_in' },
  ]);
  for (let i = 0; i < 400 && !s.bittenPixels; i++) stepSim(s, 1 / 60);
  expect(s.bittenPixels).toBe(1);
  expect(a.phase).toBe('carrying');
  expect(a.waypoints).toEqual([{ x: LAYOUT.holeX, y: LAYOUT.holeY, phase: 'carrying' }]);
  runTicks(s, 2);
  expect(s.deliveredPixels).toBe(1);
  checkBalance(s);
});

test('orthogonal cavity route goes through the opening without crossing solid cells', () => {
  const s = board(['KKKKK', 'K.SKK', 'K.KKK', 'K...K', 'KKK.K']);
  s.columns[0].push(jar('a', 'pink', 1));
  deployFromColumn(s, 0);
  stepSim(s, 1 / 60);
  const a = s.ants[0];
  const points = a.waypoints.filter((p) => p.phase === 'turning_in');
  const { originY, cellSize } = getCellCenter(s, 0, 0);
  const mouth = a.waypoints[a.waypoints.indexOf(points[0]) - 1];
  expect(mouth).toEqual({
    phase: 'patrolling',
    x: getCellCenter(s, 4, 3).x,
    y: originY + 5 * cellSize + 11,
  });
  expect(points.map(({ x, y }) => [x, y])).toEqual(
    [
      [3, 3],
      [3, 1],
      [1, 1],
      [1, 2],
    ].map(([r, c]) => {
      const { x, y } = getCellCenter(s, r, c);
      return [x, y];
    }),
  );
  runTicks(s, 5);
  expect(s.deliveredPixels).toBe(1);
});

for (const level of [4, 5]) {
  test(`L${level} purple jar is stalled immediately on deployment before the first tick`, () => {
    const s = createLevelState(level);
    expect(s.grid.flat().some((cell) => cell.color === 'purple' && cell.exposed)).toBe(false);
    expect(deployFromColumn(s, 3)).toBe(true);
    expect(s.slots[0].jar?.color).toBe('purple');
    expect(s.slots[0].stalled).toBe(true);
    expect(s.ants).toHaveLength(0);
    checkBalance(s);
  });
}

test('an inner jar waits until the same tick as the first breach', () => {
  const s = board(['KKK', 'KSK', 'KKK']);
  s.columns[0].push(jar('a', 'pink', 1), jar('b', 'black', 8));
  deployFromColumn(s, 0);
  runTicks(s, 1);
  expect(s.slots[0].jar?.count).toBe(1);
  expect(s.slots[0].stalled).toBe(true);
  deployFromColumn(s, 0);
  for (let i = 0; i < 400 && !s.grid[1][1].exposed && s.grid[1][1].state === 'present'; i++)
    stepSim(s, 1 / 60);
  expect(s.grid[1][1].state).toBe('claimed');
  expect(s.slots[0].jar).toBeNull();
  checkBalance(s);
});

test('L5 amber resumes on frame 34 when the next pixel opens during cooldown', () => {
  const s = createLevelState(5);
  const target = s.grid[17][5];
  for (let frame = 0; frame <= 33; frame++) {
    if (frame % 9 === 0) expect(deployFromColumn(s, [0, 1, 2, 0][frame / 9])).toBe(true);
    stepSim(s, 1 / 60);
    if (frame >= 31) {
      const amber = s.slots.find((slot) => slot.jar?.color === 'amber')!;
      expect(amber.jar?.count).toBe(14);
      expect(amber.stalled).toBe(true);
      expect(amber.deployCooldown).toBe(0);
      expect(target.state).toBe('present');
      expect(target.exposed).toBe(false);
    }
  }

  s.events.length = 0;
  stepSim(s, 1 / 60);
  expect(target.state).toBe('claimed');
  expect(s.slots.find((slot) => slot.jar?.color === 'amber')?.jar?.count).toBe(13);
  expect(s.events).toContainEqual({ type: 'ant_launch', color: 'amber' });
  expect(s.ants.some((a) => a.color === 'amber' && a.targetRow === 17 && a.targetCol === 5)).toBe(
    true,
  );
  checkBalance(s);
});

function pairBoard() {
  const s = board(['SKKK']);
  s.columns[1].push(jar('L', 'pink', 1, 'pair'));
  s.columns[2].push(jar('R', 'black', 3, 'pair'));
  return s;
}

test('a linked front requires its partner and two slots', () => {
  const s = pairBoard();
  s.columns[2].unshift(jar('X', 'black', 1));
  expect(deployFromColumn(s, 1)).toBe(false);
  expect(s.events.at(-1)?.type).toBe('linked_blocked');
  s.columns[2].shift();
  for (let i = 0; i < 4; i++) s.slots[i].jar = jar(String(i), 'pink', 1);
  expect(deployFromColumn(s, 2)).toBe(false);
  expect(s.columns[1]).toHaveLength(1);
  expect(s.columns[2]).toHaveLength(1);
});

for (const occupied of [
  [0, 2, 4],
  [1, 2, 4],
]) {
  test(`stable compaction of slots ${occupied} keeps left/right order on right click`, () => {
    const s = pairBoard();
    occupied.forEach((index, i) => {
      s.slots[index].jar = jar('ABC'[i], 'pink', 1, occupied[0] === 1 && i < 2 ? 'old' : null);
    });
    expect(deployFromColumn(s, 2)).toBe(true);
    expect(s.slots.map((slot) => slot.jar?.id)).toEqual(['A', 'B', 'C', 'L', 'R']);
    expect(s.slotVisualX.slice(0, 3)).toEqual(occupied.map((i) => getSlotRect(i, 5).x));
    expect(s.colShiftOffset[1]).toBeGreaterThan(0);
    expect(s.colShiftOffset[2]).toBeGreaterThan(0);
  });
}

test('linked jars stay together at zero until both clear, other slots stay put', () => {
  const s = pairBoard();
  s.slots[4].jar = jar('X', 'purple', 1);
  deployFromColumn(s, 2);
  stepSim(s, 1 / 60);
  expect(s.slots[0].jar?.count).toBe(0);
  expect(s.slots[0].stalled).toBe(false);
  expect(s.slots[1].jar?.count).toBe(2);
  expect(s.slots.filter((v) => v.jar)).toHaveLength(3);
  expect(s.slotClearFxs).toHaveLength(0);
  runTicks(s, 0.35);
  expect(s.slots.map((v) => v.jar?.id)).toEqual([undefined, undefined, undefined, undefined, 'X']);
  expect(s.slotClearFxs).toHaveLength(2);
  expect(s.events.filter((e) => e.type === 'slot_cleared')).toHaveLength(2);
});

function blockedBoard() {
  const s = board(['KKKKK', 'KSSSK', 'KPPPK', 'KKKKK']);
  s.columns[0].push(jar('shell', 'black', 14));
  for (let i = 0; i < 5; i++) {
    s.slots[i].jar = jar(String(i), i % 2 ? 'purple' : 'pink', i === 1 ? 2 : 1, i < 2 ? 'a' : null);
  }
  return s;
}

test('deadlock requires no ants and no dispatch. Shuffle cannot save full slots', () => {
  const s = blockedBoard();
  runTicks(s, 1);
  expect(s.status).toBe('stalled');
  checkBalance(s);
  s.powerups.expandSlot = s.powerups.rainbow = 0;
  runTicks(s, 1);
  expect(s.status).toBe('defeat');
  const live = blockedBoard();
  live.columns[0][0].count--;
  live.columns[0].unshift(jar('out', 'black', 1));
  live.slots[4].jar = null;
  deployFromColumn(live, 0);
  stepSim(live, 1 / 60);
  live.slots[4].jar = jar('4', 'pink', 1);
  live.powerups.expandSlot = live.powerups.rainbow = 0;
  let blockedFrames = 0;
  for (let i = 0; i < 400 && live.ants.length; i++) {
    if (live.slots.every((slot) => slot.stalled)) blockedFrames++;
    checkBalance(live);
    stepSim(live, 1 / 60);
  }
  expect(blockedFrames).toBeGreaterThan(39);
  expect(live.deliveredPixels).toBeGreaterThan(0);
});

test('rainbow prioritizes stalled singles, then clears both live halves without losing pixels', () => {
  const s = blockedBoard();
  runTicks(s, 1);
  expect(useRainbowAnts(s)).toBe(true);
  expect(s.slots[2].jar).toBeNull();
  checkBalance(s);
  const pair = blockedBoard();
  pair.slots[2].jar!.linkId = pair.slots[3].jar!.linkId = 'b';
  pair.columns[1].push(pair.slots[4].jar!);
  pair.slots[4].jar = null;
  runTicks(pair, 1);
  expect(useRainbowAnts(pair)).toBe(true);
  expect(pair.slots.slice(0, 2).every((slot) => !slot.jar)).toBe(true);
  expect(pair.ants).toHaveLength(3);
  for (const ant of pair.ants) {
    expect(ant.rainbow).toBe(true);
    expect(ant.waypoints).toHaveLength(2);
  }
  checkBalance(pair);
  runTicks(pair, 3);
  checkBalance(pair);
});

test('rainbow skips the empty half and releases its stalled partner before a live pair', () => {
  const s = blockedBoard();
  s.slots[2].jar!.linkId = s.slots[3].jar!.linkId = 'b';
  s.columns[1].push(s.slots[4].jar!, jar('unused', 'pink', 1));
  s.slots[4].jar = null;
  s.slots[2].jar!.count = 0;
  runTicks(s, 1);
  expect(useRainbowAnts(s)).toBe(true);
  expect(s.slots.map((slot) => slot.jar?.id)).toEqual(['0', '1', undefined, undefined, undefined]);
  expect(s.ants).toHaveLength(1);
  checkBalance(s);
});

test('dispatch rate over four seconds at 1x and 2x', () => {
  for (const speed of [1, 2] as const) {
    const s = board(['K'.repeat(60)]);
    s.speedMultiplier = speed;
    s.columns[0].push(jar('a', 'black', 60));
    deployFromColumn(s, 0);
    runTicks(s, 4);
    expect(s.events.filter((e) => e.type === 'ant_launch')).toHaveLength(speed * 25);
    checkBalance(s);
  }
});

test('a bottom cut behind the entry wraps the entire track, claimed neighbors still block sight', () => {
  const s = board(['KKK', 'KKK', 'KSK']);
  s.grid[2][2].state = 'claimed';
  const t = getPatrolTrackBounds(s);
  const target = s.grid[2][1];
  const route = buildAntPath(s, 4, target, false);
  expect(route.filter((p) => p.phase === 'patrolling').map((p) => [p.x, p.y])).toEqual([
    [t.right, t.bottom],
    [t.right, t.top],
    [t.left, t.top],
    [t.left, t.bottom],
    [210, t.bottom],
  ]);
  s.grid[2][2].state = 'removed';
  const direct = buildAntPath(s, 4, target, false);
  expect(direct.filter((p) => p.phase === 'patrolling').map((p) => [p.x, p.y])).toEqual([
    [t.right, t.bottom],
    [t.right, getCellCenter(s, 2, 1).y],
  ]);
  expect(() => buildAntPath(s, 0, s.grid[1][1], false)).toThrow('Unreachable');
});

test('one free slot cannot deploy a linked-only queue, expansion unlocks it', () => {
  const s = blockedBoard();
  s.columns[0][0].linkId = 'shell-pair';
  s.slots[4].jar!.linkId = 'shell-pair';
  s.columns[1].push(s.slots[4].jar!);
  s.slots[4].jar = null;
  runTicks(s, 1);
  checkBalance(s);
  expect(s.status).toBe('stalled');
  expect(useExpandSlot(s)).toBe(true);
  expect(s.slotVisualX).toHaveLength(6);
  expect(deployFromColumn(s, 1)).toBe(true);
  expect(s.status).toBe('playing');
});

test('last pink claim stalls both pink jars before rainbow selection on frame 106', () => {
  const s = createLevelState(1);
  for (let frame = 0; frame < 106; frame++) {
    if (frame === 0 || frame === 9 || frame === 18) expect(deployFromColumn(s, 0)).toBe(true);
    stepSim(s, 1 / 60);
  }
  const exposed = s.grid.flat().filter((cell) => cell.state === 'present' && cell.exposed);
  expect(new Set(exposed.map((cell) => cell.color))).toEqual(new Set(['black', 'purple']));
  expect(s.slots.slice(0, 3).map(({ jar, stalled }) => [jar?.color, jar?.count, stalled])).toEqual([
    ['purple', 12, false],
    ['pink', 16, true],
    ['pink', 23, true],
  ]);
  expect(useRainbowAnts(s)).toBe(true);
  expect(s.slots[0].jar?.count).toBe(12);
  expect(s.slots[1].jar).toBeNull();
  expect(s.slots[2].jar?.count).toBe(23);
  expect(s.ants.filter((ant) => ant.rainbow && ant.color === 'pink')).toHaveLength(16);
  checkBalance(s);
});

test('rainbow checks new deployments before their first simulation tick', () => {
  const s = board(['KKK', 'KSK', 'KKK']);
  s.columns[0].push(jar('shell', 'black', 8), jar('inside', 'pink', 1));
  expect(deployFromColumn(s, 0)).toBe(true);
  expect(deployFromColumn(s, 0)).toBe(true);
  expect(useRainbowAnts(s)).toBe(true);
  expect(s.slots[0].jar?.count).toBe(8);
  expect(s.slots[1].jar).toBeNull();
  checkBalance(s);
});

test('click and hover follow the moving queue head and leave its old center', () => {
  const s = createLevelState(1);
  expect(deployFromColumn(s, 0)).toBe(true);
  stepSim(s, 1 / 60);
  const movingY = 543 + s.colShiftOffset[0];
  expect(movingY).toBeCloseTo(585.99, 2);
  expect(hitTest(s, 84, movingY)).toEqual({ kind: 'queue_col', index: 0 });
  expect(getHoveredQueueColumn(s, 84, movingY)).toBe(0);
  expect(hitTest(s, 84, 543)).toBeNull();
  expect(getHoveredQueueColumn(s, 84, 543)).toBeNull();
  runTicks(s, 1);
  expect(hitTest(s, 84, 543)).toEqual({ kind: 'queue_col', index: 0 });
  expect(getHoveredQueueColumn(s, 84, 543)).toBe(0);
  expect(hitTest(s, 84, movingY)).toBeNull();
  expect(getHoveredQueueColumn(s, 84, movingY)).toBeNull();
});

test('stationary mouse loses hover as the queue rises and stays stable at the lifted edge', () => {
  const s = createLevelState(1);
  expect(deployFromColumn(s, 0)).toBe(true);
  stepSim(s, 1 / 60);
  s.hoverColumn = getHoveredQueueColumn(s, 84, 586);
  expect(s.hoverColumn).toBe(0);
  expect(hitTest(s, 84, 586)?.kind).toBe('queue_col');
  for (let i = 0; i < 60; i++) {
    stepSim(s, 1 / 60);
    s.hoverColumn = getHoveredQueueColumn(s, 84, 586);
  }
  expect(s.hoverColumn).toBeNull();
  expect(hitTest(s, 84, 586)).toBeNull();
  for (let i = 0; i < 3; i++) {
    s.hoverColumn = getHoveredQueueColumn(s, 84, 569);
    expect(s.hoverColumn).toBe(0);
  }
});

function expectNoShuffle(s: SimState): void {
  const before = structuredClone(s.columns);
  const { shuffle } = s.powerups;
  const { usedPowerups } = s;
  const stars = calculateStars(s);
  const eventCount = s.events.length;
  expect(useShuffleQueue(s)).toBe(false);
  expect(s.columns).toEqual(before);
  expect(s.powerups.shuffle).toBe(shuffle);
  expect(s.usedPowerups).toBe(usedPowerups);
  expect(calculateStars(s)).toBe(stars);
  expect(s.events).toHaveLength(eventCount);
  expect(s.toastText).toContain('未消耗');
}

for (const level of LEVELS) {
  test(`L${level.id} repeated shuffle preserves the charge and star rating`, () => {
    const s = createLevelState(level.id);
    expect(useShuffleQueue(s)).toBe(true);
    expect(s.powerups.shuffle).toBe(1);
    expect(s.usedPowerups).toBe(1);
    expect(calculateStars(s)).toBe(2);
    expectNoShuffle(s);
  });
}

test('shuffle leaves the entire queue unchanged behind a fully linked front', () => {
  const s = createLevelState(4);
  for (const col of [0, 1, 0, 1, 2, 3]) {
    expect(deployFromColumn(s, col)).toBe(true);
    runTicks(s, 0.75);
  }
  expect(s.columns.every((col) => col[0].linkId !== null)).toBe(true);
  expectNoShuffle(s);
  checkBalance(s);
});

test('expansion launches all ants from their moving jars and aligns track entries', () => {
  const s = createLevelState(1);
  for (const col of [0, 1, 2, 3, 2]) expect(deployFromColumn(s, col)).toBe(true);
  expect(useExpandSlot(s)).toBe(true);
  stepSim(s, 1 / 60);
  expect(s.ants).toHaveLength(5);
  s.ants.forEach((ant, i) => {
    const center = s.slotVisualX[i] + getSlotRect(i, 6).w / 2;
    expect(ant.x).toBeCloseTo(center);
    expect(ant.waypoints[1].x).toBeCloseTo(center);
  });
  expect(s.ants[4].x).toBeCloseTo(342.68, 2);
  checkBalance(s);
});

test('compaction launches from the moving jar for both patrol and rainbow paths', () => {
  const s = createLevelState(1);
  for (const col of [0, 1, 2, 3, 2]) expect(deployFromColumn(s, col)).toBe(true);
  expect(useRainbowAnts(s)).toBe(true);
  compactSlotsLeft(s);
  stepSim(s, 1 / 60);
  const center = s.slotVisualX[0] + getSlotRect(0, 5).w / 2;
  expect(center).toBeGreaterThan(getSlotRect(0, 5).cx);
  const first = s.ants.find((ant) => !ant.rainbow)!;
  expect(first.x).toBeCloseTo(center);
  expect(first.waypoints[1].x).toBeCloseTo(center);
  const target = s.grid[first.targetRow][first.targetCol];
  expect(buildAntPath(s, 0, target, true)[0].x).toBeCloseTo(center);
  checkBalance(s);
});
