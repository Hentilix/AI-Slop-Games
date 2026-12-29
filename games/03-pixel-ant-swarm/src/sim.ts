import { buildLevelQueues, getLevelById } from './levels.ts';
import {
  COLOR_PALETTE,
  LAYOUT,
  type AntAgent,
  type AntWaypoint,
  type TrackSide,
  type PatrolTrackBounds,
  type ColorId,
  type PixelCell,
  type SimState,
  type StagingSlot,
} from './types.ts';

const INITIAL_SLOTS = 5;
const MAX_SLOTS_CAP = 6;
const DEPLOY_INTERVAL = 0.16;
const STALL_TIMEOUT = 0.65;

export function getCellCenter(
  state: Pick<SimState, 'rows' | 'cols'>,
  row: number,
  col: number,
): { x: number; y: number; cellSize: number; originX: number; originY: number } {
  const pad = 22;
  const availW = LAYOUT.boardW - pad * 2;
  const availH = LAYOUT.boardH - pad * 2;
  const cellSize = Math.floor(Math.min(availW / state.cols, availH / state.rows));
  const gridW = cellSize * state.cols;
  const gridH = cellSize * state.rows;
  const originX = LAYOUT.boardX + (LAYOUT.boardW - gridW) / 2;
  const originY = LAYOUT.boardY + (LAYOUT.boardH - gridH) / 2;
  return {
    x: originX + (col + 0.5) * cellSize,
    y: originY + (row + 0.5) * cellSize,
    cellSize,
    originX,
    originY,
  };
}

export function getSlotRect(
  slotIndex: number,
  maxSlots: number,
): { x: number; y: number; w: number; h: number; cx: number; cy: number } {
  const totalW = 372;
  const gap = maxSlots > 5 ? 7 : 10;
  const w = (totalW - gap * (maxSlots - 1)) / maxSlots;
  const startX = (LAYOUT.worldW - totalW) / 2;
  const x = startX + slotIndex * (w + gap);
  const y = LAYOUT.slotY;
  const h = LAYOUT.slotH;
  return { x, y, w, h, cx: x + w / 2, cy: y + h / 2 };
}

export function getQueueCardRect(
  colIndex: number,
  rowIndex: number,
): { x: number; y: number; w: number; h: number; cx: number; cy: number } {
  const totalW = LAYOUT.queueColW * 4 + LAYOUT.queueGapX * 3;
  const startX = (LAYOUT.worldW - totalW) / 2;
  const x = startX + colIndex * (LAYOUT.queueColW + LAYOUT.queueGapX);
  const y = LAYOUT.queueTopY + rowIndex * (LAYOUT.queueRowH + LAYOUT.queueGapY);
  return {
    x,
    y,
    w: LAYOUT.queueColW,
    h: LAYOUT.queueRowH,
    cx: x + LAYOUT.queueColW / 2,
    cy: y + LAYOUT.queueRowH / 2,
  };
}

export function computeExposedPixels(state: SimState): Set<ColorId> {
  const { rows, cols, grid } = state;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      grid[r][c].exposed = false;
    }
  }

  const visited = Array.from({ length: rows + 2 }, () => Array<boolean>(cols + 2).fill(false));
  const queue: [number, number][] = [[0, 0]];
  visited[0][0] = true;
  const exposedColors = new Set<ColorId>();

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  while (queue.length > 0) {
    const [pr, pc] = queue.shift()!;
    for (const [dr, dc] of dirs) {
      const nr = pr + dr;
      const nc = pc + dc;
      if (nr < 0 || nr >= rows + 2 || nc < 0 || nc >= cols + 2) continue;

      const gr = nr - 1;
      const gc = nc - 1;
      const inGrid = gr >= 0 && gr < rows && gc >= 0 && gc < cols;

      if (inGrid) {
        const cell = grid[gr][gc];
        if (cell.state === 'present') {
          cell.exposed = true;
          if (cell.color) exposedColors.add(cell.color);
          continue;
        }
        if (cell.state === 'claimed') {
          // Claimed pixel is still physically occupying space until bitten
          continue;
        }
      }

      if (!visited[nr][nc]) {
        visited[nr][nc] = true;
        queue.push([nr, nc]);
      }
    }
  }

  return exposedColors;
}

export function createLevelState(levelId: number): SimState {
  const level = getLevelById(levelId);
  const rows = level.art.length;
  const cols = level.art[0].length;
  const grid: PixelCell[][] = [];

  for (let r = 0; r < rows; r++) {
    const rowCells: PixelCell[] = [];
    for (let c = 0; c < cols; c++) {
      const ch = level.art[r][c];
      const color = level.legend[ch] ?? null;
      rowCells.push({
        row: r,
        col: c,
        color,
        state: color ? 'present' : 'empty',
        exposed: false,
        popFlash: 0,
      });
    }
    grid.push(rowCells);
  }

  const { columns, totalPixels } = buildLevelQueues(level);
  const slots: StagingSlot[] = Array.from({ length: INITIAL_SLOTS }, () => ({
    jar: null,
    deployCooldown: 0,
    shakeTimer: 0,
    stalled: false,
    flashTimer: 0,
  }));

  const state: SimState = {
    levelId: level.id,
    levelName: level.name,
    rows,
    cols,
    grid,
    totalPixels,
    bittenPixels: 0,
    deliveredPixels: 0,
    columns,
    slots,
    slotVisualX: slots.map((_, i) => getSlotRect(i, INITIAL_SLOTS).x),
    colShiftOffset: columns.map(() => 0),
    slotClearFxs: [],
    maxSlots: INITIAL_SLOTS,
    ants: [],
    particles: [],
    floatingTexts: [],
    powerups: {
      expandSlot: 1,
      shuffle: 2,
      rainbow: 1,
    },
    usedPowerups: 0,
    speedMultiplier: 1,
    elapsed: 0,
    stalledTimer: 0,
    holePulse: 0,
    status: 'playing',
    nextAntId: 1,
    hoverColumn: null,
    toastText: '',
    toastTimer: 0,
    events: [],
  };

  computeExposedPixels(state);
  return state;
}

function showToast(state: SimState, msg: string): void {
  state.toastText = msg;
  state.toastTimer = 1.8;
}

function getEmptySlotIndices(state: SimState): number[] {
  const res: number[] = [];
  for (let i = 0; i < state.slots.length; i++) {
    if (state.slots[i].jar === null) res.push(i);
  }
  return res;
}

export function compactSlotsLeft(state: SimState): void {
  let dest = 0;
  for (let i = 0; i < state.slots.length; i++) {
    if (!state.slots[i].jar) continue;
    if (i !== dest) {
      [state.slots[dest], state.slots[i]] = [state.slots[i], state.slots[dest]];
      state.slotVisualX[dest] = state.slotVisualX[i];
      state.slotVisualX[i] = getSlotRect(i, state.maxSlots).x;
    }
    dest++;
  }
}

export function deployFromColumn(state: SimState, colIndex: number): boolean {
  if (state.status !== 'playing' && state.status !== 'stalled') return false;
  const first = state.columns[colIndex]?.[0];
  if (!first) return false;
  const cols = [colIndex];
  if (first.linkId !== null) {
    const partner = state.columns.findIndex(
      (col, i) => Math.abs(i - colIndex) === 1 && col.some((j) => j.linkId === first.linkId),
    );
    if (partner < 0) throw new Error(`Missing queue partner for ${first.id}`);
    if (state.columns[partner][0].linkId !== first.linkId) {
      showToast(state, '等连体双盒都升到顶排再派出');
      state.events.push({ type: 'linked_blocked', color: first.color });
      return false;
    }
    cols.push(partner);
    cols.sort((a, b) => a - b);
  }

  const free = getEmptySlotIndices(state);
  if (free.length < cols.length) {
    showToast(state, cols.length === 2 ? '连体双盒需要两个空槽' : '部署槽已满，等待清槽或使用道具');
    for (const slot of state.slots) if (slot.jar) slot.shakeTimer = 0.25;
    state.events.push({ type: 'deploy_blocked', color: first.color });
    return false;
  }
  let start = free[0];
  if (cols.length === 2) {
    const adjacent = free.find((i, k) => free[k + 1] === i + 1);
    if (adjacent === undefined) {
      compactSlotsLeft(state);
      start = state.slots.length - free.length;
    } else start = adjacent;
  }

  cols.forEach((c, k) => {
    state.slots[start + k] = {
      jar: state.columns[c].shift()!,
      deployCooldown: 0,
      shakeTimer: 0,
      stalled: false,
      flashTimer: 0.25,
    };
    state.slotVisualX[start + k] = getSlotRect(start + k, state.maxSlots).x;
    state.colShiftOffset[c] = LAYOUT.queueRowH + LAYOUT.queueGapY;
  });
  syncSlotStalls(state);
  state.stalledTimer = 0;
  state.status = 'playing';
  state.events.push({ type: 'deploy', color: first.color });
  return true;
}

function partnerSlot(state: SimState, i: number): number {
  const jar = state.slots[i].jar!;
  const partner = state.slots.findIndex(
    (s, k) => Math.abs(i - k) === 1 && s.jar?.linkId === jar.linkId,
  );
  if (partner < 0) throw new Error(`Missing slot partner for ${jar.id}`);
  return partner;
}

export function resolveSlotRelease(state: SimState, slotIndex: number): void {
  const slot = state.slots[slotIndex];
  const jar = slot.jar!;
  if (jar.count > 0) return;
  slot.stalled = false;
  const release = [slotIndex];
  if (jar.linkId !== null) {
    const other = partnerSlot(state, slotIndex);
    if (state.slots[other].jar!.count > 0) return;
    release.push(other);
  }

  for (const i of release) {
    const current = state.slots[i];
    const { y, w, h } = getSlotRect(i, state.maxSlots);
    const color = current.jar!.color;
    state.slotClearFxs.push({ x: state.slotVisualX[i], y, w, h, color, life: 0.32, maxLife: 0.32 });
    current.jar = null;
    current.stalled = false;
    current.flashTimer = 0.35;
    state.events.push({ type: 'slot_cleared', color });
  }
}

function findBestTargetPixel(
  state: SimState,
  color: ColorId,
  slotX: number,
  slotY: number,
  ignoreExposure: boolean,
): PixelCell | null {
  let best: PixelCell | null = null;
  let bestScore = Infinity;

  for (let r = 0; r < state.rows; r++) {
    for (let c = 0; c < state.cols; c++) {
      const cell = state.grid[r][c];
      if (cell.state !== 'present' || cell.color !== color) continue;
      if (!ignoreExposure && !cell.exposed) continue;

      const pt = getCellCenter(state, r, c);
      const dx = pt.x - slotX;
      const dy = pt.y - slotY;
      // Prefer outer/lower pixels closer to the ant hole & slot for crisp visual peeling
      const dist = Math.hypot(dx, dy);
      if (dist < bestScore) {
        bestScore = dist;
        best = cell;
      }
    }
  }
  return best;
}

export function getPatrolTrackBounds(state: Pick<SimState, 'rows' | 'cols'>): PatrolTrackBounds {
  const { originX, originY, cellSize } = getCellCenter(state, 0, 0);
  const left = originX - 11;
  const top = originY - 11;
  const right = originX + state.cols * cellSize + 11;
  const bottom = originY + state.rows * cellSize + 11;
  return { left, top, right, bottom, perimeter: 2 * (right - left + bottom - top) };
}

const directions: [TrackSide, number, number][] = [
  ['bottom', 1, 0],
  ['right', 0, 1],
  ['top', -1, 0],
  ['left', 0, -1],
];

function solid(cell: PixelCell): boolean {
  return cell.state === 'present' || cell.state === 'claimed';
}

// Search outwards. Parent pointers lead back from the first open edge to the food.
function cavityRoute(state: SimState, target: PixelCell): { side: TrackSide; cells: PixelCell[] } {
  const queue = [target];
  const parent = new Map<PixelCell, PixelCell | null>([[target, null]]);
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i];
    for (const [side, dr, dc] of directions) {
      const next = state.grid[cell.row + dr]?.[cell.col + dc];
      if (!next) {
        const cells = [cell];
        for (let p = parent.get(cell); p; p = parent.get(p)) cells.push(p);
        return { side, cells };
      }
      if (solid(next) || parent.has(next)) continue;
      parent.set(next, cell);
      queue.push(next);
    }
  }
  throw new Error(`Unreachable target (${target.row}, ${target.col})`);
}

export function buildAntPath(
  state: SimState,
  slotIndex: number,
  target: PixelCell,
  rainbow: boolean,
): AntWaypoint[] {
  const slot = getSlotRect(slotIndex, state.maxSlots);
  const mouthX = state.slotVisualX[slotIndex] + slot.w / 2;
  const { x, y } = getCellCenter(state, target.row, target.col);
  const path: AntWaypoint[] = [{ x: mouthX, y: slot.y - 3, phase: 'entering' }];
  const end: AntWaypoint = { x, y, phase: 'turning_in' };
  if (rainbow) return [...path, end];

  const { left, right, top, bottom, perimeter } = getPatrolTrackBounds(state);
  const w = right - left,
    h = bottom - top;
  const entryX = Math.max(left + 8, Math.min(right - 8, mouthX));
  path.push({ x: entryX, y: bottom, phase: 'entering' });

  // Unroll the CCW perimeter starting at bottom left, then measure from entry.
  function cut(side: TrackSide, px: number, py: number) {
    const cx = side === 'left' ? left : side === 'right' ? right : px;
    const cy = side === 'top' ? top : side === 'bottom' ? bottom : py;
    const s = {
      bottom: cx - left,
      right: w + bottom - cy,
      top: w + h + right - cx,
      left: 2 * w + h + cy - top,
    }[side];
    const distance = (s - (entryX - left) + perimeter) % perimeter;
    return { x: cx, y: cy, distance, cost: distance + Math.abs(cx - px) + Math.abs(cy - py) };
  }

  let best: ReturnType<typeof cut> | undefined;
  for (const [side, dr, dc] of directions) {
    let r = target.row + dr,
      c = target.col + dc;
    while (state.grid[r]?.[c] && !solid(state.grid[r][c])) {
      r += dr;
      c += dc;
    }
    if (state.grid[r]?.[c]) continue;
    const point = cut(side, x, y);
    if (!best || point.cost < best.cost) best = point;
  }

  const turns: AntWaypoint[] = [];
  if (!best) {
    const { side, cells } = cavityRoute(state, target);
    const start = getCellCenter(state, cells[0].row, cells[0].col);
    best = cut(side, start.x, start.y);
    let prevX = best.x,
      prevY = best.y;
    for (let i = 0; i < cells.length - 1; i++) {
      const pt = getCellCenter(state, cells[i].row, cells[i].col);
      const next = cells[i + 1];
      if (
        (prevX === pt.x && next.col !== cells[i].col) ||
        (prevY === pt.y && next.row !== cells[i].row)
      ) {
        turns.push({ x: pt.x, y: pt.y, phase: 'turning_in' });
      }
      prevX = pt.x;
      prevY = pt.y;
    }
  }

  for (const [cx, cy, distance] of [
    [right, bottom, w],
    [right, top, w + h],
    [left, top, 2 * w + h],
    [left, bottom, perimeter],
  ]) {
    if (distance - (entryX - left) >= best.distance) break;
    path.push({ x: cx, y: cy, phase: 'patrolling' });
  }
  if (best.distance > 0) path.push({ x: best.x, y: best.y, phase: 'patrolling' });
  return [...path, ...turns, end];
}

function spawnAnt(state: SimState, slotIndex: number, target: PixelCell, rainbow: boolean): void {
  const waypoints = buildAntPath(state, slotIndex, target, rainbow);
  const [start, next] = waypoints;
  const end = waypoints[waypoints.length - 1];
  state.ants.push({
    id: state.nextAntId++,
    color: target.color!,
    rainbow,
    x: start.x,
    y: start.y,
    targetX: end.x,
    targetY: end.y,
    targetRow: target.row,
    targetCol: target.col,
    phase: next.phase,
    waypoints,
    waypointIndex: 1,
    speed: rainbow ? 420 : 310,
    angle: Math.atan2(next.y - start.y, next.x - start.x),
    legPhase: 0,
    spawnAge: 0,
  });
}

function advanceAnt(state: SimState, ant: AntAgent, dt: number): void {
  ant.spawnAge += dt;
  ant.legPhase += dt * 36;
  while (dt > 0) {
    const point = ant.waypoints[ant.waypointIndex];
    const dx = point.x - ant.x,
      dy = point.y - ant.y;
    const time = Math.hypot(dx, dy) / ant.speed;
    ant.angle = Math.atan2(dy, dx);
    if (time > dt) {
      ant.x += (dx * dt) / time;
      ant.y += (dy * dt) / time;
      return;
    }
    ant.x = point.x;
    ant.y = point.y;
    dt -= time;
    ant.waypointIndex++;
    if (ant.waypointIndex < ant.waypoints.length) {
      ant.phase = ant.waypoints[ant.waypointIndex].phase;
      continue;
    }
    if (ant.phase === 'carrying') return;

    const cell = state.grid[ant.targetRow][ant.targetCol];
    if (cell.state !== 'claimed') throw new Error('Ant reached an unclaimed pixel');
    cell.state = 'removed';
    state.bittenPixels++;
    spawnBiteParticles(state, ant.x, ant.y, ant.color);
    state.events.push({ type: 'pixel_bite', color: ant.color });
    ant.phase = 'carrying';
    ant.speed = ant.rainbow ? 420 : 300;
    ant.targetX = LAYOUT.holeX;
    ant.targetY = LAYOUT.holeY;
    ant.waypoints = [{ x: ant.targetX, y: ant.targetY, phase: 'carrying' }];
    ant.waypointIndex = 0;
  }
}

function spawnBiteParticles(state: SimState, x: number, y: number, color: ColorId): void {
  const style = COLOR_PALETTE[color];
  for (let i = 0; i < 5; i++) {
    const ang = Math.random() * Math.PI * 2;
    const spd = 45 + Math.random() * 85;
    state.particles.push({
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd - 20,
      size: 2.5 + Math.random() * 3,
      color: i % 2 === 0 ? style.fill : style.light,
      life: 0.32 + Math.random() * 0.16,
      maxLife: 0.48,
    });
  }
}

export function useExpandSlot(state: SimState): boolean {
  if (state.status !== 'playing' && state.status !== 'stalled') return false;
  if (state.powerups.expandSlot <= 0 || state.maxSlots >= MAX_SLOTS_CAP) {
    showToast(state, '部署槽已达最大容量！');
    return false;
  }
  state.powerups.expandSlot--;
  state.usedPowerups++;
  state.maxSlots++;
  state.slotVisualX.push(getSlotRect(state.maxSlots - 1, state.maxSlots).x);
  state.slots.push({
    jar: null,
    deployCooldown: 0,
    shakeTimer: 0,
    stalled: false,
    flashTimer: 0.4,
  });
  state.stalledTimer = 0;
  if (state.status === 'stalled') state.status = 'playing';
  showToast(state, '扩容成功！获得额外 +1 部署槽');
  state.events.push({ type: 'powerup' });
  return true;
}

export function useShuffleQueue(state: SimState): boolean {
  if (state.status !== 'playing' && state.status !== 'stalled') return false;
  if (state.powerups.shuffle <= 0) {
    showToast(state, '重排道具已用完');
    return false;
  }

  const positions: { col: number; row: number }[] = [];

  for (let c = 0; c < state.columns.length; c++) {
    for (let r = 0; r < state.columns[c].length; r++) {
      const jar = state.columns[c][r];
      if (!jar.linkId) {
        positions.push({ col: c, row: r });
      }
    }
  }

  if (!positions.some(({ row }) => row === 0)) {
    showToast(state, '队首没有可重排的单盒，未消耗道具');
    return false;
  }

  // Read and write in the same order so tied jars stay put on repeat use.
  positions.sort((a, b) => a.row - b.row || a.col - b.col);
  const freeJars = positions.map(({ col, row }) => state.columns[col][row]);
  const exposedColors = computeExposedPixels(state);
  freeJars.sort((a, b) => {
    const aExp = exposedColors.has(a.color) ? 0 : 1;
    const bExp = exposedColors.has(b.color) ? 0 : 1;
    if (aExp !== bExp) return aExp - bExp;
    return a.count - b.count;
  });

  const changesFront = positions.some(({ col, row }, i) => {
    if (row !== 0) return false;
    const current = state.columns[col][row];
    return current.color !== freeJars[i].color || current.count !== freeJars[i].count;
  });
  if (!changesFront) {
    showToast(state, '重排后队首无变化，未消耗道具');
    return false;
  }

  for (let i = 0; i < positions.length; i++) {
    state.columns[positions[i].col][positions[i].row] = freeJars[i];
  }

  state.powerups.shuffle--;
  state.usedPowerups++;
  showToast(state, '已重排单盒，优先排列外圈可啃食的颜色');
  state.events.push({ type: 'powerup' });
  return true;
}

function syncSlotStalls(state: SimState): void {
  const available = new Set<ColorId>();
  for (const row of state.grid) {
    for (const cell of row) {
      if (cell.state === 'present' && cell.exposed && cell.color) available.add(cell.color);
    }
  }
  for (const slot of state.slots) {
    const jar = slot.jar;
    slot.stalled = jar !== null && jar.count > 0 && !available.has(jar.color);
    if (slot.stalled) slot.deployCooldown = 0;
  }
}

export function useRainbowAnts(state: SimState): boolean {
  if (state.status !== 'playing' && state.status !== 'stalled') return false;
  if (state.powerups.rainbow <= 0) {
    showToast(state, '彩虹工蚁已用完');
    return false;
  }

  syncSlotStalls(state);
  let selected = -1;
  let priority = Infinity;
  for (const [i, slot] of state.slots.entries()) {
    const j = slot.jar;
    if (!j || j.count === 0) continue;
    let rank: number;
    if (j.linkId === null) rank = slot.stalled ? 0 : 3;
    else if (!slot.stalled) rank = 4;
    else rank = state.slots[partnerSlot(state, i)].jar!.count === 0 ? 1 : 2;
    if (rank < priority) {
      selected = i;
      priority = rank;
    }
  }
  if (selected < 0) {
    showToast(state, '请先派出蚁盒再使用彩虹工蚁');
    return false;
  }

  const jar = state.slots[selected].jar!;
  const targets = [selected];
  if (priority === 2) targets.push(partnerSlot(state, selected));
  let launched = 0;
  for (const index of targets) {
    const active = state.slots[index].jar!;
    const { cx, cy } = getSlotRect(index, state.maxSlots);
    while (active.count > 0) {
      const target = findBestTargetPixel(state, active.color, cx, cy, true);
      if (!target) throw new Error(`Insufficient pixels for ${active.id}`);
      target.state = 'claimed';
      target.exposed = false;
      active.count--;
      spawnAnt(state, index, target, true);
      resolveSlotRelease(state, index);
      launched++;
    }
  }

  syncSlotStalls(state);
  state.powerups.rainbow--;
  state.usedPowerups++;
  state.stalledTimer = 0;
  if (state.status === 'stalled') state.status = 'playing';
  showToast(state, `彩虹工蚁出动！无视遮挡搬运 ${launched} 块像素`);
  state.events.push({ type: 'powerup', color: jar.color });
  return true;
}

export function toggleSpeed(state: SimState): 1 | 2 {
  state.speedMultiplier = state.speedMultiplier === 1 ? 2 : 1;
  return state.speedMultiplier;
}

export function hasAnyPowerupLeft(state: SimState): boolean {
  return (
    (state.powerups.expandSlot > 0 && state.maxSlots < MAX_SLOTS_CAP) || state.powerups.rainbow > 0
  );
}

export function stepSim(state: SimState, rawDt: number): void {
  const clamped = Math.min(Math.max(rawDt, 0), 0.05);
  const dt = clamped * state.speedMultiplier;

  if (state.toastTimer > 0) {
    state.toastTimer = Math.max(0, state.toastTimer - clamped);
  }
  if (state.holePulse > 0) {
    state.holePulse = Math.max(0, state.holePulse - clamped * 4.5);
  }

  const ease = 1 - Math.exp(-20 * clamped);
  for (let i = 0; i < state.slots.length; i++) {
    const x = getSlotRect(i, state.maxSlots).x;
    state.slotVisualX[i] += (x - state.slotVisualX[i]) * ease;
  }
  for (let i = 0; i < state.columns.length; i++) state.colShiftOffset[i] *= 1 - ease;
  for (let i = state.slotClearFxs.length - 1; i >= 0; i--) {
    if ((state.slotClearFxs[i].life -= clamped) <= 0) state.slotClearFxs.splice(i, 1);
  }

  // Update particles & floating texts even after victory for celebration
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i];
    p.x += p.vx * clamped;
    p.y += p.vy * clamped;
    p.vy += 220 * clamped;
    p.life -= clamped;
    if (p.life <= 0) state.particles.splice(i, 1);
  }
  for (let i = state.floatingTexts.length - 1; i >= 0; i--) {
    const ft = state.floatingTexts[i];
    ft.y -= 36 * clamped;
    ft.life -= clamped;
    if (ft.life <= 0) state.floatingTexts.splice(i, 1);
  }

  if (state.status === 'victory' || state.status === 'defeat') return;

  state.elapsed += clamped;

  const before = state.bittenPixels;
  for (let i = state.ants.length - 1; i >= 0; i--) {
    const ant = state.ants[i];
    advanceAnt(state, ant, dt);
    if (ant.waypointIndex === ant.waypoints.length) {
      state.deliveredPixels++;
      state.holePulse = 1;
      state.events.push({ type: 'ant_deliver', color: ant.color });
      state.ants.splice(i, 1);
    }
  }
  if (state.bittenPixels !== before) computeExposedPixels(state);

  // 2. Advance staging slots & dispatch ants
  for (let i = 0; i < state.slots.length; i++) {
    const slot = state.slots[i];
    if (slot.shakeTimer > 0) slot.shakeTimer = Math.max(0, slot.shakeTimer - clamped);
    if (slot.flashTimer > 0) slot.flashTimer = Math.max(0, slot.flashTimer - clamped);
    if (!slot.jar || slot.jar.count === 0) continue;

    slot.deployCooldown -= dt;
    const rect = getSlotRect(i, state.maxSlots);
    const target = findBestTargetPixel(state, slot.jar.color, rect.cx, rect.cy, false);

    if (target) {
      if (slot.deployCooldown <= 0) {
        target.state = 'claimed';
        target.exposed = false;
        slot.jar.count--;
        slot.deployCooldown += DEPLOY_INTERVAL;
        spawnAnt(state, i, target, false);
        state.events.push({ type: 'ant_launch', color: slot.jar.color });

        resolveSlotRelease(state, i);
      }
    }
  }

  // A later slot can claim the last target available to an earlier one.
  syncSlotStalls(state);
  const anySlotActive = state.slots.some(({ jar, stalled }) => jar && jar.count > 0 && !stalled);

  // 3. Check victory
  const remainingQueueJars = state.columns.reduce((sum, c) => sum + c.length, 0);
  const occupiedSlots = state.slots.filter((s) => s.jar !== null).length;

  if (
    state.deliveredPixels === state.totalPixels &&
    state.ants.length === 0 &&
    occupiedSlots === 0 &&
    remainingQueueJars === 0
  ) {
    state.status = 'victory';
    // Confetti burst
    const confettiColors = ['#ef2ea7', '#9b2cf5', '#14b8a6', '#f59e0b', '#f43f5e'];
    for (let i = 0; i < 48; i++) {
      const ang = -Math.PI / 2 + (Math.random() - 0.5) * 1.8;
      const spd = 140 + Math.random() * 240;
      state.particles.push({
        x: LAYOUT.worldW * 0.5 + (Math.random() - 0.5) * 120,
        y: LAYOUT.boardY + LAYOUT.boardH * 0.5,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 60,
        size: 4 + Math.random() * 5,
        color: confettiColors[i % confettiColors.length],
        life: 1.2 + Math.random() * 0.8,
        maxLife: 2.0,
      });
    }
    state.events.push({ type: 'victory' });
    return;
  }

  // A single gap cannot admit a linked-only front row.
  const free = state.slots.length - occupiedSlots;
  const canDeploy =
    free >= 2 || (free === 1 && state.columns.some((col) => col[0]?.linkId === null));
  if (!canDeploy && !anySlotActive && state.ants.length === 0) {
    state.stalledTimer += clamped;
    if (state.stalledTimer >= STALL_TIMEOUT) {
      if (hasAnyPowerupLeft(state)) {
        if (state.status !== 'stalled') {
          state.status = 'stalled';
          state.toastTimer = 0;
        }
      } else {
        state.status = 'defeat';
        state.events.push({ type: 'defeat' });
      }
    }
  } else {
    state.stalledTimer = 0;
    if (state.status === 'stalled') state.status = 'playing';
  }
}

export function calculateStars(state: SimState): 1 | 2 | 3 {
  const level = getLevelById(state.levelId);
  if (state.usedPowerups === 0 && state.elapsed <= level.parSeconds) return 3;
  if (state.usedPowerups <= 1 && state.elapsed <= level.parSeconds * 1.45) return 2;
  return 1;
}
