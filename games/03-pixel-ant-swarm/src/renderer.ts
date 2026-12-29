import { getCellCenter, getQueueCardRect, getSlotRect } from './sim.ts';
import {
  COLOR_PALETTE,
  LAYOUT,
  type AntAgent,
  type AntJar,
  type ColorId,
  type SimState,
} from './types.ts';

export interface HitTarget {
  kind:
    | 'queue_col'
    | 'speed'
    | 'levels'
    | 'mute'
    | 'restart'
    | 'powerup_expand'
    | 'powerup_shuffle'
    | 'powerup_rainbow';
  index?: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const TOP_BTN_LEVELS: Rect = { x: 129, y: 7, w: 162, h: 40 };
const TOP_BTN_SPEED: Rect = { x: 328, y: 10, w: 72, h: 34 };
const TOP_BTN_MUTE: Rect = { x: 18, y: 10, w: 36, h: 34 };
const TOP_BTN_RESTART: Rect = { x: 64, y: 10, w: 36, h: 34 };

const POWERUP_BUTTONS: {
  kind: 'powerup_expand' | 'powerup_shuffle' | 'powerup_rainbow';
  cx: number;
  cy: number;
  r: number;
  label: string;
}[] = [
  { kind: 'powerup_expand', cx: 112, cy: LAYOUT.powerupY, r: 24, label: '+1 槽位' },
  { kind: 'powerup_shuffle', cx: 210, cy: LAYOUT.powerupY, r: 24, label: '队列重排' },
  { kind: 'powerup_rainbow', cx: 308, cy: LAYOUT.powerupY, r: 24, label: '彩虹工蚁' },
];

function pointInRect(x: number, y: number, r: Rect): boolean {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

const HOVER_LIFT = 3;

function visualQueueRect(state: SimState, col: number, row: number) {
  const rect = getQueueCardRect(col, row);
  const hoverLink = state.hoverColumn === null ? null : state.columns[state.hoverColumn][0]?.linkId;
  const hovered =
    (row === 0 && state.hoverColumn === col) ||
    (!!hoverLink && state.columns[col][row].linkId === hoverLink);
  const offset = state.colShiftOffset[col] - (hovered ? HOVER_LIFT : 0);
  return { ...rect, y: rect.y + offset, cy: rect.cy + offset, hovered };
}

export function hitTest(state: SimState, wx: number, wy: number): HitTarget | null {
  if (pointInRect(wx, wy, TOP_BTN_LEVELS)) return { kind: 'levels' };
  if (pointInRect(wx, wy, TOP_BTN_SPEED)) return { kind: 'speed' };
  if (pointInRect(wx, wy, TOP_BTN_MUTE)) return { kind: 'mute' };
  if (pointInRect(wx, wy, TOP_BTN_RESTART)) return { kind: 'restart' };

  for (const btn of POWERUP_BUTTONS) {
    if (Math.hypot(wx - btn.cx, wy - btn.cy) <= btn.r + 6) {
      return { kind: btn.kind };
    }
  }

  // Click anywhere on top jar (row 0) of any column
  for (let c = 0; c < state.columns.length; c++) {
    if (state.columns[c].length === 0) continue;
    const r = visualQueueRect(state, c, 0);
    if (pointInRect(wx, wy, { x: r.x - 3, y: r.y - 3, w: r.w + 6, h: r.h + 6 })) {
      return { kind: 'queue_col', index: c };
    }
  }

  return null;
}

export function getHoveredQueueColumn(state: SimState, wx: number, wy: number): number | null {
  for (let c = 0; c < state.columns.length; c++) {
    if (state.columns[c].length === 0) continue;
    const r = visualQueueRect(state, c, 0);
    // Keep the resting bottom edge inside the hover area while the card lifts.
    if (r.hovered) r.h += HOVER_LIFT;
    if (pointInRect(wx, wy, r)) return c;
  }
  return null;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawWoodBackground(ctx: CanvasRenderingContext2D): void {
  const bgGrad = ctx.createLinearGradient(0, 0, LAYOUT.worldW, 0);
  bgGrad.addColorStop(0, '#dfc09f');
  bgGrad.addColorStop(0.5, '#e6c9a9');
  bgGrad.addColorStop(1, '#d8b794');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, LAYOUT.worldW, LAYOUT.worldH);

  // Subtle vertical wood planks
  const plankCount = 7;
  const plankW = LAYOUT.worldW / plankCount;
  for (let i = 0; i < plankCount; i++) {
    const x = i * plankW;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(130,85,45,0.04)';
    ctx.fillRect(x, 0, plankW, LAYOUT.worldH);

    ctx.strokeStyle = 'rgba(128, 86, 48, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, LAYOUT.worldH);
    ctx.stroke();

    // Soft wood grain lines
    ctx.strokeStyle = 'rgba(138, 95, 52, 0.08)';
    ctx.beginPath();
    ctx.moveTo(x + plankW * 0.32, 0);
    ctx.bezierCurveTo(
      x + plankW * 0.48,
      LAYOUT.worldH * 0.33,
      x + plankW * 0.18,
      LAYOUT.worldH * 0.66,
      x + plankW * 0.36,
      LAYOUT.worldH,
    );
    ctx.stroke();
  }
}

function woodPanel(ctx: CanvasRenderingContext2D, rect: Rect, radius: number): void {
  const { x, y, w, h } = rect;
  ctx.save();
  roundRect(ctx, x, y + 3, w, h, radius);
  ctx.fillStyle = '#60321f';
  ctx.fill();
  roundRect(ctx, x, y, w, h, radius);
  const wood = ctx.createLinearGradient(x, y, x, y + h);
  wood.addColorStop(0, '#d89150');
  wood.addColorStop(0.18, '#af663b');
  wood.addColorStop(1, '#804328');
  ctx.fillStyle = wood;
  ctx.fill();
  ctx.strokeStyle = '#f5bf7c';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.clip();
  ctx.strokeStyle = 'rgba(76,28,9,.17)';
  for (let i = 5; i < h; i += 7) {
    ctx.beginPath();
    ctx.moveTo(x, y + i);
    ctx.bezierCurveTo(x + w * 0.35, y + i - 7, x + w * 0.7, y + i + 9, x + w, y + i);
    ctx.stroke();
  }
  ctx.restore();
}

function drawTopBar(ctx: CanvasRenderingContext2D, state: SimState, muted: boolean): void {
  for (const button of [TOP_BTN_LEVELS, TOP_BTN_MUTE, TOP_BTN_RESTART, TOP_BTN_SPEED]) {
    woodPanel(ctx, button, 17);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 15px "PingFang SC", "Noto Sans CJK SC", sans-serif';
  ctx.fillStyle = '#fffbea';
  ctx.fillText(`第 ${state.levelId} 关 · ${state.levelName}`, 202, 22, 124);
  ctx.beginPath();
  ctx.moveTo(269, 19);
  ctx.lineTo(279, 19);
  ctx.lineTo(274, 25);
  ctx.fill();
  const progress = state.deliveredPixels / state.totalPixels;
  roundRect(ctx, 151, 34, 118, 5, 3);
  ctx.fillStyle = '#552c20';
  ctx.fill();
  if (progress > 0) {
    roundRect(ctx, 151, 34, 118 * progress, 5, 3);
    ctx.fillStyle = '#aaf164';
    ctx.fill();
  }

  ctx.fillStyle = state.speedMultiplier === 2 ? '#ffed65' : '#fffbea';
  ctx.font = '900 17px sans-serif';
  ctx.fillText(`${state.speedMultiplier}x`, 377, 28);
  for (const x of [340, 350]) {
    ctx.beginPath();
    ctx.moveTo(x, 21);
    ctx.lineTo(x + 9, 27);
    ctx.lineTo(x, 33);
    ctx.fill();
  }

  ctx.fillStyle = '#fffbea';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText('↻', 82, 27);
  ctx.beginPath();
  ctx.moveTo(26, 24);
  ctx.lineTo(31, 24);
  ctx.lineTo(37, 18);
  ctx.lineTo(37, 36);
  ctx.lineTo(31, 30);
  ctx.lineTo(26, 30);
  ctx.fill();
  ctx.strokeStyle = '#fffbea';
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (muted) {
    ctx.moveTo(40, 24);
    ctx.lineTo(47, 31);
    ctx.moveTo(47, 24);
    ctx.lineTo(40, 31);
  } else {
    for (const r of [6, 10]) {
      ctx.moveTo(36 + r * Math.cos(0.8), 27 - r * Math.sin(0.8));
      ctx.arc(36, 27, r, -0.8, 0.8);
    }
  }
  ctx.stroke();
}

function drawBoard(ctx: CanvasRenderingContext2D, state: SimState, nowSec: number): void {
  // Board outer shadow
  ctx.save();
  ctx.shadowColor = 'rgba(72, 42, 18, 0.24)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 6;
  roundRect(ctx, LAYOUT.boardX, LAYOUT.boardY, LAYOUT.boardW, LAYOUT.boardH, 16);
  ctx.fillStyle = '#ece2d6';
  ctx.fill();
  ctx.restore();

  // Inner frame stroke
  roundRect(ctx, LAYOUT.boardX, LAYOUT.boardY, LAYOUT.boardW, LAYOUT.boardH, 16);
  ctx.strokeStyle = '#c9b7a2';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Inner subtle grid mat
  roundRect(ctx, LAYOUT.boardX + 6, LAYOUT.boardY + 6, LAYOUT.boardW - 12, LAYOUT.boardH - 12, 12);
  ctx.fillStyle = '#e5dacd';
  ctx.fill();

  const hover = state.hoverColumn === null ? null : state.columns[state.hoverColumn][0];
  const highlighted = new Set<ColorId>();
  if (hover) {
    highlighted.add(hover.color);
    if (hover.linkId) {
      for (const col of state.columns) {
        if (col[0]?.linkId === hover.linkId) highlighted.add(col[0].color);
      }
    }
  }

  const sample = getCellCenter(state, 0, 0);
  const cs = sample.cellSize;
  const pulse = 0.5 + 0.5 * Math.sin(nowSec * 8);

  for (let r = 0; r < state.rows; r++) {
    for (let c = 0; c < state.cols; c++) {
      const cell = state.grid[r][c];
      if (!cell.color) continue;
      if (cell.state !== 'present' && cell.state !== 'claimed') continue;

      const x = sample.originX + c * cs;
      const y = sample.originY + r * cs;
      const style = COLOR_PALETTE[cell.color];
      const pad = 0.42;

      const size = cs - 2 * pad;
      ctx.fillStyle = 'rgba(66,31,34,.22)';
      roundRect(ctx, x + 1, y + 2, size, size, 3);
      ctx.fill();
      ctx.fillStyle = style.dark;
      roundRect(ctx, x + pad, y + pad, size, size, 2.6);
      ctx.fill();
      const face = ctx.createLinearGradient(x, y, x + cs * 0.32, y + cs);
      face.addColorStop(0, style.light);
      face.addColorStop(0.58, style.fill);
      face.addColorStop(1, style.fill);
      ctx.fillStyle = face;
      roundRect(ctx, x + pad, y + pad, size - 0.5, size - 2, 2.5);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.45)';
      roundRect(ctx, x + 2, y + 1.6, size * 0.42, 1.5, 0.75);
      ctx.fill();

      // Subtle highlight for matching hovered column color when exposed
      if (highlighted.has(cell.color) && cell.exposed && cell.state === 'present') {
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.45 + pulse * 0.5})`;
        ctx.lineWidth = 1.6;
        roundRect(ctx, x + 0.5, y + 0.5, cs - 1, cs - 1, 2.5);
        ctx.stroke();
      }
    }
  }
}

function drawAntHole(ctx: CanvasRenderingContext2D, state: SimState): void {
  const scale = 1 + state.holePulse * 0.16;
  ctx.save();
  ctx.translate(LAYOUT.holeX, LAYOUT.holeY);
  ctx.scale(scale, scale * 0.78);

  // Outer rim
  const rim = ctx.createRadialGradient(0, 2, 6, 0, 0, LAYOUT.holeR + 6);
  rim.addColorStop(0, '#2a180d');
  rim.addColorStop(0.68, '#5c3c24');
  rim.addColorStop(1, 'rgba(223, 192, 159, 0)');
  ctx.fillStyle = rim;
  ctx.beginPath();
  ctx.arc(0, 0, LAYOUT.holeR + 6, 0, Math.PI * 2);
  ctx.fill();

  // Deep hole interior
  const inner = ctx.createRadialGradient(0, -3, 2, 0, 2, LAYOUT.holeR);
  inner.addColorStop(0, '#5a3a22');
  inner.addColorStop(0.45, '#2b190e');
  inner.addColorStop(1, '#120905');
  ctx.fillStyle = inner;
  ctx.beginPath();
  ctx.arc(0, 0, LAYOUT.holeR, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawJarCard(
  ctx: CanvasRenderingContext2D,
  jar: AntJar,
  x: number,
  y: number,
  w: number,
  h: number,
  alpha: number,
  openLid: boolean,
  stalled: boolean,
  nowSec: number,
): void {
  const style = COLOR_PALETTE[jar.color];
  ctx.save();
  ctx.globalAlpha = alpha;

  // Jar neck when in staging slot
  if (openLid) {
    const neckW = w * 0.52;
    const neckX = x + (w - neckW) / 2;
    roundRect(ctx, neckX, y - 6, neckW, 10, 4);
    ctx.fillStyle = style.dark;
    ctx.fill();
    roundRect(ctx, neckX + 3, y - 5, neckW - 6, 6, 3);
    ctx.fillStyle = '#1f1713';
    ctx.fill();
  }

  // Drop shadow
  ctx.fillStyle = 'rgba(72, 42, 18, 0.24)';
  roundRect(ctx, x, y + 3, w, h, 12);
  ctx.fill();

  // Jar body dark rim
  roundRect(ctx, x, y, w, h, 12);
  ctx.fillStyle = style.dark;
  ctx.fill();

  // Main face
  roundRect(ctx, x + 2, y + 2, w - 4, h - 6, 10);
  const face = ctx.createLinearGradient(x, y, x, y + h);
  face.addColorStop(0, style.light);
  face.addColorStop(0.48, style.fill);
  face.addColorStop(0.88, style.fill);
  face.addColorStop(1, style.dark);
  ctx.fillStyle = face;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.46)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Gloss highlight
  roundRect(ctx, x + 6, y + 4, w - 12, Math.max(6, h * 0.22), 5);
  ctx.fillStyle = style.light;
  ctx.globalAlpha = alpha * 0.55;
  ctx.fill();
  ctx.globalAlpha = alpha;

  if (jar.count === 0) {
    ctx.restore();
    return;
  }

  // Remaining count badge
  ctx.fillStyle = style.text;
  ctx.font = `800 ${openLid ? 20 : 21}px -apple-system, BlinkMacSystemFont, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 3;
  ctx.strokeStyle = style.text === '#ffffff' ? style.dark : style.light;
  ctx.strokeText(String(jar.count), x + w / 2, y + h / 2 - 1);
  ctx.fillText(String(jar.count), x + w / 2, y + h / 2 - 1);

  // Subtle progress bar at bottom of active jar
  if (openLid && jar.maxCount > 0) {
    const bw = w - 14;
    const bx = x + 7;
    const by = y + h - 10;
    roundRect(ctx, bx, by, bw, 4, 2);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fill();
    const frac = Math.max(0, jar.count / jar.maxCount);
    if (frac > 0) {
      roundRect(ctx, bx, by, bw * frac, 4, 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }
  }

  // Stalled indicator dot
  if (stalled) {
    const blink = 0.55 + 0.45 * Math.sin(nowSec * 7);
    ctx.fillStyle = `rgba(251, 191, 36, ${blink})`;
    ctx.beginPath();
    ctx.arc(x + w - 9, y + 9, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  ctx.restore();
}

function drawLink(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  x2: number,
  y2: number,
  a: ColorId,
  b: ColorId,
): void {
  ctx.save();
  ctx.lineCap = 'round';
  for (const [dy, width, tone] of [
    [2, 12, 'dark'],
    [0, 10, 'fill'],
    [-2, 3, 'light'],
  ] as const) {
    const grad = ctx.createLinearGradient(x, y, x2, y2);
    grad.addColorStop(0.49, COLOR_PALETTE[a][tone]);
    grad.addColorStop(0.51, COLOR_PALETTE[b][tone]);
    ctx.strokeStyle = grad;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y + dy);
    ctx.lineTo(x2, y2 + dy);
    ctx.stroke();
  }
  ctx.restore();
}

function drawStagingSlots(ctx: CanvasRenderingContext2D, state: SimState, nowSec: number): void {
  const rects = state.slots.map((slot, i) => {
    const r = getSlotRect(i, state.maxSlots);
    roundRect(ctx, r.x, r.y + 3, r.w, r.h, 12);
    ctx.fillStyle = '#ae8667';
    ctx.fill();
    roundRect(ctx, r.x, r.y, r.w, r.h, 12);
    ctx.fillStyle = slot.flashTimer > 0 ? '#dcfce7' : '#fffaf3';
    ctx.fill();
    ctx.strokeStyle = state.status === 'stalled' ? '#f59e0b' : '#eadac8';
    ctx.lineWidth = 2;
    ctx.stroke();
    const shake = slot.shakeTimer > 0 ? Math.sin(slot.shakeTimer * 52) * 4 : 0;
    return { ...r, x: state.slotVisualX[i] + shake };
  });

  state.slots.forEach(({ jar }, i) => {
    const right = state.slots[i + 1]?.jar;
    if (!jar?.linkId || right?.linkId !== jar.linkId) return;
    const r = rects[i],
      next = rects[i + 1];
    drawLink(ctx, r.x + r.w / 2, r.cy, next.x + next.w / 2, next.cy, jar.color, right.color);
  });
  state.slots.forEach(({ jar, stalled, flashTimer }, i) => {
    if (!jar) return;
    const r = rects[i];
    const scale = 1 - 0.6 * Math.pow(flashTimer / 0.25, 3);
    ctx.save();
    ctx.translate(r.x + r.w / 2, r.cy);
    ctx.scale(scale, scale);
    drawJarCard(ctx, jar, 2 - r.w / 2, 3 - r.h / 2, r.w - 4, r.h - 6, 1, true, stalled, nowSec);
    ctx.restore();
  });
  for (const fx of state.slotClearFxs) {
    ctx.save();
    const t = fx.life / fx.maxLife;
    ctx.globalAlpha = t;
    ctx.lineWidth = t * 4;
    ctx.strokeStyle = COLOR_PALETTE[fx.color].fill;
    const d = (1 - t) * 9;
    roundRect(ctx, fx.x - d, fx.y - d, fx.w + d * 2, fx.h + d * 2, 14);
    ctx.stroke();
    ctx.restore();
  }
}

function drawSupplyQueues(ctx: CanvasRenderingContext2D, state: SimState, nowSec: number): void {
  const visibleRows = 3;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, LAYOUT.queueTopY - 9, LAYOUT.worldW, 184);
  ctx.clip();
  for (let c = 0; c < state.columns.length - 1; c++) {
    for (const [r, jar] of state.columns[c].entries()) {
      if (!jar.linkId) continue;
      const next = state.columns[c + 1];
      const k = next.findIndex((j) => j.linkId === jar.linkId);
      if (k < 0) continue;
      const a = visualQueueRect(state, c, r);
      const b = visualQueueRect(state, c + 1, k);
      drawLink(ctx, a.cx, a.cy, b.cx, b.cy, jar.color, next[k].color);
    }
  }

  for (let r = visibleRows - 1; r >= 0; r--) {
    for (let c = 0; c < state.columns.length; c++) {
      const jar = state.columns[c][r];
      if (!jar) continue;
      const rect = visualQueueRect(state, c, r);
      const { y, hovered } = rect;
      const locked =
        jar.linkId &&
        r === 0 &&
        !state.columns.some((col, i) => i !== c && col[0]?.linkId === jar.linkId);
      const alpha = hovered ? 1 : locked ? 0.8 : r === 0 ? 1 : r === 1 ? 0.68 : 0.46;
      drawJarCard(ctx, jar, rect.x, y, rect.w, rect.h, alpha, false, false, nowSec);
      const extra = state.columns[c].length - visibleRows;
      if (r === visibleRows - 1 && extra > 0) {
        ctx.fillStyle = '#73452e';
        roundRect(ctx, rect.x + rect.w - 22, y + rect.h - 22, 21, 14, 7);
        ctx.fill();
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#fffaf3';
        ctx.fillText(`+${extra}`, rect.x + rect.w - 12, y + rect.h - 15);
      }
      if (jar.linkId) {
        ctx.save();
        ctx.translate(rect.x + rect.w - 9, y + 9);
        ctx.fillStyle = locked ? '#ffcf58' : '#fffdf5';
        ctx.beginPath();
        ctx.arc(0, 0, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#452718';
        if (locked) {
          ctx.strokeStyle = '#452718';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(0, -1, 3, Math.PI, 2 * Math.PI);
          ctx.stroke();
          ctx.fillRect(-4, -1, 8, 6);
        } else {
          ctx.font = '900 14px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('∞', 0, 0);
        }
        ctx.restore();
      }
    }
  }
  ctx.restore();
}

function drawAnt(ctx: CanvasRenderingContext2D, ant: AntAgent, nowSec: number): void {
  const style = COLOR_PALETTE[ant.color];
  ctx.save();
  ctx.translate(ant.x, ant.y);
  const scale =
    ant.phase === 'carrying'
      ? Math.min(1, Math.hypot(ant.x - LAYOUT.holeX, ant.y - LAYOUT.holeY) / 24)
      : Math.min(1, ant.spawnAge / 0.09);
  ctx.scale(scale, scale);
  ctx.rotate(ant.angle);
  const shadow = ctx.createRadialGradient(0, 0, 1, 0, 0, 10);
  shadow.addColorStop(0, 'rgba(54,22,12,.36)');
  shadow.addColorStop(1, 'rgba(54,22,12,0)');
  ctx.save();
  ctx.translate(2 * Math.sin(ant.angle), 2 * Math.cos(ant.angle));
  ctx.scale(1.15, 0.68);
  ctx.fillStyle = shadow;
  ctx.fillRect(-10, -10, 20, 20);
  ctx.restore();

  const legWiggle = Math.sin(ant.legPhase) * 2.2;
  const bodyColor = ant.rainbow
    ? `hsl(${(nowSec * 360 + ant.id * 45) % 360}, 90%, 58%)`
    : style.fill;
  const darkColor = ant.rainbow ? '#1e1b4b' : style.dark;

  // 6 tiny animated legs
  ctx.strokeStyle = darkColor;
  ctx.lineWidth = 1.25;
  for (let i = -1; i <= 1; i++) {
    const ox = i * 3.2;
    const w = i % 2 === 0 ? legWiggle : -legWiggle;
    ctx.beginPath();
    ctx.moveTo(ox, -1);
    ctx.lineTo(ox + w, -6.5);
    ctx.moveTo(ox, 1);
    ctx.lineTo(ox - w, 6.5);
    ctx.stroke();
  }

  // Abdomen, thorax, head
  ctx.fillStyle = bodyColor;
  ctx.strokeStyle = darkColor;
  ctx.lineWidth = 1;

  // Abdomen
  ctx.beginPath();
  ctx.ellipse(-5, 0, 3.6, 2.7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Thorax
  ctx.beginPath();
  ctx.ellipse(0, 0, 2.5, 2.1, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Head
  ctx.beginPath();
  ctx.ellipse(4.4, 0, 2.4, 2.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = 'rgba(255,255,255,.72)';
  ctx.beginPath();
  ctx.ellipse(-5.7, -1, 1.7, 0.75, -0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(4.3, -1.6, 1.2, 1.2);
  ctx.fillRect(4.3, 0.4, 1.2, 1.2);

  // Antennae
  ctx.beginPath();
  ctx.moveTo(6.2, -1);
  ctx.lineTo(8.8, -3.2);
  ctx.moveTo(6.2, 1);
  ctx.lineTo(8.8, 3.2);
  ctx.stroke();

  // Carried pixel block on top of ant's head!
  if (ant.phase === 'carrying') {
    ctx.fillStyle = style.dark;
    roundRect(ctx, 2.5, -5.5, 10, 11, 2);
    ctx.fill();
    ctx.fillStyle = style.fill;
    roundRect(ctx, 3.2, -4.8, 8.6, 8.8, 1.5);
    ctx.fill();
    ctx.fillStyle = style.light;
    ctx.fillRect(4.2, -3.8, 6.4, 2);
  }

  ctx.restore();
}

function drawPowerupBar(ctx: CanvasRenderingContext2D, state: SimState, nowSec: number): void {
  woodPanel(ctx, { x: -4, y: 692, w: LAYOUT.worldW + 8, h: 72 }, 8);

  const pulse = 0.5 + 0.5 * Math.sin(nowSec * 7);

  for (const btn of POWERUP_BUTTONS) {
    const count =
      btn.kind === 'powerup_expand'
        ? state.powerups.expandSlot
        : btn.kind === 'powerup_shuffle'
          ? state.powerups.shuffle
          : state.powerups.rainbow;

    const usable = count > 0 && (btn.kind !== 'powerup_expand' || state.maxSlots < 6);

    const highlightUrgent =
      state.status === 'stalled' &&
      usable &&
      (btn.kind === 'powerup_expand' || btn.kind === 'powerup_rainbow');

    ctx.save();
    if (highlightUrgent) {
      ctx.strokeStyle = `rgba(250, 204, 21, ${0.5 + pulse * 0.5})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(btn.cx, btn.cy, btn.r + 5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Circle button
    ctx.beginPath();
    ctx.arc(btn.cx, btn.cy, btn.r, 0, Math.PI * 2);
    ctx.fillStyle = usable ? '#fffdf8' : 'rgba(226, 232, 240, 0.45)';
    ctx.fill();
    ctx.strokeStyle =
      btn.kind === 'powerup_expand'
        ? '#22c55e'
        : btn.kind === 'powerup_shuffle'
          ? '#f59e0b'
          : '#ec4899';
    ctx.lineWidth = 3.2;
    ctx.stroke();

    ctx.save();
    ctx.translate(btn.cx, btn.cy);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (!usable) ctx.globalAlpha = 0.35;
    if (btn.kind === 'powerup_expand') {
      ctx.strokeStyle = '#30b745';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(-10, 0);
      ctx.lineTo(10, 0);
      ctx.moveTo(0, -10);
      ctx.lineTo(0, 10);
      ctx.stroke();
    } else if (btn.kind === 'powerup_shuffle') {
      ctx.strokeStyle = '#e48718';
      ctx.lineWidth = 3.5;
      for (const sign of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(-12, -7 * sign);
        ctx.bezierCurveTo(0, -7 * sign, -3, 7 * sign, 11, 7 * sign);
        ctx.lineTo(7, 3 * sign);
        ctx.moveTo(11, 7 * sign);
        ctx.lineTo(7, 11 * sign);
        ctx.stroke();
      }
    } else {
      ctx.lineWidth = 4;
      ['#fe5379', '#ffb91c', '#1ac78c', '#7760fa'].forEach((color, i) => {
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.arc(0, 6, 15 - i * 3.7, Math.PI, Math.PI * 2);
        ctx.stroke();
      });
    }
    ctx.restore();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Charge badge
    ctx.beginPath();
    ctx.arc(btn.cx + 19, btn.cy - 18, 10, 0, Math.PI * 2);
    ctx.fillStyle = usable ? '#22c55e' : '#64748b';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 11px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(String(count), btn.cx + 19, btn.cy - 17.5);

    // Label below
    ctx.fillStyle = '#f8fafc';
    ctx.font =
      '700 11px -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans CJK SC", sans-serif';
    ctx.fillText(btn.label, btn.cx, btn.cy + btn.r + 8);
    ctx.restore();
  }
}

function drawParticlesAndText(ctx: CanvasRenderingContext2D, state: SimState): void {
  for (const p of state.particles) {
    const a = Math.max(0, p.life / p.maxLife);
    ctx.globalAlpha = a;
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;

  for (const ft of state.floatingTexts) {
    const a = Math.max(0, ft.life / ft.maxLife);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.font =
      '800 14px -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans CJK SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.75)';
    ctx.strokeText(ft.text, ft.x, ft.y);
    ctx.fillStyle = ft.color;
    ctx.fillText(ft.text, ft.x, ft.y);
    ctx.restore();
  }

  const stuck = state.status === 'stalled';
  if (state.toastTimer > 0 || stuck) {
    const message =
      state.toastTimer > 0
        ? state.toastText
        : state.powerups.rainbow && state.powerups.expandSlot
          ? '暂无可用组合 · 请扩容或使用彩虹工蚁'
          : state.powerups.rainbow
            ? '暂无可用组合 · 请使用彩虹工蚁'
            : '暂无可用组合 · 请扩容';
    const alpha = stuck ? 1 : Math.min(1, state.toastTimer * 2);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font =
      '700 12px -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans CJK SC", sans-serif';
    const textW = ctx.measureText(message).width;
    const pillW = Math.min(LAYOUT.worldW - 32, textW + 28);
    const pillX = (LAYOUT.worldW - pillW) / 2;
    const pillY = LAYOUT.boardY + LAYOUT.boardH - 36;

    roundRect(ctx, pillX, pillY, pillW, 28, 14);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
    ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(message, LAYOUT.worldW / 2, pillY + 14.5);
    ctx.restore();
  }
}

export function renderGame(
  ctx: CanvasRenderingContext2D,
  state: SimState,
  muted: boolean,
  nowSec: number,
): void {
  drawWoodBackground(ctx);
  drawTopBar(ctx, state, muted);
  drawBoard(ctx, state, nowSec);
  drawAntHole(ctx, state);
  drawStagingSlots(ctx, state, nowSec);
  drawSupplyQueues(ctx, state, nowSec);

  for (const ant of state.ants) {
    drawAnt(ctx, ant, nowSec);
  }

  drawPowerupBar(ctx, state, nowSec);
  drawParticlesAndText(ctx, state);
}
