import { sound } from './audio';
import { CAMPAIGN_LEVELS, generateEndlessLevel } from './levels';
import {
  computeLayout,
  createRenderFX,
  formatPower,
  getHeroAnchor,
  LOGICAL_H,
  LOGICAL_W,
  renderGame,
  spawnBurst,
  spawnConfetti,
  spawnFloat,
  updateFX,
} from './render';
import {
  attackRoom,
  calculateStars,
  createGameState,
  getHintRoomId,
  isRoomReachable,
  undoLastMove,
} from './sim';
import { loadSave, persistSave } from './storage';
import type { CampaignSave, GameState, LevelDef } from './types';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const canvasWrap = canvas.parentElement!;

const stageBadgeEl = document.getElementById('stage-badge')!;
const stageNameEl = document.getElementById('stage-name')!;
const btnLevels = document.getElementById('btn-levels') as HTMLButtonElement;
const btnEndless = document.getElementById('btn-endless') as HTMLButtonElement;
const btnMute = document.getElementById('btn-mute') as HTMLButtonElement;
const btnUndo = document.getElementById('btn-undo') as HTMLButtonElement;
const btnHint = document.getElementById('btn-hint') as HTMLButtonElement;
const btnRetry = document.getElementById('btn-retry') as HTMLButtonElement;
const toastEl = document.getElementById('toast')!;

const overlayEl = document.getElementById('overlay')!;
const modalBadgeEl = document.getElementById('modal-badge')!;
const modalTitleEl = document.getElementById('modal-title')!;
const modalStarsEl = document.getElementById('modal-stars')!;
const modalDescEl = document.getElementById('modal-desc')!;
const modalStatsEl = document.getElementById('modal-stats')!;
const modalActionsEl = document.getElementById('modal-actions')!;

const drawerEl = document.getElementById('level-drawer')!;
const drawerCloseBtn = document.getElementById('drawer-close') as HTMLButtonElement;
const levelListEl = document.getElementById('level-list')!;

let save: CampaignSave = loadSave();
sound.setMuted(save.muted);

let mode: 'campaign' | 'endless' = 'campaign';
let campaignIndex = 0;
let endlessStage = Math.max(1, save.endlessBestStage + 1);
let state: GameState = createGameState(CAMPAIGN_LEVELS[0]);
let layout = computeLayout(state);
const fx = createRenderFX();

let toastTimer: number | null = null;
let pointerDown = false;
let dragStarted = false;
let pointerStart = { x: 0, y: 0 };

function showToast(msg: string, duration = 2200): void {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl.classList.add('hidden');
  }, duration);
}

function syncUI(): void {
  if (mode === 'campaign') {
    stageBadgeEl.textContent = `第 ${state.level.index} 关`;
    stageNameEl.textContent = state.level.name;
    btnEndless.classList.remove('active');
  } else {
    stageBadgeEl.textContent = `无尽 #${endlessStage}`;
    stageNameEl.textContent = `最高纪录 #${save.endlessBestStage}`;
    btnEndless.classList.add('active');
  }

  btnMute.textContent = save.muted ? '🔇' : '🔊';
  btnUndo.disabled = state.history.length === 0;
  btnHint.disabled = state.status !== 'playing';
}

function loadLevel(level: LevelDef): void {
  state = createGameState(level);
  layout = computeLayout(state);
  fx.hintRoomId = null;
  fx.hintTimer = 0;
  fx.heroLeap = null;
  fx.drag.active = false;
  fx.drag.hoveredRoomId = null;
  fx.hoverRoomId = null;
  overlayEl.classList.add('hidden');
  syncUI();
}

function startCampaignLevel(idx: number): void {
  mode = 'campaign';
  campaignIndex = Math.max(0, Math.min(CAMPAIGN_LEVELS.length - 1, idx));
  loadLevel(CAMPAIGN_LEVELS[campaignIndex]);
}

function startEndlessStage(stage: number): void {
  mode = 'endless';
  endlessStage = Math.max(1, stage);
  loadLevel(generateEndlessLevel(endlessStage));
}

function resizeCanvas(): void {
  const rect = canvasWrap.getBoundingClientRect();
  const scale = Math.min(rect.width / LOGICAL_W, rect.height / LOGICAL_H);
  const cssW = Math.max(200, Math.floor(LOGICAL_W * scale));
  const cssH = Math.max(360, Math.floor(LOGICAL_H * scale));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  canvas.width = Math.floor(LOGICAL_W * dpr);
  canvas.height = Math.floor(LOGICAL_H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function clientToLogical(clientX: number, clientY: number): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((clientX - rect.left) / rect.width) * LOGICAL_W,
    y: ((clientY - rect.top) / rect.height) * LOGICAL_H,
  };
}

function hitTestRoom(x: number, y: number): string | null {
  for (const [roomId, r] of layout.roomRects.entries()) {
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
      return roomId;
    }
  }
  return null;
}

function isNearHero(x: number, y: number): boolean {
  const anchor = getHeroAnchor(state, layout);
  const dx = x - anchor.x;
  const dy = y - (anchor.y - 6);
  return dx * dx + dy * dy <= 42 * 42;
}

function showResultModal(): void {
  overlayEl.classList.remove('hidden');
  modalActionsEl.innerHTML = '';

  if (state.status === 'victory') {
    const stars = calculateStars(state);
    modalBadgeEl.textContent = mode === 'endless' ? `ENDLESS #${endlessStage} CLEAR` : 'TOWER CONQUERED';
    modalBadgeEl.classList.remove('defeat');
    modalTitleEl.textContent = mode === 'endless' ? `无尽第 ${endlessStage} 层突破！` : `${state.level.name} 征服！`;
    modalStarsEl.textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
    modalDescEl.textContent =
      stars === 3 ? '完美算术路线！零撤销零提示通关！' : '成功斩杀全部守塔强敌，继续向更高战力进发！';
    modalStatsEl.innerHTML = `
      <div class="stat-box"><div class="stat-label">最终战力</div><div class="stat-value" style="color:#60a5fa">${formatPower(state.heroPower)}</div></div>
      <div class="stat-box"><div class="stat-label">总步数 / 得分</div><div class="stat-value">${state.moves} 步 · ${formatPower(state.score)}</div></div>
    `;

    const replayBtn = document.createElement('button');
    replayBtn.className = 'modal-btn';
    replayBtn.textContent = '重玩本关';
    replayBtn.onclick = () => loadLevel(state.level);
    modalActionsEl.appendChild(replayBtn);

    const nextBtn = document.createElement('button');
    nextBtn.className = 'modal-btn gold';
    if (mode === 'endless') {
      nextBtn.textContent = `挑战第 ${endlessStage + 1} 层 →`;
      nextBtn.onclick = () => startEndlessStage(endlessStage + 1);
    } else if (campaignIndex < CAMPAIGN_LEVELS.length - 1) {
      nextBtn.textContent = '下一关 →';
      nextBtn.onclick = () => startCampaignLevel(campaignIndex + 1);
    } else {
      nextBtn.textContent = '进入无尽塔 →';
      nextBtn.onclick = () => startEndlessStage(1);
    }
    modalActionsEl.appendChild(nextBtn);
  } else {
    modalBadgeEl.textContent = 'DEFEAT';
    modalBadgeEl.classList.add('defeat');
    modalTitleEl.textContent = '战力不足，英雄阵亡！';
    modalStarsEl.textContent = '💀';
    modalDescEl.textContent = '别慌！可以立刻撤销刚才那一步，重新规划战力吸收顺序。';
    modalStatsEl.innerHTML = `
      <div class="stat-box"><div class="stat-label">当前战力</div><div class="stat-value" style="color:#f87171">${formatPower(state.heroPower)}</div></div>
      <div class="stat-box"><div class="stat-label">已走步数</div><div class="stat-value">${state.moves} 步</div></div>
    `;

    const undoBtn = document.createElement('button');
    undoBtn.className = 'modal-btn primary';
    undoBtn.textContent = '↩ 撤销上一步';
    undoBtn.onclick = () => {
      handleUndo();
      overlayEl.classList.add('hidden');
    };
    modalActionsEl.appendChild(undoBtn);

    const retryBtn = document.createElement('button');
    retryBtn.className = 'modal-btn';
    retryBtn.textContent = '↻ 重开本关';
    retryBtn.onclick = () => loadLevel(state.level);
    modalActionsEl.appendChild(retryBtn);
  }
}

function executeAttack(roomId: string): void {
  if (state.status !== 'playing') return;
  if (!isRoomReachable(state, roomId)) {
    showToast('该塔楼尚未解锁，请先清除前置塔楼的敌人！');
    return;
  }

  const from = getHeroAnchor(state, layout);
  const targetRect = layout.roomRects.get(roomId);
  if (!targetRect) return;

  const ev = attackRoom(state, roomId);
  if (!ev) return;

  fx.hintRoomId = null;
  fx.hintTimer = 0;

  // Trigger leap animation
  fx.heroLeap = {
    fromX: from.x,
    fromY: from.y,
    toX: targetRect.cx,
    toY: targetRect.cy + 10,
    t: 0,
    duration: 0.22,
  };

  if (ev.outcome === 'defeat') {
    sound.playDefeat();
    fx.shakeTime = 0.28;
    fx.shakeMag = 7;
    spawnBurst(fx, targetRect.cx, targetRect.cy, '#ef4444', 18, 'spark');
    spawnFloat(fx, targetRect.cx, targetRect.cy - 18, 'DEFEAT!', '#f87171', 1.2);
    syncUI();
    window.setTimeout(() => {
      if (state.status === 'defeat') showResultModal();
    }, 360);
    return;
  }

  // Victory or survive VFX & SFX
  const delta = ev.powerAfter - ev.powerBefore;
  const isBossKill = ev.slainMonsters.includes('dragon') || ev.slainMonsters.includes('demon');

  if (ev.slainMonsters.length > 0) {
    fx.slashes.push({
      x: targetRect.cx,
      y: targetRect.cy,
      life: 0.24,
      maxLife: 0.24,
      color: isBossKill ? '#fbbf24' : '#38bdf8',
    });
    fx.hitstop = isBossKill ? 0.08 : 0.04;
    fx.shakeTime = isBossKill ? 0.28 : 0.12;
    fx.shakeMag = isBossKill ? 8 : 3.5;
    spawnBurst(fx, targetRect.cx, targetRect.cy, isBossKill ? '#fbbf24' : '#f87171', isBossKill ? 28 : 14);
    sound.playSlash();
  }

  if (ev.shieldUsed) {
    sound.playShieldBlock();
    spawnBurst(fx, targetRect.cx, targetRect.cy, '#38bdf8', 14);
    spawnFloat(fx, targetRect.cx, targetRect.cy - 36, '🛡 格挡!', '#7dd3fc', 1.0);
  }

  if (ev.triggeredMultiplier) {
    sound.playMultiplier();
    spawnBurst(fx, targetRect.cx, targetRect.cy, '#facc15', 18);
  } else if (ev.pickedSword || ev.pickedShield || (delta > 0 && ev.slainMonsters.length === 0)) {
    sound.playPowerUp();
    spawnBurst(fx, targetRect.cx, targetRect.cy, '#34d399', 14);
  } else if (ev.triggeredTrap && !ev.shieldUsed) {
    sound.playTrap();
    spawnBurst(fx, targetRect.cx, targetRect.cy, '#c084fc', 14);
  }

  if (delta > 0) {
    spawnFloat(
      fx,
      targetRect.cx,
      targetRect.cy - 14,
      `+${formatPower(delta)}!`,
      ev.triggeredMultiplier ? '#fde047' : '#34d399',
      ev.triggeredMultiplier || isBossKill ? 1.25 : 1.0
    );
  } else if (delta < 0) {
    spawnFloat(fx, targetRect.cx, targetRect.cy - 14, `${formatPower(delta)}`, '#d8b4fe', 1.05);
  }

  if (ev.towerConquered && ev.outcome !== 'victory') {
    spawnFloat(fx, targetRect.cx, targetRect.cy - 44, '👑 塔楼已征服!', '#fde68a', 1.1);
  }

  if (ev.outcome === 'victory') {
    sound.playVictory();
    spawnConfetti(fx);
    const stars = calculateStars(state);
    if (mode === 'campaign') {
      save.stars[state.level.id] = Math.max(save.stars[state.level.id] ?? 0, stars);
      save.bestPower[state.level.id] = Math.max(save.bestPower[state.level.id] ?? 0, state.heroPower);
    } else {
      save.endlessBestStage = Math.max(save.endlessBestStage, endlessStage);
    }
    persistSave(save);
    window.setTimeout(() => {
      if (state.status === 'victory') showResultModal();
    }, 520);
  }

  syncUI();
}

function handleUndo(): void {
  if (undoLastMove(state)) {
    sound.playUndo();
    fx.hintRoomId = null;
    fx.hintTimer = 0;
    fx.heroLeap = null;
    syncUI();
  }
}

function handleHint(): void {
  if (state.status !== 'playing') return;
  const hintId = getHintRoomId(state);
  if (!hintId) {
    sound.playTrap();
    showToast('当前路线已无解，建议点击「撤销」回退一步！', 3000);
    return;
  }
  state.hintsUsed += 1;
  fx.hintRoomId = hintId;
  fx.hintTimer = 4.5;
  sound.playHint();
  showToast('已标出求解器推荐的必胜下一步！', 2000);
}

function renderLevelDrawer(): void {
  levelListEl.innerHTML = '';
  CAMPAIGN_LEVELS.forEach((lvl, idx) => {
    const stars = save.stars[lvl.id] ?? 0;
    const best = save.bestPower[lvl.id];
    const item = document.createElement('button');
    item.className = `level-item${mode === 'campaign' && campaignIndex === idx ? ' current' : ''}`;
    item.innerHTML = `
      <div class="level-meta">
        <span class="level-title">第 ${lvl.index} 关 · ${lvl.name}</span>
        <span class="level-sub">${lvl.subtitle} · 初始战力 ${lvl.startPower}</span>
      </div>
      <div class="level-right">
        <div>${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</div>
        ${best ? `<div style="font-size:10px;color:#93c5fd">最高 ${formatPower(best)}</div>` : ''}
      </div>
    `;
    item.onclick = () => {
      drawerEl.classList.add('hidden');
      startCampaignLevel(idx);
    };
    levelListEl.appendChild(item);
  });
}

// Pointer events: supports BOTH Drag-and-Drop Hero AND Direct Click-to-Attack!
canvas.addEventListener('pointerdown', (e) => {
  if (state.status !== 'playing') return;
  canvas.setPointerCapture(e.pointerId);
  const pt = clientToLogical(e.clientX, e.clientY);
  pointerDown = true;
  dragStarted = false;
  pointerStart = pt;

  if (isNearHero(pt.x, pt.y)) {
    fx.drag.active = true;
    fx.drag.pointerX = pt.x;
    fx.drag.pointerY = pt.y;
    fx.drag.hoveredRoomId = hitTestRoom(pt.x, pt.y);
    dragStarted = true;
  }
});

canvas.addEventListener('pointermove', (e) => {
  const pt = clientToLogical(e.clientX, e.clientY);
  const hit = hitTestRoom(pt.x, pt.y);

  if (pointerDown) {
    const dist = Math.hypot(pt.x - pointerStart.x, pt.y - pointerStart.y);
    if (!dragStarted && dist > 10) {
      dragStarted = true;
      fx.drag.active = true;
    }
    if (fx.drag.active) {
      fx.drag.pointerX = pt.x;
      fx.drag.pointerY = pt.y;
      fx.drag.hoveredRoomId = hit;
    }
  } else {
    fx.hoverRoomId = hit;
  }
});

canvas.addEventListener('pointerup', (e) => {
  if (!pointerDown) return;
  pointerDown = false;
  const pt = clientToLogical(e.clientX, e.clientY);
  const hit = hitTestRoom(pt.x, pt.y);

  const wasDragging = fx.drag.active;
  fx.drag.active = false;
  fx.drag.hoveredRoomId = null;

  if (hit) {
    executeAttack(hit);
  } else if (!wasDragging) {
    fx.hoverRoomId = null;
  }
});

canvas.addEventListener('pointerleave', () => {
  fx.hoverRoomId = null;
});

// Buttons
btnUndo.addEventListener('click', handleUndo);
btnHint.addEventListener('click', handleHint);
btnRetry.addEventListener('click', () => loadLevel(state.level));

btnLevels.addEventListener('click', () => {
  renderLevelDrawer();
  drawerEl.classList.remove('hidden');
});

drawerCloseBtn.addEventListener('click', () => drawerEl.classList.add('hidden'));
drawerEl.addEventListener('click', (e) => {
  if (e.target === drawerEl) drawerEl.classList.add('hidden');
});

btnEndless.addEventListener('click', () => {
  if (mode === 'endless') {
    startCampaignLevel(campaignIndex);
  } else {
    startEndlessStage(Math.max(1, save.endlessBestStage + 1));
  }
});

btnMute.addEventListener('click', () => {
  save.muted = !save.muted;
  sound.setMuted(save.muted);
  persistSave(save);
  syncUI();
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'z' || e.key === 'Z' || e.key === 'Backspace') {
    handleUndo();
  } else if (e.key === 'h' || e.key === 'H') {
    handleHint();
  } else if (e.key === 'r' || e.key === 'R') {
    loadLevel(state.level);
  }
});

window.addEventListener('resize', resizeCanvas);
resizeCanvas();
syncUI();

let lastTs = performance.now();
function loop(ts: number): void {
  const dt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;
  updateFX(fx, dt);
  renderGame(ctx, state, layout, fx);
  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
