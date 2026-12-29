import {
  getHeroTier,
  hasMonster,
  isRoomReachable,
  isTowerClearedOfMonsters,
  isTowerUnlocked,
  previewAttack,
} from './sim';
import type { GameState, MonsterKind, RoomEntity, RoomState, TowerState } from './types';

export const LOGICAL_W = 420;
export const LOGICAL_H = 760;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

export interface TowerLayout {
  towerIndex: number;
  rect: Rect;
  rooms: Array<{ roomId: string; floorIndex: number; rect: Rect }>;
}

export interface BoardLayout {
  homeTower: Rect;
  homeRoom: Rect;
  towers: TowerLayout[];
  roomRects: Map<string, Rect>;
}

export interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  gravity: number;
  shape: 'circle' | 'spark' | 'confetti';
  rot: number;
  vrot: number;
}

export interface SlashEffect {
  x: number;
  y: number;
  life: number;
  maxLife: number;
  color: string;
}

export interface HeroLeapAnim {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  t: number;
  duration: number;
}

export interface DragVisualState {
  active: boolean;
  pointerX: number;
  pointerY: number;
  hoveredRoomId: string | null;
}

export interface RenderFX {
  time: number;
  shakeTime: number;
  shakeMag: number;
  hitstop: number;
  hintRoomId: string | null;
  hintTimer: number;
  heroLeap: HeroLeapAnim | null;
  floats: FloatingText[];
  particles: Particle[];
  slashes: SlashEffect[];
  drag: DragVisualState;
  hoverRoomId: string | null;
}

export function createRenderFX(): RenderFX {
  return {
    time: 0,
    shakeTime: 0,
    shakeMag: 0,
    hitstop: 0,
    hintRoomId: null,
    hintTimer: 0,
    heroLeap: null,
    floats: [],
    particles: [],
    slashes: [],
    drag: { active: false, pointerX: 0, pointerY: 0, hoveredRoomId: null },
    hoverRoomId: null,
  };
}

export function formatPower(n: number): string {
  return Math.floor(n).toLocaleString('en-US');
}

export function computeLayout(state: GameState): BoardLayout {
  const numEnemyTowers = state.towers.length;
  const sideMargin = 14;
  const gap = numEnemyTowers >= 3 ? 8 : 12;
  const homeW = numEnemyTowers >= 3 ? 78 : 92;

  const groundY = 668;
  const topLimit = 128;
  const maxFloors = Math.max(3, ...state.towers.map((t) => t.rooms.length));
  const availH = groundY - topLimit - 34;
  const roomH = Math.min(96, Math.max(66, Math.floor(availH / maxFloors)));

  // Home tower on the left
  const homeH = Math.max(roomH + 18, 128);
  const homeY = groundY - homeH;
  const homeTower: Rect = {
    x: sideMargin,
    y: homeY,
    w: homeW,
    h: homeH,
    cx: sideMargin + homeW / 2,
    cy: homeY + homeH / 2,
  };
  const homeRoom: Rect = {
    x: homeTower.x + 6,
    y: groundY - roomH - 6,
    w: homeTower.w - 12,
    h: roomH,
    cx: homeTower.cx,
    cy: groundY - roomH / 2 - 6,
  };

  // Enemy towers on the right
  const rightStartX = sideMargin + homeW + gap + 4;
  const rightAvailW = LOGICAL_W - rightStartX - sideMargin;
  const enemyW = Math.floor((rightAvailW - gap * (numEnemyTowers - 1)) / numEnemyTowers);

  const towers: TowerLayout[] = [];
  const roomRects = new Map<string, Rect>();

  state.towers.forEach((tower, ti) => {
    const tx = rightStartX + ti * (enemyW + gap);
    const floors = tower.rooms.length;
    const towerH = floors * roomH + 16;
    const ty = groundY - towerH;

    const tRect: Rect = {
      x: tx,
      y: ty,
      w: enemyW,
      h: towerH,
      cx: tx + enemyW / 2,
      cy: ty + towerH / 2,
    };

    const rooms: TowerLayout['rooms'] = [];
    tower.rooms.forEach((room, fi) => {
      const ry = groundY - (fi + 1) * roomH - 4;
      const rRect: Rect = {
        x: tx + 5,
        y: ry + 3,
        w: enemyW - 10,
        h: roomH - 6,
        cx: tx + enemyW / 2,
        cy: ry + roomH / 2,
      };
      rooms.push({ roomId: room.id, floorIndex: fi, rect: rRect });
      roomRects.set(room.id, rRect);
    });

    towers.push({ towerIndex: ti, rect: tRect, rooms });
  });

  return { homeTower, homeRoom, towers, roomRects };
}

export function getHeroAnchor(state: GameState, layout: BoardLayout): { x: number; y: number } {
  if (!state.heroLocation) {
    return { x: layout.homeRoom.cx, y: layout.homeRoom.cy + 10 };
  }
  const t = layout.towers[state.heroLocation.towerIndex];
  const r = t?.rooms[state.heroLocation.floorIndex];
  if (!r) return { x: layout.homeRoom.cx, y: layout.homeRoom.cy + 10 };
  return { x: r.rect.cx, y: r.rect.cy + 10 };
}

export function spawnBurst(
  fx: RenderFX,
  x: number,
  y: number,
  color: string,
  count = 14,
  shape: Particle['shape'] = 'spark'
): void {
  for (let i = 0; i < count; i++) {
    const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
    const spd = 65 + Math.random() * 145;
    fx.particles.push({
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd - 35,
      size: 2.5 + Math.random() * 3.5,
      color,
      life: 0.45 + Math.random() * 0.3,
      maxLife: 0.75,
      gravity: 260,
      shape,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 10,
    });
  }
}

export function spawnConfetti(fx: RenderFX): void {
  const palette = ['#f6c453', '#3b9eff', '#34d399', '#f472b6', '#a78bfa', '#fb923c'];
  for (let i = 0; i < 65; i++) {
    fx.particles.push({
      x: 40 + Math.random() * (LOGICAL_W - 80),
      y: 70 + Math.random() * 120,
      vx: (Math.random() - 0.5) * 200,
      vy: -120 - Math.random() * 160,
      size: 4 + Math.random() * 4,
      color: palette[i % palette.length],
      life: 1.5 + Math.random() * 1.1,
      maxLife: 2.6,
      gravity: 220,
      shape: 'confetti',
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 12,
    });
  }
}

export function spawnFloat(fx: RenderFX, x: number, y: number, text: string, color: string, scale = 1): void {
  fx.floats.push({
    x,
    y,
    text,
    color,
    life: 1.05,
    maxLife: 1.05,
    scale,
  });
}

export function updateFX(fx: RenderFX, dt: number): void {
  fx.time += dt;
  if (fx.hitstop > 0) {
    fx.hitstop = Math.max(0, fx.hitstop - dt);
    return;
  }
  if (fx.shakeTime > 0) {
    fx.shakeTime = Math.max(0, fx.shakeTime - dt);
  }
  if (fx.hintTimer > 0) {
    fx.hintTimer = Math.max(0, fx.hintTimer - dt);
    if (fx.hintTimer === 0) fx.hintRoomId = null;
  }
  if (fx.heroLeap) {
    fx.heroLeap.t += dt;
    if (fx.heroLeap.t >= fx.heroLeap.duration) {
      fx.heroLeap = null;
    }
  }

  for (let i = fx.floats.length - 1; i >= 0; i--) {
    const f = fx.floats[i];
    f.life -= dt;
    f.y -= 36 * dt;
    if (f.life <= 0) fx.floats.splice(i, 1);
  }

  for (let i = fx.slashes.length - 1; i >= 0; i--) {
    const s = fx.slashes[i];
    s.life -= dt;
    if (s.life <= 0) fx.slashes.splice(i, 1);
  }

  for (let i = fx.particles.length - 1; i >= 0; i--) {
    const p = fx.particles[i];
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += p.gravity * dt;
    p.rot += p.vrot * dt;
    if (p.life <= 0) fx.particles.splice(i, 1);
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawBackdrop(ctx: CanvasRenderingContext2D, time: number): void {
  // Twilight castle sky
  const sky = ctx.createLinearGradient(0, 0, 0, LOGICAL_H);
  sky.addColorStop(0, '#101730');
  sky.addColorStop(0.55, '#1e284b');
  sky.addColorStop(0.86, '#2b2f52');
  sky.addColorStop(1, '#15192a');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

  // Moon glow
  const moonGlow = ctx.createRadialGradient(340, 118, 6, 340, 118, 76);
  moonGlow.addColorStop(0, 'rgba(254, 243, 199, 0.35)');
  moonGlow.addColorStop(1, 'rgba(254, 243, 199, 0)');
  ctx.fillStyle = moonGlow;
  ctx.beginPath();
  ctx.arc(340, 118, 76, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#fef3c7';
  ctx.beginPath();
  ctx.arc(340, 118, 17, 0, Math.PI * 2);
  ctx.fill();

  // Twinkling stars
  for (let i = 0; i < 24; i++) {
    const sx = ((i * 73 + 19) % (LOGICAL_W - 20)) + 10;
    const sy = ((i * 41 + 13) % 190) + 18;
    const alpha = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(time * 2.2 + i * 1.7));
    ctx.fillStyle = `rgba(226, 232, 255, ${alpha.toFixed(2)})`;
    ctx.fillRect(sx, sy, 2, 2);
  }

  // Distant mountain silhouette
  ctx.fillStyle = '#151c35';
  ctx.beginPath();
  ctx.moveTo(0, 668);
  ctx.lineTo(0, 560);
  ctx.lineTo(75, 495);
  ctx.lineTo(150, 555);
  ctx.lineTo(245, 470);
  ctx.lineTo(340, 540);
  ctx.lineTo(420, 490);
  ctx.lineTo(420, 668);
  ctx.closePath();
  ctx.fill();

  // Ground courtyard
  const groundGrad = ctx.createLinearGradient(0, 668, 0, LOGICAL_H);
  groundGrad.addColorStop(0, '#2a344f');
  groundGrad.addColorStop(0.25, '#1d243a');
  groundGrad.addColorStop(1, '#111524');
  ctx.fillStyle = groundGrad;
  ctx.fillRect(0, 668, LOGICAL_W, LOGICAL_H - 668);

  // Grass trim & cobblestones
  ctx.fillStyle = '#2d5a3f';
  ctx.fillRect(0, 666, LOGICAL_W, 5);
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  for (let gx = 10; gx < LOGICAL_W; gx += 36) {
    roundRect(ctx, gx, 678, 26, 10, 4);
    ctx.fill();
  }
}

function drawTopHUD(ctx: CanvasRenderingContext2D, state: GameState): void {
  // Subtle HUD panel
  roundRect(ctx, 12, 10, LOGICAL_W - 24, 62, 14);
  ctx.fillStyle = 'rgba(13, 18, 34, 0.78)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Hero Power badge
  ctx.fillStyle = '#93c5fd';
  ctx.font = '700 10px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('英雄战力 POWER', 26, 28);

  ctx.fillStyle = '#3b9eff';
  ctx.font = '900 22px system-ui, sans-serif';
  ctx.fillText(`⚔ ${formatPower(state.heroPower)}`, 24, 56);

  // Shields badge
  if (state.heroShields > 0) {
    roundRect(ctx, 178, 22, 62, 34, 10);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
    ctx.stroke();
    ctx.fillStyle = '#bae6fd';
    ctx.font = '800 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`🛡 ×${state.heroShields}`, 209, 44);
  }

  // Monsters remaining
  let remaining = 0;
  for (const t of state.towers) {
    for (const r of t.rooms) {
      if (!r.cleared && hasMonster(r.entities)) remaining += 1;
    }
  }
  ctx.textAlign = 'right';
  ctx.fillStyle = '#9aa6c8';
  ctx.font = '700 10px system-ui, sans-serif';
  ctx.fillText('剩余强敌', LOGICAL_W - 24, 28);
  ctx.fillStyle = remaining === 0 ? '#34d399' : '#f87171';
  ctx.font = '900 20px system-ui, sans-serif';
  ctx.fillText(`${remaining}`, LOGICAL_W - 24, 54);

  // Moves
  ctx.fillStyle = '#9aa6c8';
  ctx.font = '700 10px system-ui, sans-serif';
  ctx.fillText('步数', LOGICAL_W - 88, 28);
  ctx.fillStyle = '#f4f6fc';
  ctx.font = '800 18px system-ui, sans-serif';
  ctx.fillText(`${state.moves}`, LOGICAL_W - 88, 54);
}

function getTowerColors(theme: TowerState['theme'], conquered: boolean) {
  if (conquered) {
    return {
      wallTop: '#334e7d',
      wallBot: '#213559',
      trim: '#60a5fa',
      banner: '#2563eb',
      roomBg: '#172542',
    };
  }
  switch (theme) {
    case 'crimson':
      return {
        wallTop: '#563442',
        wallBot: '#39202b',
        trim: '#b85c72',
        banner: '#dc2626',
        roomBg: '#24141d',
      };
    case 'shadow':
      return {
        wallTop: '#41355c',
        wallBot: '#29203d',
        trim: '#8b6ec4',
        banner: '#7c3aed',
        roomBg: '#191329',
      };
    case 'dragon':
      return {
        wallTop: '#5f2b22',
        wallBot: '#3a1712',
        trim: '#f59e0b',
        banner: '#ea580c',
        roomBg: '#26100c',
      };
    default:
      return {
        wallTop: '#4a556e',
        wallBot: '#30384c',
        trim: '#7d8ba8',
        banner: '#e11d48',
        roomBg: '#1d2334',
      };
  }
}

function drawTowerShell(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  colors: ReturnType<typeof getTowerColors>,
  title: string,
  conquered: boolean,
  locked: boolean,
  isHome: boolean,
  time: number
): void {
  // Tower body
  const grad = ctx.createLinearGradient(rect.x, rect.y, rect.x, rect.y + rect.h);
  grad.addColorStop(0, colors.wallTop);
  grad.addColorStop(1, colors.wallBot);
  ctx.fillStyle = grad;
  roundRect(ctx, rect.x, rect.y, rect.w, rect.h, 6);
  ctx.fill();

  // Brick texture lines
  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  ctx.lineWidth = 1;
  for (let by = rect.y + 16; by < rect.y + rect.h - 4; by += 18) {
    ctx.beginPath();
    ctx.moveTo(rect.x + 2, by);
    ctx.lineTo(rect.x + rect.w - 2, by);
    ctx.stroke();
  }

  // Border
  ctx.strokeStyle = colors.trim;
  ctx.lineWidth = 1.5;
  roundRect(ctx, rect.x, rect.y, rect.w, rect.h, 6);
  ctx.stroke();

  // Crenellations (battlements)
  const battH = 14;
  const merlonCount = Math.max(3, Math.floor(rect.w / 22));
  const step = rect.w / merlonCount;
  ctx.fillStyle = colors.wallTop;
  for (let i = 0; i < merlonCount; i++) {
    const mx = rect.x + i * step + 2;
    const mw = step - 5;
    roundRect(ctx, mx, rect.y - battH + 3, mw, battH, 2);
    ctx.fill();
    ctx.strokeStyle = colors.trim;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Flag / Banner on top
  const poleX = rect.cx;
  const poleTop = rect.y - battH - 22;
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(poleX, rect.y - battH + 3);
  ctx.lineTo(poleX, poleTop);
  ctx.stroke();

  const wave = Math.sin(time * 4.5 + rect.x * 0.05) * 3;
  ctx.fillStyle = isHome || conquered ? '#3b9eff' : colors.banner;
  ctx.beginPath();
  ctx.moveTo(poleX, poleTop);
  ctx.lineTo(poleX + 20, poleTop + 5 + wave);
  ctx.lineTo(poleX, poleTop + 12);
  ctx.closePath();
  ctx.fill();

  // Title pill above flag or crown if conquered
  ctx.textAlign = 'center';
  if (conquered && !isHome) {
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText('👑', poleX - 12, poleTop + 10);
  }
  ctx.font = '700 10px system-ui, sans-serif';
  ctx.fillStyle = locked ? '#fbbf24' : '#cbd5e1';
  ctx.fillText(locked ? `🔒 ${title}` : title, rect.cx, rect.y - battH - 26);
}

function drawTorch(ctx: CanvasRenderingContext2D, x: number, y: number, time: number): void {
  const flicker = 0.85 + 0.25 * Math.sin(time * 14 + x * 0.3 + y * 0.2);
  const glow = ctx.createRadialGradient(x, y - 4, 1, x, y - 4, 16 * flicker);
  glow.addColorStop(0, 'rgba(251, 191, 36, 0.55)');
  glow.addColorStop(1, 'rgba(251, 191, 36, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y - 4, 16 * flicker, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#78350f';
  ctx.fillRect(x - 1.5, y - 2, 3, 7);
  ctx.fillStyle = '#fb923c';
  ctx.beginPath();
  ctx.arc(x, y - 4, 3 * flicker, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  ctx.arc(x, y - 4.5, 1.5 * flicker, 0, Math.PI * 2);
  ctx.fill();
}

function drawPowerPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  bg: string,
  border: string,
  textColor = '#ffffff'
): void {
  ctx.font = '900 11px system-ui, sans-serif';
  const tw = ctx.measureText(text).width;
  const pw = Math.max(28, tw + 12);
  const ph = 18;
  roundRect(ctx, x - pw / 2, y - ph / 2, pw, ph, 9);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.5);
  ctx.textBaseline = 'alphabetic';
}

function drawHeroSprite(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  power: number,
  shields: number,
  weaponBonus: number,
  time: number,
  scale = 1
): void {
  const tier = getHeroTier(power, weaponBonus);
  const bob = Math.sin(time * 4.2) * 2;

  ctx.save();
  ctx.translate(x, y + bob);
  ctx.scale(scale, scale);

  // Mythic aura for tier 2+
  if (tier >= 2) {
    const aura = ctx.createRadialGradient(0, -4, 4, 0, -4, 28);
    aura.addColorStop(0, tier === 3 ? 'rgba(251, 191, 36, 0.45)' : 'rgba(56, 189, 248, 0.35)');
    aura.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, -4, 28, 0, Math.PI * 2);
    ctx.fill();
  }

  // Cape
  ctx.fillStyle = tier >= 3 ? '#dc2626' : tier >= 2 ? '#2563eb' : '#1d4ed8';
  ctx.beginPath();
  ctx.moveTo(-7, -8);
  ctx.lineTo(-14 - Math.sin(time * 5) * 2, 12);
  ctx.lineTo(4, 10);
  ctx.closePath();
  ctx.fill();

  // Body / Armor
  ctx.fillStyle = tier >= 3 ? '#f59e0b' : tier >= 2 ? '#eab308' : tier >= 1 ? '#94a3b8' : '#3b82f6';
  roundRect(ctx, -9, -8, 18, 18, 5);
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Chest emblem
  ctx.fillStyle = tier >= 2 ? '#fef08a' : '#dbeafe';
  ctx.fillRect(-3, -4, 6, 8);

  // Head / Helmet
  ctx.fillStyle = tier >= 1 ? '#cbd5e1' : '#fde68a';
  ctx.beginPath();
  ctx.arc(0, -14, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Helmet visor / eyes
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(-4, -16, 8, 3);
  ctx.fillStyle = tier >= 2 ? '#38bdf8' : '#ffffff';
  ctx.fillRect(-3, -15.5, 2, 2);
  ctx.fillRect(1, -15.5, 2, 2);

  // Crown or Plume
  if (tier >= 3) {
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.moveTo(-7, -20);
    ctx.lineTo(-5, -27);
    ctx.lineTo(0, -22);
    ctx.lineTo(5, -27);
    ctx.lineTo(7, -20);
    ctx.closePath();
    ctx.fill();
  } else if (tier >= 1) {
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(-6, -28);
    ctx.lineTo(4, -24);
    ctx.closePath();
    ctx.fill();
  }

  // Sword (upgrades visibly!)
  ctx.save();
  ctx.translate(11, -2);
  ctx.rotate(-0.4 + Math.sin(time * 3.5) * 0.08);
  const bladeLen = tier >= 3 ? 24 : tier >= 2 ? 20 : tier >= 1 ? 16 : 13;
  ctx.fillStyle = tier >= 3 ? '#fb923c' : tier >= 2 ? '#38bdf8' : '#e2e8f0';
  ctx.fillRect(-2, -bladeLen, 4, bladeLen);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(-5, -2, 10, 3);
  ctx.fillStyle = '#78350f';
  ctx.fillRect(-1.5, 1, 3, 5);
  ctx.restore();

  // Shield icon on left arm if holding shields
  if (shields > 0) {
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(-12, -6);
    ctx.lineTo(-6, -6);
    ctx.lineTo(-6, 3);
    ctx.lineTo(-9, 7);
    ctx.lineTo(-12, 3);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  ctx.restore();

  // Power pill overhead
  const label = shields > 0 ? `${formatPower(power)} 🛡${shields}` : formatPower(power);
  drawPowerPill(ctx, x, y - 34 * scale + bob, label, '#1d4ed8', '#93c5fd');
}

function drawMonsterSprite(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  kind: MonsterKind,
  value: number,
  time: number,
  compact: boolean
): void {
  const s = compact ? 0.78 : 0.95;
  const bob = Math.sin(time * 3.6 + x * 0.1) * 1.8;

  ctx.save();
  ctx.translate(x, y + bob);
  ctx.scale(s, s);

  if (kind === 'goblin') {
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.arc(0, -6, 9, 0, Math.PI * 2);
    ctx.fill();
    // Pointy ears
    ctx.beginPath();
    ctx.moveTo(-8, -8);
    ctx.lineTo(-15, -12);
    ctx.lineTo(-8, -3);
    ctx.moveTo(8, -8);
    ctx.lineTo(15, -12);
    ctx.lineTo(8, -3);
    ctx.fill();
    ctx.fillStyle = '#15803d';
    roundRect(ctx, -7, 2, 14, 11, 4);
    ctx.fill();
    // Red eyes
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(-4, -8, 2.5, 2.5);
    ctx.fillRect(1.5, -8, 2.5, 2.5);
  } else if (kind === 'skeleton') {
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.arc(0, -9, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(-5, -1, 10, 12);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-5, -12, 3, 3.5);
    ctx.fillRect(2, -12, 3, 3.5);
    ctx.fillRect(-4, 2, 8, 2);
    ctx.fillRect(-4, 6, 8, 2);
  } else if (kind === 'orc') {
    ctx.fillStyle = '#166534';
    roundRect(ctx, -12, -12, 24, 25, 7);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(-6, -2);
    ctx.lineTo(-4, -7);
    ctx.lineTo(-2, -2);
    ctx.moveTo(6, -2);
    ctx.lineTo(4, -7);
    ctx.lineTo(2, -2);
    ctx.fill();
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(-6, -9, 3, 2.5);
    ctx.fillRect(3, -9, 3, 2.5);
  } else if (kind === 'knight') {
    ctx.fillStyle = '#475569';
    roundRect(ctx, -11, -14, 22, 27, 5);
    ctx.fill();
    ctx.strokeStyle = '#f87171';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // Horns
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.moveTo(-9, -12);
    ctx.lineTo(-15, -21);
    ctx.lineTo(-4, -14);
    ctx.moveTo(9, -12);
    ctx.lineTo(15, -21);
    ctx.lineTo(4, -14);
    ctx.fill();
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(-6, -9, 12, 3);
  } else if (kind === 'demon') {
    // Wings
    ctx.fillStyle = '#7e22ce';
    ctx.beginPath();
    ctx.moveTo(-8, -4);
    ctx.lineTo(-21, -15);
    ctx.lineTo(-16, 4);
    ctx.moveTo(8, -4);
    ctx.lineTo(21, -15);
    ctx.lineTo(16, 4);
    ctx.fill();
    ctx.fillStyle = '#991b1b';
    roundRect(ctx, -11, -13, 22, 26, 7);
    ctx.fill();
    ctx.fillStyle = '#facc15';
    ctx.fillRect(-6, -8, 3.5, 3);
    ctx.fillRect(2.5, -8, 3.5, 3);
  } else {
    // Dragon Boss!
    ctx.fillStyle = '#b91c1c';
    ctx.beginPath();
    ctx.moveTo(-10, -2);
    ctx.lineTo(-26, -18 + Math.sin(time * 6) * 3);
    ctx.lineTo(-18, 6);
    ctx.moveTo(10, -2);
    ctx.lineTo(26, -18 + Math.sin(time * 6) * 3);
    ctx.lineTo(18, 6);
    ctx.fill();

    ctx.fillStyle = '#dc2626';
    roundRect(ctx, -13, -15, 26, 28, 8);
    ctx.fill();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Horns & Crown
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.moveTo(-10, -14);
    ctx.lineTo(-14, -24);
    ctx.lineTo(-4, -15);
    ctx.moveTo(10, -14);
    ctx.lineTo(14, -24);
    ctx.lineTo(4, -15);
    ctx.fill();

    // Glowing eyes
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(-7, -9, 4, 3);
    ctx.fillRect(3, -9, 4, 3);
  }

  ctx.restore();

  const pillBg = kind === 'dragon' ? '#991b1b' : '#b91c1c';
  const pillBorder = kind === 'dragon' ? '#fbbf24' : '#fca5a5';
  drawPowerPill(ctx, x, y - 26 * s + bob, formatPower(value), pillBg, pillBorder);
}

function drawRelicOrTrap(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  entity: Exclude<RoomEntity, { type: 'monster' }>,
  time: number,
  compact: boolean
): void {
  const s = compact ? 0.8 : 0.96;
  const bob = Math.sin(time * 4 + x * 0.2) * 2;

  ctx.save();
  ctx.translate(x, y + bob);
  ctx.scale(s, s);

  let label = '';
  let bg = '#065f46';
  let border = '#6ee7b7';
  let icon = '';

  switch (entity.type) {
    case 'add':
      icon = '🧪';
      label = `+${formatPower(entity.value)}`;
      bg = '#047857';
      border = '#6ee7b7';
      break;
    case 'mul':
      icon = '🚩';
      label = `×${entity.value}`;
      bg = '#b45309';
      border = '#fde68a';
      break;
    case 'sword':
      icon = '⚔️';
      label = `+${formatPower(entity.value)}`;
      bg = '#1d4ed8';
      border = '#93c5fd';
      break;
    case 'shield':
      icon = '🛡️';
      label = entity.value > 0 ? `+${formatPower(entity.value)}` : '护盾';
      bg = '#0369a1';
      border = '#7dd3fc';
      break;
    case 'chest':
      icon = '👑';
      label = entity.multiplier ? `×${entity.value}` : `+${formatPower(entity.value)}`;
      bg = '#a16207';
      border = '#fde047';
      break;
    case 'sub':
      icon = '💀';
      label = `−${formatPower(entity.value)}`;
      bg = '#581c87';
      border = '#d8b4fe';
      break;
    case 'div':
      icon = '☠️';
      label = `÷${entity.value}`;
      bg = '#4c1d95';
      border = '#c084fc';
      break;
  }

  // Soft glow disc behind icon
  ctx.fillStyle = `${border}33`;
  ctx.beginPath();
  ctx.arc(0, 0, 14, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = '20px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(icon, 0, 1);
  ctx.textBaseline = 'alphabetic';

  ctx.restore();

  drawPowerPill(ctx, x, y - 22 * s + bob, label, bg, border);
}

function drawRoom(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  room: RoomState,
  rect: Rect,
  colors: ReturnType<typeof getTowerColors>,
  fx: RenderFX,
  locked: boolean
): void {
  const isHovered =
    fx.drag.hoveredRoomId === room.id || (!fx.drag.active && fx.hoverRoomId === room.id);
  const isHint = fx.hintRoomId === room.id && fx.hintTimer > 0;
  const reachable = isRoomReachable(state, room.id);

  // Room interior arch
  roundRect(ctx, rect.x, rect.y, rect.w, rect.h, 7);
  ctx.fillStyle = room.cleared ? 'rgba(15, 23, 42, 0.55)' : colors.roomBg;
  ctx.fill();

  // Room frame
  if (isHint) {
    const pulse = 0.6 + 0.4 * Math.sin(fx.time * 9);
    ctx.strokeStyle = `rgba(250, 204, 21, ${pulse.toFixed(2)})`;
    ctx.lineWidth = 3;
  } else if (isHovered && reachable) {
    const prev = previewAttack(state, room.id);
    ctx.strokeStyle = prev.outcome === 'defeat' ? '#ef4444' : '#34d399';
    ctx.lineWidth = 2.5;
  } else {
    ctx.strokeStyle = room.cleared ? 'rgba(96, 165, 250, 0.25)' : 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1.2;
  }
  ctx.stroke();

  // Subtle floor plank
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fillRect(rect.x + 2, rect.y + rect.h - 6, rect.w - 4, 4);

  // Wall torch in uncleared rooms
  if (!room.cleared && !locked) {
    drawTorch(ctx, rect.x + 10, rect.y + 18, fx.time);
  }

  if (room.cleared) {
    // Subtle checkmark if hero is not standing here
    const heroHere =
      state.heroLocation?.towerIndex === room.towerIndex &&
      state.heroLocation?.floorIndex === room.floorIndex;
    if (!heroHere) {
      ctx.fillStyle = 'rgba(147, 197, 253, 0.28)';
      ctx.font = '700 14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('✓', rect.cx, rect.cy + 5);
    }
    return;
  }

  // Draw room entities (1 or 2 side-by-side)
  const count = room.entities.length;
  const compact = count > 1 || rect.w < 92;
  room.entities.forEach((entity, idx) => {
    const ex =
      count === 1
        ? rect.cx
        : rect.x + (rect.w / (count + 1)) * (idx + 1) + (idx === 0 ? -4 : 4);
    const ey = rect.cy + 11;
    if (entity.type === 'monster') {
      drawMonsterSprite(ctx, ex, ey, entity.kind, entity.value, fx.time, compact);
    } else {
      drawRelicOrTrap(ctx, ex, ey, entity, fx.time, compact);
    }
  });

  // Locked veil
  if (locked) {
    roundRect(ctx, rect.x, rect.y, rect.w, rect.h, 7);
    ctx.fillStyle = 'rgba(10, 14, 26, 0.55)';
    ctx.fill();
    ctx.fillStyle = '#fbbf24';
    ctx.font = '700 16px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🔒', rect.cx, rect.cy + 6);
  }

  // Hint badge
  if (isHint) {
    const bounce = Math.sin(fx.time * 10) * 3;
    drawPowerPill(ctx, rect.cx, rect.y - 6 + bounce, '▼ 推荐', '#f59e0b', '#fef08a', '#161108');
  }
}

export function renderGame(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  layout: BoardLayout,
  fx: RenderFX
): void {
  ctx.save();

  // Screen shake
  if (fx.shakeTime > 0) {
    const dx = (Math.random() - 0.5) * fx.shakeMag * 2;
    const dy = (Math.random() - 0.5) * fx.shakeMag * 2;
    ctx.translate(dx, dy);
  }

  drawBackdrop(ctx, fx.time);
  drawTopHUD(ctx, state);

  // Draw Hero Home Tower
  const homeColors = getTowerColors('stone', true);
  drawTowerShell(ctx, layout.homeTower, homeColors, '英雄塔', true, false, true, fx.time);
  roundRect(ctx, layout.homeRoom.x, layout.homeRoom.y, layout.homeRoom.w, layout.homeRoom.h, 7);
  ctx.fillStyle = homeColors.roomBg;
  ctx.fill();
  ctx.strokeStyle = 'rgba(96, 165, 250, 0.35)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Draw Enemy Towers & Rooms
  state.towers.forEach((tower, ti) => {
    const tLayout = layout.towers[ti];
    const conquered = isTowerClearedOfMonsters(tower);
    const locked = !isTowerUnlocked(state, ti);
    const colors = getTowerColors(tower.theme, conquered);

    drawTowerShell(ctx, tLayout.rect, colors, tower.name, conquered, locked, false, fx.time);

    tower.rooms.forEach((room, fi) => {
      const rRect = tLayout.rooms[fi].rect;
      drawRoom(ctx, state, room, rRect, colors, fx, locked);
    });
  });

  // Hero position (either leaping, dragging, or standing)
  const anchor = getHeroAnchor(state, layout);
  let heroX = anchor.x;
  let heroY = anchor.y;
  let heroScale = 1;

  if (fx.heroLeap) {
    const p = Math.min(1, fx.heroLeap.t / fx.heroLeap.duration);
    const ease = 1 - Math.pow(1 - p, 3);
    heroX = fx.heroLeap.fromX + (fx.heroLeap.toX - fx.heroLeap.fromX) * ease;
    heroY = fx.heroLeap.fromY + (fx.heroLeap.toY - fx.heroLeap.fromY) * ease - Math.sin(p * Math.PI) * 55;
    heroScale = 1 + Math.sin(p * Math.PI) * 0.18;
  } else if (fx.drag.active) {
    // Draw trajectory arc from anchor to pointer
    ctx.save();
    ctx.strokeStyle = 'rgba(96, 165, 250, 0.75)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(anchor.x, anchor.y - 8);
    const midX = (anchor.x + fx.drag.pointerX) / 2;
    const midY = Math.min(anchor.y, fx.drag.pointerY) - 48;
    ctx.quadraticCurveTo(midX, midY, fx.drag.pointerX, fx.drag.pointerY);
    ctx.stroke();
    ctx.restore();

    heroX = fx.drag.pointerX;
    heroY = fx.drag.pointerY;
    heroScale = 1.08;
  }

  drawHeroSprite(
    ctx,
    heroX,
    heroY,
    state.heroPower,
    state.heroShields,
    state.heroWeaponBonus,
    fx.time,
    heroScale
  );

  // Hover / Drag live combat preview pill
  const activePreviewId = fx.drag.active ? fx.drag.hoveredRoomId : fx.hoverRoomId;
  if (activePreviewId && state.status === 'playing' && isRoomReachable(state, activePreviewId)) {
    const rect = layout.roomRects.get(activePreviewId);
    if (rect) {
      const prev = previewAttack(state, activePreviewId);
      const py = Math.max(88, rect.y - 12);
      if (prev.outcome === 'defeat') {
        const msg = prev.neededPower
          ? `💀 战败 (需 ${formatPower(prev.neededPower)})`
          : '💀 战败';
        drawPowerPill(ctx, rect.cx, py, msg, '#991b1b', '#f87171');
      } else if (prev.shieldUsed) {
        drawPowerPill(ctx, rect.cx, py, `🛡 格挡 → ${formatPower(prev.powerAfter)}`, '#0369a1', '#7dd3fc');
      } else {
        drawPowerPill(
          ctx,
          rect.cx,
          py,
          `⚔ 胜 → ${formatPower(prev.powerAfter)}`,
          '#065f46',
          '#34d399'
        );
      }
    }
  }

  // Slash VFX
  for (const s of fx.slashes) {
    const alpha = Math.max(0, s.life / s.maxLife);
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.strokeStyle = s.color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 4 * alpha + 1;
    ctx.beginPath();
    ctx.arc(0, 0, 26 * (1.2 - alpha * 0.4), -0.9, 0.9);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-22, -18);
    ctx.lineTo(22, 18);
    ctx.stroke();
    ctx.restore();
  }

  // Particles
  for (const p of fx.particles) {
    const alpha = Math.max(0, p.life / p.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.fillStyle = p.color;
    if (p.shape === 'confetti') {
      ctx.fillRect(-p.size, -p.size * 0.5, p.size * 2, p.size);
    } else if (p.shape === 'spark') {
      ctx.fillRect(-p.size * 1.4, -1.5, p.size * 2.8, 3);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Floating numbers
  for (const f of fx.floats) {
    const alpha = Math.min(1, (f.life / f.maxLife) * 1.4);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `900 ${Math.round(17 * f.scale)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.lineWidth = 4;
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
    ctx.restore();
  }

  // Footer hint text on ground
  ctx.fillStyle = 'rgba(203, 213, 225, 0.65)';
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('拖拽英雄或直接点击房间进攻 · 战力高于敌人即可斩杀并吸收', LOGICAL_W / 2, 718);
  ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
  ctx.font = '500 10px system-ui, sans-serif';
  ctx.fillText('🛡 护盾可平局斩杀或抵挡一次陷阱 · 每关均经求解器验证 100% 可通关', LOGICAL_W / 2, 738);

  ctx.restore();
}
