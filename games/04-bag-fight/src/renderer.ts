import {
  ITEM_DEFS,
  TIER_COLORS,
  getItemCooldown,
  getItemFootprint,
  getItemPower,
  getItemSellValue,
} from './items';
import {
  GRID_COLS,
  GRID_ROWS,
  canPlaceAt,
  computeSynergies,
  findMergeTarget,
  getExpandableCells,
} from './sim';
import type { EnemyEntity, GameState, GridItem, ItemDefId, Rotation, SynergyLink } from './types';
import { WAVE_CONFIGS } from './waves';

export const LOGICAL_W = 420;
export const LOGICAL_H = 760;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const LAYOUT = {
  hud: { x: 0, y: 0, w: LOGICAL_W, h: 44 },
  arena: { x: 0, y: 44, w: LOGICAL_W, h: 174 },
  infoStrip: { x: 14, y: 222, w: LOGICAL_W - 28, h: 24 },
  bagFrame: { x: 26, y: 250, w: 368, h: 292 },
  grid: {
    x: 42,
    y: 262,
    cell: 52,
    gap: 4,
  },
  // HUD top-right buttons
  speedBtn: { x: 258, y: 8, w: 46, h: 28 } as Rect,
  pauseBtn: { x: 310, y: 8, w: 32, h: 28 } as Rect,
  muteBtn: { x: 348, y: 8, w: 32, h: 28 } as Rect,
  resetBtn: { x: 384, y: 8, w: 28, h: 28 } as Rect,
  // Action bar buttons (y: 548..588)
  refreshBtn: { x: 14, y: 548, w: 94, h: 40 } as Rect,
  rotateBtn: { x: 114, y: 548, w: 72, h: 40 } as Rect,
  sellBtn: { x: 192, y: 548, w: 76, h: 40 } as Rect,
  fightBtn: { x: 274, y: 548, w: 132, h: 40 } as Rect,
  // Shop cards (y: 596..748)
  shopTray: { x: 14, y: 596, w: LOGICAL_W - 28, h: 152 } as Rect,
};

export function getShopSlotRect(index: number): Rect {
  const gap = 10;
  const cardW = (LAYOUT.shopTray.w - gap * 2) / 3;
  return {
    x: LAYOUT.shopTray.x + index * (cardW + gap),
    y: LAYOUT.shopTray.y,
    w: cardW,
    h: LAYOUT.shopTray.h,
  };
}

export function getShopLockRect(index: number): Rect {
  const card = getShopSlotRect(index);
  return {
    x: card.x + card.w - 30,
    y: card.y + 6,
    w: 24,
    h: 24,
  };
}

export function getCellRect(col: number, row: number): Rect {
  const { x, y, cell, gap } = LAYOUT.grid;
  return {
    x: x + col * (cell + gap),
    y: y + row * (cell + gap),
    w: cell,
    h: cell,
  };
}

export function getItemRect(col: number, row: number, defId: ItemDefId, rotation: Rotation): Rect {
  const { x, y, cell, gap } = LAYOUT.grid;
  const { w, h } = getItemFootprint(defId, rotation);
  return {
    x: x + col * (cell + gap),
    y: y + row * (cell + gap),
    w: w * cell + (w - 1) * gap,
    h: h * cell + (h - 1) * gap,
  };
}

export function pointInRect(px: number, py: number, r: Rect): boolean {
  return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
}

export function screenToGridAnchor(
  px: number,
  py: number,
  defId: ItemDefId,
  rotation: Rotation,
): { col: number; row: number } | null {
  const { x, y, cell, gap } = LAYOUT.grid;
  const step = cell + gap;
  const { w, h } = getItemFootprint(defId, rotation);
  const itemW = w * cell + (w - 1) * gap;
  const itemH = h * cell + (h - 1) * gap;

  const topLeftX = px - itemW / 2;
  const topLeftY = py - itemH / 2;

  const col = Math.round((topLeftX - x) / step);
  const row = Math.round((topLeftY - y) / step);

  if (col < -1 || col >= GRID_COLS + 1 || row < -1 || row >= GRID_ROWS + 1) {
    return null;
  }
  return { col, row };
}

export interface DragState {
  source: 'grid' | 'shop';
  itemId?: string;
  shopIndex?: number;
  defId: ItemDefId;
  tier: number;
  rotation: Rotation;
  pointerX: number;
  pointerY: number;
  moved: boolean;
}

export interface RenderOptions {
  drag: DragState | null;
  selectedItemId: string | null;
  speedMult: 1 | 2;
  paused: boolean;
  muted: boolean;
  bestWave: number;
  nowSec: number;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function drawItemIcon(
  ctx: CanvasRenderingContext2D,
  defId: ItemDefId,
  cx: number,
  cy: number,
  size: number,
  rotation: Rotation = 0,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  if (rotation === 1 && ITEM_DEFS[defId].baseW !== ITEM_DEFS[defId].baseH) {
    ctx.rotate(Math.PI / 2);
  }
  const s = size * 0.48;

  switch (defId) {
    case 'dagger': {
      ctx.rotate(-Math.PI / 4);
      // Blade
      ctx.fillStyle = '#e8f1fa';
      ctx.beginPath();
      ctx.moveTo(0, -s * 1.05);
      ctx.lineTo(s * 0.34, s * 0.15);
      ctx.lineTo(0, s * 0.3);
      ctx.lineTo(-s * 0.34, s * 0.15);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#a4bacf';
      ctx.beginPath();
      ctx.moveTo(0, -s * 1.05);
      ctx.lineTo(s * 0.34, s * 0.15);
      ctx.lineTo(0, s * 0.3);
      ctx.closePath();
      ctx.fill();
      // Guard & hilt
      ctx.fillStyle = '#d49a42';
      ctx.fillRect(-s * 0.45, s * 0.18, s * 0.9, s * 0.18);
      ctx.fillStyle = '#6c4327';
      ctx.fillRect(-s * 0.15, s * 0.36, s * 0.3, s * 0.48);
      break;
    }
    case 'sword': {
      // Tall longsword
      ctx.fillStyle = '#f2f6fa';
      ctx.beginPath();
      ctx.moveTo(0, -s * 1.35);
      ctx.lineTo(s * 0.3, -s * 0.88);
      ctx.lineTo(s * 0.24, s * 0.42);
      ctx.lineTo(-s * 0.24, s * 0.42);
      ctx.lineTo(-s * 0.3, -s * 0.88);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#b9c9d8';
      ctx.fillRect(0, -s * 1.1, s * 0.24, s * 1.52);
      // Crossguard
      ctx.fillStyle = '#f5b942';
      roundRectPath(ctx, -s * 0.62, s * 0.36, s * 1.24, s * 0.24, 3);
      ctx.fill();
      // Grip & pommel
      ctx.fillStyle = '#6e3f23';
      ctx.fillRect(-s * 0.16, s * 0.6, s * 0.32, s * 0.48);
      ctx.fillStyle = '#f5b942';
      ctx.beginPath();
      ctx.arc(0, s * 1.12, s * 0.22, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'bow': {
      // Curved wooden bow + glowing arrow
      ctx.strokeStyle = '#c48342';
      ctx.lineWidth = Math.max(3, s * 0.22);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(-s * 0.15, 0, s * 1.05, -Math.PI * 0.42, Math.PI * 0.42);
      ctx.stroke();
      // Bowstring
      ctx.strokeStyle = '#f3e5cc';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-s * 0.15 + Math.cos(-Math.PI * 0.42) * s * 1.05, Math.sin(-Math.PI * 0.42) * s * 1.05);
      ctx.lineTo(-s * 0.38, 0);
      ctx.lineTo(-s * 0.15 + Math.cos(Math.PI * 0.42) * s * 1.05, Math.sin(Math.PI * 0.42) * s * 1.05);
      ctx.stroke();
      // Arrow
      ctx.strokeStyle = '#9be87c';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-s * 0.42, 0);
      ctx.lineTo(s * 0.95, 0);
      ctx.stroke();
      ctx.fillStyle = '#c8ffae';
      ctx.beginPath();
      ctx.moveTo(s * 1.12, 0);
      ctx.lineTo(s * 0.72, -s * 0.24);
      ctx.lineTo(s * 0.72, s * 0.24);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'frost': {
      // Staff shaft
      ctx.strokeStyle = '#8b5e3c';
      ctx.lineWidth = Math.max(3.5, s * 0.24);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.55);
      ctx.lineTo(0, s * 1.25);
      ctx.stroke();
      // Ice crystal orb
      ctx.fillStyle = '#5ad2f4';
      ctx.beginPath();
      ctx.moveTo(0, -s * 1.32);
      ctx.lineTo(s * 0.52, -s * 0.72);
      ctx.lineTo(0, -s * 0.2);
      ctx.lineTo(-s * 0.52, -s * 0.72);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#d9f8ff';
      ctx.beginPath();
      ctx.moveTo(0, -s * 1.12);
      ctx.lineTo(s * 0.22, -s * 0.72);
      ctx.lineTo(0, -s * 0.42);
      ctx.lineTo(-s * 0.22, -s * 0.72);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'shield': {
      // Wide oak & steel heater shield
      ctx.fillStyle = '#5a3a22';
      ctx.strokeStyle = '#8ec5ff';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-s * 1.05, -s * 0.55);
      ctx.lineTo(s * 1.05, -s * 0.55);
      ctx.lineTo(s * 0.9, s * 0.35);
      ctx.lineTo(0, s * 0.78);
      ctx.lineTo(-s * 0.9, s * 0.35);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Center boss emblem
      ctx.fillStyle = '#9fd0ff';
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-s * 0.08, -s * 0.08, s * 0.1, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'blunderbuss': {
      // Stock
      ctx.fillStyle = '#8c4c27';
      roundRectPath(ctx, -s * 1.18, s * 0.02, s * 0.9, s * 0.42, 4);
      ctx.fill();
      // Barrel + flared muzzle
      ctx.fillStyle = '#5e6670';
      ctx.fillRect(-s * 0.45, -s * 0.24, s * 1.25, s * 0.38);
      ctx.fillStyle = '#d49a42';
      ctx.beginPath();
      ctx.moveTo(s * 0.7, -s * 0.26);
      ctx.lineTo(s * 1.2, -s * 0.48);
      ctx.lineTo(s * 1.2, s * 0.36);
      ctx.lineTo(s * 0.7, s * 0.16);
      ctx.closePath();
      ctx.fill();
      // Spark accent
      ctx.fillStyle = '#ff9248';
      ctx.beginPath();
      ctx.arc(s * 1.04, -s * 0.06, s * 0.16, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'haste': {
      // Emerald lightning gem
      ctx.fillStyle = '#2ecc84';
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.98);
      ctx.lineTo(s * 0.78, 0);
      ctx.lineTo(0, s * 0.98);
      ctx.lineTo(-s * 0.78, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#b4ffe0';
      ctx.beginPath();
      ctx.moveTo(s * 0.12, -s * 0.56);
      ctx.lineTo(-s * 0.26, s * 0.04);
      ctx.lineTo(s * 0.06, s * 0.04);
      ctx.lineTo(-s * 0.14, s * 0.56);
      ctx.lineTo(s * 0.32, -s * 0.08);
      ctx.lineTo(0, -s * 0.08);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'forge': {
      // Fiery rune stone
      ctx.fillStyle = '#5c3b28';
      ctx.strokeStyle = '#ff9f43';
      ctx.lineWidth = 2.4;
      roundRectPath(ctx, -s * 0.76, -s * 0.84, s * 1.52, s * 1.68, 6);
      ctx.fill();
      ctx.stroke();
      // Flame glyph
      ctx.fillStyle = '#ffb84d';
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.58);
      ctx.quadraticCurveTo(s * 0.55, 0, 0, s * 0.58);
      ctx.quadraticCurveTo(-s * 0.55, 0, 0, -s * 0.58);
      ctx.fill();
      ctx.fillStyle = '#fff3b0';
      ctx.beginPath();
      ctx.arc(0, s * 0.1, s * 0.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'armor': {
      // Blue fortress rune
      ctx.fillStyle = '#2d4563';
      ctx.strokeStyle = '#73b3ff';
      ctx.lineWidth = 2.4;
      roundRectPath(ctx, -s * 0.76, -s * 0.84, s * 1.52, s * 1.68, 6);
      ctx.fill();
      ctx.stroke();
      // Shield chevron
      ctx.fillStyle = '#9fd0ff';
      ctx.beginPath();
      ctx.moveTo(-s * 0.44, -s * 0.35);
      ctx.lineTo(s * 0.44, -s * 0.35);
      ctx.lineTo(s * 0.36, s * 0.2);
      ctx.lineTo(0, s * 0.52);
      ctx.lineTo(-s * 0.36, s * 0.2);
      ctx.closePath();
      ctx.fill();
      break;
    }
  }

  ctx.restore();
}

export function renderGame(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  opts: RenderOptions,
): void {
  ctx.clearRect(0, 0, LOGICAL_W, LOGICAL_H);

  // Base warm background
  const bgGrad = ctx.createLinearGradient(0, 0, 0, LOGICAL_H);
  bgGrad.addColorStop(0, '#221712');
  bgGrad.addColorStop(0.32, '#1d140f');
  bgGrad.addColorStop(1, '#140e0a');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

  drawArena(ctx, state, opts);
  drawHud(ctx, state, opts);
  drawInfoStrip(ctx, state, opts);
  drawBackpack(ctx, state, opts);
  drawActionBar(ctx, state, opts);
  drawShopTray(ctx, state, opts);

  if (opts.drag) {
    drawDraggedItem(ctx, state, opts.drag);
  }

  if (opts.paused && (state.phase === 'battle' || state.phase === 'prep')) {
    ctx.fillStyle = 'rgba(10, 7, 5, 0.55)';
    ctx.fillRect(0, LAYOUT.hud.h, LOGICAL_W, LOGICAL_H - LAYOUT.hud.h);
    ctx.fillStyle = '#ffe08a';
    ctx.font = 'bold 28px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('已暂停 PAUSED', LOGICAL_W / 2, LOGICAL_H / 2 - 10);
    ctx.fillStyle = '#d4c0ab';
    ctx.font = '14px sans-serif';
    ctx.fillText('点击右上角继续按钮恢复', LOGICAL_W / 2, LOGICAL_H / 2 + 20);
  }
}

function drawHud(ctx: CanvasRenderingContext2D, state: GameState, opts: RenderOptions): void {
  const { h } = LAYOUT.hud;
  ctx.fillStyle = '#261a12';
  ctx.fillRect(0, 0, LOGICAL_W, h);
  ctx.fillStyle = 'rgba(245, 185, 66, 0.25)';
  ctx.fillRect(0, h - 1, LOGICAL_W, 1);

  // Wave pill
  roundRectPath(ctx, 10, 8, 98, 28, 8);
  ctx.fillStyle = '#3a2719';
  ctx.fill();
  ctx.strokeStyle = '#8b6138';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = '#ffe08a';
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`WAVE ${state.wave}/${state.maxWaves}`, 59, 22);

  // Gold pill
  roundRectPath(ctx, 114, 8, 72, 28, 8);
  ctx.fillStyle = '#3a2719';
  ctx.fill();
  ctx.strokeStyle = '#d99b38';
  ctx.stroke();

  ctx.fillStyle = '#ffd152';
  ctx.beginPath();
  ctx.arc(129, 22, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff1be';
  ctx.font = 'bold 14px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`${state.gold}`, 140, 22.5);

  // Best badge
  ctx.fillStyle = '#a89077';
  ctx.font = '11px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`最高W${opts.bestWave}`, 194, 22.5);

  // Speed toggle
  drawHudBtn(ctx, LAYOUT.speedBtn, `${opts.speedMult}x`, opts.speedMult === 2);
  drawHudBtn(ctx, LAYOUT.pauseBtn, opts.paused ? '▶' : '⏸', opts.paused);
  drawHudBtn(ctx, LAYOUT.muteBtn, opts.muted ? '🔇' : '🔊', opts.muted);
  drawHudBtn(ctx, LAYOUT.resetBtn, '↺', false);
}

function drawHudBtn(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  label: string,
  active: boolean,
): void {
  roundRectPath(ctx, rect.x, rect.y, rect.w, rect.h, 7);
  ctx.fillStyle = active ? '#63431e' : '#332318';
  ctx.fill();
  ctx.strokeStyle = active ? '#f5b942' : '#6c4d32';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = active ? '#ffe494' : '#e6d3be';
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, rect.x + rect.w / 2, rect.y + rect.h / 2 + 0.5);
}

function drawArena(ctx: CanvasRenderingContext2D, state: GameState, opts: RenderOptions): void {
  const { y, w, h } = LAYOUT.arena;

  // Sky gradient
  const sky = ctx.createLinearGradient(0, y, 0, y + h);
  sky.addColorStop(0, '#2a2236');
  sky.addColorStop(0.58, '#46313a');
  sky.addColorStop(1, '#34271e');
  ctx.fillStyle = sky;
  ctx.fillRect(0, y, w, h);

  // Distant castle battlements
  ctx.fillStyle = '#241b2b';
  for (let bx = 0; bx < w; bx += 28) {
    ctx.fillRect(bx, y + 66, 16, 14);
  }
  ctx.fillRect(0, y + 76, w, 34);

  // Arena floor
  const floorY = y + 102;
  const floorGrad = ctx.createLinearGradient(0, floorY, 0, y + h);
  floorGrad.addColorStop(0, '#4c3a2b');
  floorGrad.addColorStop(1, '#2f2218');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, floorY, w, y + h - floorY);

  // Floor perspective lines
  ctx.strokeStyle = 'rgba(255, 224, 178, 0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, floorY + 20);
  ctx.lineTo(w, floorY + 20);
  ctx.moveTo(0, floorY + 42);
  ctx.lineTo(w, floorY + 42);
  ctx.stroke();

  // Left fortress gate pillar
  ctx.fillStyle = '#3b2d24';
  ctx.fillRect(0, y + 36, 36, h - 36);
  ctx.fillStyle = '#5c4636';
  ctx.fillRect(32, y + 36, 6, h - 36);
  // Torch flicker
  const flicker = 0.85 + Math.sin(opts.nowSec * 14) * 0.15;
  ctx.fillStyle = `rgba(255, 165, 58, ${0.35 * flicker})`;
  ctx.beginPath();
  ctx.arc(24, y + 78, 16 * flicker, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffcf5c';
  ctx.beginPath();
  ctx.arc(24, y + 78, 5, 0, Math.PI * 2);
  ctx.fill();

  // Wave title banner
  const waveCfg = WAVE_CONFIGS[Math.max(0, Math.min(WAVE_CONFIGS.length - 1, state.wave - 1))];
  ctx.fillStyle = 'rgba(20, 14, 10, 0.52)';
  roundRectPath(ctx, w / 2 - 96, y + 6, 192, 22, 11);
  ctx.fill();
  ctx.fillStyle = state.wave === 5 || state.wave === 10 ? '#ffd152' : '#ebd9c3';
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`第 ${state.wave} 波 · ${waveCfg.title}`, w / 2, y + 17);

  // Draw Hero
  drawHero(ctx, state, opts.nowSec);

  // Draw Enemies sorted by Y depth
  const sortedEnemies = state.enemies.slice().sort((a, b) => a.y - b.y);
  for (const enemy of sortedEnemies) {
    drawEnemy(ctx, enemy);
  }

  // Draw Slash effects
  for (const s of state.slashes) {
    const t = s.life / s.maxLife;
    ctx.save();
    ctx.globalAlpha = t;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 5 * t;
    ctx.beginPath();
    ctx.arc(s.x - 10, s.y, s.radius, -Math.PI * 0.45, Math.PI * 0.45);
    ctx.stroke();
    ctx.restore();
  }

  // Draw Projectiles
  for (const p of state.projectiles) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.atan2(p.vy, p.vx));
    if (p.kind === 'arrow') {
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-10, 0);
      ctx.lineTo(8, 0);
      ctx.stroke();
      ctx.fillStyle = '#fff5cc';
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(5, -3.5);
      ctx.lineTo(5, 3.5);
      ctx.closePath();
      ctx.fill();
    } else if (p.kind === 'dagger') {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(-4, -3);
      ctx.lineTo(-7, 0);
      ctx.lineTo(-4, 3);
      ctx.closePath();
      ctx.fill();
    } else if (p.kind === 'frost') {
      ctx.fillStyle = 'rgba(90, 210, 244, 0.35)';
      ctx.beginPath();
      ctx.arc(0, 0, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d4f8ff';
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Draw Particles
  for (const pt of state.particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Draw Floating Damage / Block Text
  for (const ft of state.floatingTexts) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, (ft.life / ft.maxLife) * 1.4);
    ctx.font = `bold ${Math.round(13 * ft.scale)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    ctx.lineWidth = 3;
    ctx.strokeText(ft.text, ft.x, ft.y);
    ctx.fillStyle = ft.color;
    ctx.fillText(ft.text, ft.x, ft.y);
    ctx.restore();
  }

  // Boss HP Bar if a boss is alive
  const boss = state.enemies.find((e) => e.isBoss && e.hp > 0);
  if (boss) {
    const bw = 240;
    const bx = (w - bw) / 2;
    const by = y + 32;
    ctx.fillStyle = 'rgba(15, 10, 8, 0.78)';
    roundRectPath(ctx, bx, by, bw, 14, 7);
    ctx.fill();
    ctx.fillStyle = '#e54b4b';
    roundRectPath(ctx, bx + 2, by + 2, Math.max(0, (bw - 4) * (boss.hp / boss.maxHp)), 10, 5);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${boss.name}  ${boss.hp}/${boss.maxHp}`, w / 2, by + 7.5);
  }
}

function drawHero(ctx: CanvasRenderingContext2D, state: GameState, nowSec: number): void {
  const { x, y, hp, maxHp, shield, hitFlash, attackAnim } = state.hero;
  const bob = Math.sin(nowSec * 4.5) * 1.8;
  const lunge = attackAnim > 0 ? Math.sin((attackAnim / 0.22) * Math.PI) * 8 : 0;

  ctx.save();
  ctx.translate(x + lunge, y + bob);

  // Shadow
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(0, 22 - bob, 18, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  // Red cape
  ctx.fillStyle = '#b93434';
  ctx.beginPath();
  ctx.moveTo(-6, -8);
  ctx.lineTo(-22, 16);
  ctx.lineTo(-6, 14);
  ctx.closePath();
  ctx.fill();

  // Body armor
  ctx.fillStyle = hitFlash > 0 ? '#ffffff' : '#6c8299';
  roundRectPath(ctx, -11, -8, 22, 24, 6);
  ctx.fill();
  ctx.fillStyle = '#d49a42';
  ctx.fillRect(-11, 2, 22, 4);

  // Helmet
  ctx.fillStyle = hitFlash > 0 ? '#ffffff' : '#96adc2';
  ctx.beginPath();
  ctx.arc(0, -14, 11, 0, Math.PI * 2);
  ctx.fill();
  // Visor
  ctx.fillStyle = '#1d252e';
  ctx.fillRect(1, -16, 9, 4);
  // Plume
  ctx.fillStyle = '#e84a4a';
  ctx.beginPath();
  ctx.ellipse(-4, -25, 7, 3.5, -0.3, 0, Math.PI * 2);
  ctx.fill();

  // Hero weapon hand
  ctx.strokeStyle = '#f2f6fa';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(10, 0);
  ctx.lineTo(22, -10);
  ctx.stroke();

  // Shield aura
  if (shield > 0) {
    ctx.strokeStyle = 'rgba(110, 193, 255, 0.8)';
    ctx.fillStyle = 'rgba(110, 193, 255, 0.14)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(2, 0, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();

  // Hero HP + Shield Bar
  const barW = 74;
  const bx = x - barW / 2;
  const by = y + 28;
  ctx.fillStyle = 'rgba(0,0,0,0.68)';
  roundRectPath(ctx, bx, by, barW, 10, 5);
  ctx.fill();
  ctx.fillStyle = '#4ad67f';
  roundRectPath(ctx, bx + 1.5, by + 1.5, Math.max(0, (barW - 3) * (hp / maxHp)), 7, 3.5);
  ctx.fill();

  if (shield > 0) {
    const sw = Math.min(barW - 3, (barW - 3) * (shield / maxHp));
    ctx.fillStyle = '#6ec1ff';
    ctx.fillRect(bx + 1.5, by - 4, sw, 3);
  }

  ctx.fillStyle = '#fff';
  ctx.font = 'bold 9px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(shield > 0 ? `${hp} (+${shield})` : `${hp}/${maxHp}`, x, by + 5.5);
}

function drawEnemy(ctx: CanvasRenderingContext2D, e: EnemyEntity): void {
  const bob = Math.abs(Math.sin(e.walkPhase)) * 3;
  ctx.save();
  ctx.translate(e.x, e.y - bob);

  // Ground shadow
  ctx.fillStyle = 'rgba(0,0,0,0.34)';
  ctx.beginPath();
  ctx.ellipse(0, e.radius + bob, e.radius * 0.9, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  const flash = e.hitFlash > 0;
  const chilled = e.chillTimer > 0;

  let bodyColor = '#66a84f';
  if (e.kind === 'orc') bodyColor = '#4c7d3c';
  else if (e.kind === 'shieldbearer') bodyColor = '#5b6777';
  else if (e.kind === 'bomber') bodyColor = '#c95c34';
  else if (e.kind === 'miniboss') bodyColor = '#8a3434';
  else if (e.kind === 'boss') bodyColor = '#3a224a';

  if (flash) bodyColor = '#ffffff';
  else if (chilled) bodyColor = '#69c9eb';

  // Body
  ctx.fillStyle = bodyColor;
  ctx.beginPath();
  ctx.arc(0, 0, e.radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Distinct enemy features
  if (e.kind === 'goblin') {
    // Pointy ears
    ctx.fillStyle = bodyColor;
    ctx.beginPath();
    ctx.moveTo(-8, -6);
    ctx.lineTo(-17, -12);
    ctx.lineTo(-9, -1);
    ctx.moveTo(8, -6);
    ctx.lineTo(17, -12);
    ctx.lineTo(9, -1);
    ctx.fill();
  } else if (e.kind === 'shieldbearer') {
    // Front tower shield
    ctx.fillStyle = '#9aa8b8';
    ctx.strokeStyle = '#333b44';
    ctx.lineWidth = 2;
    roundRectPath(ctx, -e.radius - 4, -14, 10, 28, 3);
    ctx.fill();
    ctx.stroke();
  } else if (e.kind === 'bomber') {
    // Lit bomb on top
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.arc(0, -e.radius - 4, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd152';
    ctx.beginPath();
    ctx.arc(4, -e.radius - 10, 3.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (e.isBoss) {
    // Horns / Crown
    ctx.fillStyle = e.kind === 'boss' ? '#ffd152' : '#d6d6d6';
    ctx.beginPath();
    ctx.moveTo(-12, -e.radius + 4);
    ctx.lineTo(-19, -e.radius - 11);
    ctx.lineTo(-5, -e.radius + 1);
    ctx.moveTo(12, -e.radius + 4);
    ctx.lineTo(19, -e.radius - 11);
    ctx.lineTo(5, -e.radius + 1);
    ctx.fill();
  }

  // Angry eyes facing left
  ctx.fillStyle = e.isBoss ? '#ffea61' : '#ffe27a';
  ctx.beginPath();
  ctx.arc(-e.radius * 0.36, -3, e.isBoss ? 3.5 : 2.3, 0, Math.PI * 2);
  ctx.arc(e.radius * 0.08, -3, e.isBoss ? 3.5 : 2.3, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  // HP bar for non-boss enemies
  if (!e.isBoss && e.hp < e.maxHp) {
    const bw = e.radius * 2 + 4;
    const bx = e.x - bw / 2;
    const by = e.y - e.radius - 12;
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(bx, by, bw, 4);
    ctx.fillStyle = '#ff6b6b';
    ctx.fillRect(bx, by, bw * Math.max(0, e.hp / e.maxHp), 4);
  }
}

function drawInfoStrip(ctx: CanvasRenderingContext2D, state: GameState, opts: RenderOptions): void {
  const { x, y, w, h } = LAYOUT.infoStrip;
  roundRectPath(ctx, x, y, w, h, 8);
  ctx.fillStyle = 'rgba(42, 28, 19, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(168, 122, 74, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.font = '12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (state.phase === 'battle') {
    const pct =
      state.waveTotalEnemies > 0
        ? Math.min(100, Math.round((state.waveKilledEnemies / state.waveTotalEnemies) * 100))
        : 0;
    ctx.fillStyle = '#f5d49f';
    ctx.fillText(
      `⚔️ 激战中 · 击杀 ${state.waveKilledEnemies}/${state.waveTotalEnemies} (${pct}%)`,
      x + w / 2,
      y + h / 2,
    );
    return;
  }

  if (opts.selectedItemId) {
    const item = state.items.find((it) => it.id === opts.selectedItemId);
    if (item) {
      const def = ITEM_DEFS[item.defId];
      const syn = computeSynergies(state);
      const bonus = syn.bonuses[item.id];
      const pwr = Math.round(getItemPower(item.defId, item.tier) * (bonus?.powerMult ?? 1));
      const cd = getItemCooldown(item.defId, item.tier);
      const effCd = cd > 0 ? (cd / (bonus?.speedMult ?? 1)).toFixed(2) : '被动';
      const detail =
        def.category === 'relic'
          ? `${def.name} Lv.${item.tier} · ${def.desc}`
          : `${def.name} Lv.${item.tier} · 威力 ${pwr} · 冷却 ${effCd}s · ${def.tag}`;
      ctx.fillStyle = '#ffe5a3';
      ctx.fillText(detail, x + w / 2, y + h / 2);
      return;
    }
  }

  if (state.expandTokens > 0) {
    ctx.fillStyle = '#62f2b0';
    ctx.fillText(
      `✨ 点击背包绿色高亮边缘格扩充容量 (剩余 ${state.expandTokens} 格)`,
      x + w / 2,
      y + h / 2,
    );
    return;
  }

  ctx.fillStyle = '#cbb69e';
  ctx.fillText('拖拽装备排布 · 同级相同装备叠放二合一进化 · 按 R 旋转', x + w / 2, y + h / 2);
}

function drawBackpack(ctx: CanvasRenderingContext2D, state: GameState, opts: RenderOptions): void {
  const f = LAYOUT.bagFrame;

  // Leather backpack body
  roundRectPath(ctx, f.x, f.y, f.w, f.h, 18);
  const bagGrad = ctx.createLinearGradient(f.x, f.y, f.x, f.y + f.h);
  bagGrad.addColorStop(0, '#5a3a24');
  bagGrad.addColorStop(1, '#3b2416');
  ctx.fillStyle = bagGrad;
  ctx.fill();
  ctx.strokeStyle = '#9a6b3e';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Stitched inner border
  ctx.save();
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = 'rgba(240, 200, 145, 0.28)';
  ctx.lineWidth = 1.2;
  roundRectPath(ctx, f.x + 6, f.y + 6, f.w - 12, f.h - 12, 13);
  ctx.stroke();
  ctx.restore();

  // Brass corner rivets
  const rivets = [
    [f.x + 14, f.y + 14],
    [f.x + f.w - 14, f.y + 14],
    [f.x + 14, f.y + f.h - 14],
    [f.x + f.w - 14, f.y + f.h - 14],
  ];
  for (const [rx, ry] of rivets) {
    ctx.fillStyle = '#d9a44a';
    ctx.beginPath();
    ctx.arc(rx, ry, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const expandable = state.phase === 'prep' && state.expandTokens > 0 ? getExpandableCells(state) : [];
  const expandableSet = new Set(expandable.map((c) => `${c.col},${c.row}`));

  // Draw 6x5 grid cells
  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLS; c++) {
      const rect = getCellRect(c, r);
      const isUnlocked = state.unlocked[r][c];
      const isExpandable = expandableSet.has(`${c},${r}`);

      roundRectPath(ctx, rect.x, rect.y, rect.w, rect.h, 8);
      if (isUnlocked) {
        ctx.fillStyle = '#261810';
        ctx.fill();
        ctx.strokeStyle = 'rgba(186, 140, 92, 0.32)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      } else if (isExpandable) {
        const pulse = 0.5 + 0.5 * Math.sin(opts.nowSec * 5.5);
        ctx.fillStyle = `rgba(62, 207, 142, ${0.12 + 0.14 * pulse})`;
        ctx.fill();
        ctx.save();
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = `rgba(82, 240, 168, ${0.6 + 0.4 * pulse})`;
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = '#7bf5be';
        ctx.font = 'bold 20px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('+', rect.x + rect.w / 2, rect.y + rect.h / 2 + 1);
      } else {
        ctx.fillStyle = 'rgba(20, 12, 8, 0.42)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(110, 78, 50, 0.18)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
  }

  // Draw drag placement/merge preview under items
  if (opts.drag) {
    drawDragGridPreview(ctx, state, opts.drag, opts.nowSec);
  }

  const syn = computeSynergies(state);

  // Draw placed items
  for (const item of state.items) {
    if (opts.drag && opts.drag.source === 'grid' && opts.drag.itemId === item.id) {
      continue;
    }
    const bonus = syn.bonuses[item.id];
    drawGridItem(ctx, state, item, opts.selectedItemId === item.id, bonus?.starCount ?? 0);
  }

  // Draw glowing adjacency synergy lines on top of items
  drawSynergyLines(ctx, state, syn.links, opts.nowSec);
}

function drawGridItem(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  item: GridItem,
  selected: boolean,
  starCount: number,
): void {
  const rect = getItemRect(item.col, item.row, item.defId, item.rotation);
  const tierStyle = TIER_COLORS[item.tier] ?? TIER_COLORS[1];
  const pulseScale = item.pulseTimer > 0 ? 1 + Math.sin((item.pulseTimer / 0.3) * Math.PI) * 0.07 : 1;

  ctx.save();
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  ctx.translate(cx, cy);
  ctx.scale(pulseScale, pulseScale);
  ctx.translate(-cx, -cy);

  roundRectPath(ctx, rect.x + 1, rect.y + 1, rect.w - 2, rect.h - 2, 9);
  ctx.fillStyle = tierStyle.bg;
  ctx.fill();
  ctx.strokeStyle = selected ? '#ffe680' : tierStyle.border;
  ctx.lineWidth = selected ? 2.6 : 1.8;
  ctx.stroke();

  // Icon
  const iconSize = Math.min(rect.w, rect.h) * 0.72;
  drawItemIcon(ctx, item.defId, cx, cy, iconSize, item.rotation);

  // Battle cooldown sweep overlay
  if (state.phase === 'battle') {
    const baseCd = getItemCooldown(item.defId, item.tier);
    if (baseCd > 0) {
      const ratio = Math.max(0, Math.min(1, item.cooldownTimer / baseCd));
      const rem = 1 - ratio;
      if (rem > 0.02) {
        ctx.save();
        roundRectPath(ctx, rect.x + 2, rect.y + 2, rect.w - 4, rect.h - 4, 8);
        ctx.clip();
        ctx.fillStyle = 'rgba(8, 5, 3, 0.48)';
        ctx.fillRect(rect.x + 2, rect.y + 2, rect.w - 4, (rect.h - 4) * rem);
        ctx.restore();
      }
      // Subtle ready glow
      if (item.pulseTimer > 0) {
        roundRectPath(ctx, rect.x + 1, rect.y + 1, rect.w - 2, rect.h - 2, 9);
        ctx.strokeStyle = 'rgba(255, 232, 130, 0.9)';
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }
    }
  }

  // Tier badge top-left
  roundRectPath(ctx, rect.x + 3, rect.y + 3, 24, 13, 4);
  ctx.fillStyle = 'rgba(15, 10, 7, 0.78)';
  ctx.fill();
  ctx.fillStyle = tierStyle.badge;
  ctx.font = 'bold 9px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`Lv${item.tier}`, rect.x + 15, rect.y + 9.8);

  // Star buff badge top-right
  if (starCount > 0) {
    ctx.fillStyle = '#ffe066';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`★${starCount}`, rect.x + rect.w - 4, rect.y + 10);
  }

  ctx.restore();
}

function drawSynergyLines(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  links: SynergyLink[],
  nowSec: number,
): void {
  if (links.length === 0) return;
  const itemMap = new Map(state.items.map((it) => [it.id, it]));

  for (const link of links) {
    const src = itemMap.get(link.sourceId);
    const dst = itemMap.get(link.targetId);
    if (!src || !dst) continue;

    const r1 = getItemRect(src.col, src.row, src.defId, src.rotation);
    const r2 = getItemRect(dst.col, dst.row, dst.defId, dst.rotation);
    const x1 = r1.x + r1.w / 2;
    const y1 = r1.y + r1.h / 2;
    const x2 = r2.x + r2.w / 2;
    const y2 = r2.y + r2.h / 2;

    const color =
      link.kind === 'haste' ? '#45e59d' : link.kind === 'forge' ? '#ffb84d' : '#73b3ff';

    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.65;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // Animated energy pulse dot traveling from relic -> weapon
    const t = (nowSec * 1.1) % 1;
    const px = x1 + (x2 - x1) * t;
    const py = y1 + (y2 - y1) * t;
    ctx.globalAlpha = 0.95;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(px, py, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawDragGridPreview(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  drag: DragState,
  nowSec: number,
): void {
  const anchor = screenToGridAnchor(drag.pointerX, drag.pointerY, drag.defId, drag.rotation);
  if (!anchor) return;

  const ignoreId = drag.source === 'grid' ? drag.itemId : undefined;
  const mergeTarget = findMergeTarget(
    state,
    drag.defId,
    drag.tier,
    anchor.col,
    anchor.row,
    drag.rotation,
    ignoreId,
  );
  const validPlace = canPlaceAt(
    state,
    drag.defId,
    anchor.col,
    anchor.row,
    drag.rotation,
    ignoreId,
  );

  if (mergeTarget) {
    const mRect = getItemRect(mergeTarget.col, mergeTarget.row, mergeTarget.defId, mergeTarget.rotation);
    const pulse = 0.55 + 0.45 * Math.sin(nowSec * 10);
    roundRectPath(ctx, mRect.x - 2, mRect.y - 2, mRect.w + 4, mRect.h + 4, 10);
    ctx.fillStyle = `rgba(255, 215, 74, ${0.25 + 0.2 * pulse})`;
    ctx.fill();
    ctx.strokeStyle = '#ffe169';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = '#fff5bd';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`⬆ 合成 Lv.${mergeTarget.tier + 1}`, mRect.x + mRect.w / 2, mRect.y - 8);
    return;
  }

  const { w, h } = getItemFootprint(drag.defId, drag.rotation);
  for (let dr = 0; dr < h; dr++) {
    for (let dc = 0; dc < w; dc++) {
      const c = anchor.col + dc;
      const r = anchor.row + dr;
      if (c < 0 || c >= GRID_COLS || r < 0 || r >= GRID_ROWS) continue;
      const cellRect = getCellRect(c, r);
      roundRectPath(ctx, cellRect.x + 1, cellRect.y + 1, cellRect.w - 2, cellRect.h - 2, 7);
      ctx.fillStyle = validPlace ? 'rgba(69, 229, 157, 0.28)' : 'rgba(233, 91, 91, 0.32)';
      ctx.fill();
      ctx.strokeStyle = validPlace ? '#45e59d' : '#ff6b6b';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
}

function drawDraggedItem(
  ctx: CanvasRenderingContext2D,
  _state: GameState,
  drag: DragState,
): void {
  const { cell, gap } = LAYOUT.grid;
  const { w, h } = getItemFootprint(drag.defId, drag.rotation);
  const rw = w * cell + (w - 1) * gap;
  const rh = h * cell + (h - 1) * gap;
  const x = drag.pointerX - rw / 2;
  const y = drag.pointerY - rh / 2;
  const tierStyle = TIER_COLORS[drag.tier] ?? TIER_COLORS[1];

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 16;
  roundRectPath(ctx, x, y, rw, rh, 9);
  ctx.fillStyle = tierStyle.bg;
  ctx.fill();
  ctx.strokeStyle = '#ffe08a';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.restore();

  drawItemIcon(ctx, drag.defId, drag.pointerX, drag.pointerY, Math.min(rw, rh) * 0.72, drag.rotation);
}

function drawActionBar(ctx: CanvasRenderingContext2D, state: GameState, opts: RenderOptions): void {
  const isPrep = state.phase === 'prep';
  const selected = opts.selectedItemId
    ? state.items.find((it) => it.id === opts.selectedItemId) ?? null
    : null;

  // Refresh button
  drawActionButton(
    ctx,
    LAYOUT.refreshBtn,
    `🔄 刷新 ${state.refreshCost}G`,
    isPrep && state.gold >= state.refreshCost ? '#3a2b20' : '#251c16',
    isPrep && state.gold >= state.refreshCost ? '#b8864c' : '#4a382c',
    isPrep && state.gold >= state.refreshCost ? '#f7ead9' : '#786555',
  );

  // Rotate button
  const canRotate =
    isPrep &&
    ((selected !== null && ITEM_DEFS[selected.defId].baseW !== ITEM_DEFS[selected.defId].baseH) ||
      opts.drag !== null);
  drawActionButton(
    ctx,
    LAYOUT.rotateBtn,
    '↻ 旋转',
    canRotate ? '#344154' : '#251c16',
    canRotate ? '#6fa8e6' : '#4a382c',
    canRotate ? '#dceeff' : '#786555',
  );

  // Sell button (also lights up when dragging a grid item)
  const draggingGrid = opts.drag?.source === 'grid';
  const sellTarget = draggingGrid
    ? state.items.find((it) => it.id === opts.drag?.itemId)
    : selected;
  const sellVal = sellTarget ? getItemSellValue(sellTarget.defId, sellTarget.tier) : 0;
  drawActionButton(
    ctx,
    LAYOUT.sellBtn,
    sellTarget ? `💰 +${sellVal}G` : '💰 出售',
    draggingGrid ? '#6e2824' : sellTarget && isPrep ? '#4a2620' : '#251c16',
    draggingGrid ? '#ff7b73' : sellTarget && isPrep ? '#c96256' : '#4a382c',
    sellTarget && isPrep ? '#ffd5cc' : '#786555',
  );

  // Fight / Battle button
  if (isPrep) {
    drawActionButton(
      ctx,
      LAYOUT.fightBtn,
      `⚔️ 开战 W${state.wave}`,
      '#d98c24',
      '#ffe08a',
      '#241406',
    );
  } else {
    drawActionButton(
      ctx,
      LAYOUT.fightBtn,
      opts.speedMult === 2 ? '⏩ 2x 战斗中' : '▶ 1x 战斗中',
      '#3d2d1d',
      '#8f6a42',
      '#f2d39c',
    );
  }
}

function drawActionButton(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  text: string,
  fill: string,
  stroke: string,
  textColor: string,
): void {
  roundRectPath(ctx, rect.x, rect.y, rect.w, rect.h, 10);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.fillStyle = textColor;
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, rect.x + rect.w / 2, rect.y + rect.h / 2 + 0.5);
}

function drawShopTray(ctx: CanvasRenderingContext2D, state: GameState, opts: RenderOptions): void {
  const isPrep = state.phase === 'prep';

  for (let i = 0; i < 3; i++) {
    const slot = state.shop[i];
    const card = getShopSlotRect(i);

    roundRectPath(ctx, card.x, card.y, card.w, card.h, 12);
    ctx.fillStyle = slot && !slot.sold ? '#2a1d14' : '#1d140f';
    ctx.fill();
    ctx.strokeStyle =
      slot && slot.locked ? '#f5b942' : slot && !slot.sold ? '#6d4c30' : '#3a291e';
    ctx.lineWidth = slot && slot.locked ? 2 : 1.3;
    ctx.stroke();

    if (!slot || slot.sold) {
      ctx.fillStyle = '#6c5847';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('已售罄', card.x + card.w / 2, card.y + card.h / 2);
      continue;
    }

    const def = ITEM_DEFS[slot.defId];
    const tierStyle = TIER_COLORS[slot.tier] ?? TIER_COLORS[1];
    const canAfford = state.gold >= slot.cost;

    // Shape mini-preview top-left
    const cellMini = 7;
    for (let r = 0; r < def.baseH; r++) {
      for (let c = 0; c < def.baseW; c++) {
        ctx.fillStyle = tierStyle.badge;
        ctx.fillRect(card.x + 8 + c * (cellMini + 2), card.y + 9 + r * (cellMini + 2), cellMini, cellMini);
      }
    }

    // Lock toggle button top-right
    const lockRect = getShopLockRect(i);
    roundRectPath(ctx, lockRect.x, lockRect.y, lockRect.w, lockRect.h, 6);
    ctx.fillStyle = slot.locked ? 'rgba(245, 185, 66, 0.22)' : 'rgba(255,255,255,0.05)';
    ctx.fill();
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(slot.locked ? '🔒' : '🔓', lockRect.x + lockRect.w / 2, lockRect.y + lockRect.h / 2 + 1);

    // Icon
    ctx.save();
    if (!isPrep) ctx.globalAlpha = 0.55;
    drawItemIcon(ctx, slot.defId, card.x + card.w / 2, card.y + 58, 46, 0);
    ctx.restore();

    // Name + Tier
    ctx.fillStyle = tierStyle.badge;
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${def.name} Lv.${slot.tier}`, card.x + card.w / 2, card.y + 95);

    // Tag
    ctx.fillStyle = '#b9a38c';
    ctx.font = '11px sans-serif';
    ctx.fillText(def.tag, card.x + card.w / 2, card.y + 112);

    // Price pill
    roundRectPath(ctx, card.x + 14, card.y + 122, card.w - 28, 22, 7);
    ctx.fillStyle = canAfford && isPrep ? '#4c3419' : '#261b14';
    ctx.fill();
    ctx.strokeStyle = canAfford && isPrep ? '#f5b942' : '#574131';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = canAfford && isPrep ? '#ffe08a' : '#8c7563';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(`🪙 ${slot.cost}G`, card.x + card.w / 2, card.y + 133.5);
  }

  // Subtle drag-to-sell hint over shop tray when dragging a grid item
  if (opts.drag && opts.drag.source === 'grid') {
    const t = LAYOUT.shopTray;
    roundRectPath(ctx, t.x, t.y, t.w, t.h, 12);
    ctx.fillStyle = 'rgba(130, 36, 30, 0.72)';
    ctx.fill();
    ctx.strokeStyle = '#ff857a';
    ctx.lineWidth = 2;
    ctx.stroke();

    const item = state.items.find((it) => it.id === opts.drag?.itemId);
    const val = item ? getItemSellValue(item.defId, item.tier) : 0;
    ctx.fillStyle = '#fff0e6';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`💰 拖放此处出售 (+${val}G)`, t.x + t.w / 2, t.y + t.h / 2);
  }
}
