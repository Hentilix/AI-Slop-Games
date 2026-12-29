import { SoundEngine } from './audio.ts';
import { LEVELS } from './levels.ts';
import { getHoveredQueueColumn, hitTest, renderGame } from './renderer.ts';
import {
  calculateStars,
  createLevelState,
  deployFromColumn,
  stepSim,
  toggleSpeed,
  useExpandSlot,
  useRainbowAnts,
  useShuffleQueue,
} from './sim.ts';
import { loadSave, recordLevelClear, updateMuted } from './storage.ts';
import { LAYOUT, type SimState } from './types.ts';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;

const overlayEl = document.getElementById('overlay') as HTMLDivElement;
const modalBadge = document.getElementById('modal-badge') as HTMLDivElement;
const modalTitle = document.getElementById('modal-title') as HTMLHeadingElement;
const modalStars = document.getElementById('modal-stars') as HTMLDivElement;
const modalDesc = document.getElementById('modal-desc') as HTMLParagraphElement;
const modalStats = document.getElementById('modal-stats') as HTMLDivElement;
const modalActions = document.getElementById('modal-actions') as HTMLDivElement;

const drawerEl = document.getElementById('level-drawer') as HTMLDivElement;
const drawerClose = document.getElementById('drawer-close') as HTMLButtonElement;
const levelListEl = document.getElementById('level-list') as HTMLDivElement;

let saveData = loadSave();
const sound = new SoundEngine(saveData.muted);
let state: SimState = createLevelState(1);
let modalShownForStatus: string | null = null;

const FIXED_DT = 1 / 60;
let accumulator = 0;
let modalTimerId: number | undefined;

function resizeCanvas(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const scale = Math.min(vw / LAYOUT.worldW, vh / LAYOUT.worldH);
  const cssW = Math.floor(LAYOUT.worldW * scale);
  const cssH = Math.floor(LAYOUT.worldH * scale);

  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
}

function clientToWorld(clientX: number, clientY: number): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((clientX - rect.left) * LAYOUT.worldW) / rect.width,
    y: ((clientY - rect.top) * LAYOUT.worldH) / rect.height,
  };
}

function startLevel(levelId: number): void {
  window.clearTimeout(modalTimerId);
  modalTimerId = undefined;
  accumulator = 0;
  lastTime = performance.now();
  state = createLevelState(levelId);
  modalShownForStatus = null;
  overlayEl.classList.add('hidden');
  drawerEl.classList.add('hidden');
}

function openLevelDrawer(): void {
  window.clearTimeout(modalTimerId);
  modalTimerId = undefined;
  overlayEl.classList.add('hidden');
  levelListEl.innerHTML = '';
  for (const lvl of LEVELS) {
    const rec = saveData.records[lvl.id];
    const btn = document.createElement('button');
    btn.className = `level-item${lvl.id === state.levelId ? ' active' : ''}`;
    const stars = rec ? '★'.repeat(rec.stars) + '☆'.repeat(3 - rec.stars) : '☆☆☆';
    const best = rec ? `${rec.bestSeconds.toFixed(1)}s` : '未通关';
    btn.innerHTML = `
      <div class="level-item-main">
        <span class="level-num">L${lvl.id}</span>
        <div>
          <div class="level-name">${lvl.name}</div>
          <div class="level-sub">${lvl.subtitle}</div>
        </div>
      </div>
      <div class="level-meta">
        <div class="level-stars">${stars}</div>
        <div class="level-best">${best}</div>
      </div>
    `;
    btn.addEventListener('click', () => {
      sound.unlock();
      startLevel(lvl.id);
    });
    levelListEl.appendChild(btn);
  }
  drawerEl.classList.remove('hidden');
}

function prepareResultModal(kind: 'victory' | 'defeat'): void {
  modalActions.innerHTML = '';

  if (kind === 'victory') {
    const stars = calculateStars(state);
    modalBadge.textContent = 'LEVEL COMPLETE';
    modalBadge.className = 'modal-badge victory';
    modalTitle.textContent = `L${state.levelId} · ${state.levelName} 已搬空！`;
    modalStars.textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
    modalStars.style.display = 'block';
    modalDesc.textContent = '所有像素已被蚁群全部搬回蚁穴，干得漂亮！';
    modalStats.innerHTML = `
      <span>用时 <b>${state.elapsed.toFixed(1)}s</b></span>
      <span>像素 <b>${state.totalPixels}</b></span>
      <span>道具 <b>${state.usedPowerups}</b></span>
    `;

    const hasNext = state.levelId < LEVELS.length;
    if (hasNext) {
      const nextBtn = document.createElement('button');
      nextBtn.className = 'btn primary';
      nextBtn.textContent = `下一关：L${state.levelId + 1} →`;
      nextBtn.onclick = () => startLevel(state.levelId + 1);
      modalActions.appendChild(nextBtn);
    }

    const replayBtn = document.createElement('button');
    replayBtn.className = 'btn secondary';
    replayBtn.textContent = '重玩本关';
    replayBtn.onclick = () => startLevel(state.levelId);
    modalActions.appendChild(replayBtn);

    const listBtn = document.createElement('button');
    listBtn.className = 'btn ghost';
    listBtn.textContent = '全部关卡';
    listBtn.onclick = openLevelDrawer;
    modalActions.appendChild(listBtn);
  } else {
    modalBadge.textContent = 'NO MOVES';
    modalBadge.className = 'modal-badge defeat';
    modalTitle.textContent = '没有可用的部署组合了';
    modalStars.style.display = 'none';
    modalDesc.textContent = '当前画板外围没有可匹配槽位颜色的暴露像素，调整派盒顺序再试一次吧。';
    modalStats.innerHTML = `
      <span>已完成 <b>${Math.round((state.deliveredPixels / state.totalPixels) * 100)}%</b></span>
      <span>用时 <b>${state.elapsed.toFixed(1)}s</b></span>
    `;

    const retryBtn = document.createElement('button');
    retryBtn.className = 'btn primary';
    retryBtn.textContent = '立即重开 ↻';
    retryBtn.onclick = () => startLevel(state.levelId);
    modalActions.appendChild(retryBtn);
  }
}

canvas.addEventListener('pointerdown', (e) => {
  sound.unlock();
  const { x, y } = clientToWorld(e.clientX, e.clientY);
  const hit = hitTest(state, x, y);
  if (!hit) return;

  switch (hit.kind) {
    case 'queue_col':
      if (hit.index !== undefined) {
        deployFromColumn(state, hit.index);
      }
      break;
    case 'speed':
      toggleSpeed(state);
      break;
    case 'levels':
      openLevelDrawer();
      break;
    case 'mute': {
      const nextMuted = !sound.isMuted();
      sound.setMuted(nextMuted);
      saveData = updateMuted(nextMuted);
      break;
    }
    case 'restart':
      startLevel(state.levelId);
      break;
    case 'powerup_expand':
      useExpandSlot(state);
      break;
    case 'powerup_shuffle':
      useShuffleQueue(state);
      break;
    case 'powerup_rainbow':
      useRainbowAnts(state);
      break;
  }
});

let mouse: { clientX: number; clientY: number } | null = null;

function refreshHover(): void {
  if (!mouse) return;
  const { x, y } = clientToWorld(mouse.clientX, mouse.clientY);
  state.hoverColumn = getHoveredQueueColumn(state, x, y);
  canvas.style.cursor = hitTest(state, x, y) ? 'pointer' : 'default';
}

canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  mouse = { clientX: e.clientX, clientY: e.clientY };
  refreshHover();
});

canvas.addEventListener('pointerleave', () => {
  mouse = null;
  state.hoverColumn = null;
  canvas.style.cursor = 'default';
});

function closeLevelDrawer(): void {
  drawerEl.classList.add('hidden');
  if (state.status === 'victory' || state.status === 'defeat') overlayEl.classList.remove('hidden');
}

drawerClose.addEventListener('click', closeLevelDrawer);

drawerEl.addEventListener('click', (e) => {
  if (e.target === drawerEl) closeLevelDrawer();
});

window.addEventListener('keydown', (e) => {
  if (!drawerEl.classList.contains('hidden')) {
    if (e.key === 'Escape') closeLevelDrawer();
    return;
  }
  if (!overlayEl.classList.contains('hidden')) return;

  if (e.key >= '1' && e.key <= '4') {
    sound.unlock();
    deployFromColumn(state, Number(e.key) - 1);
  } else if (e.key === ' ') {
    e.preventDefault();
    toggleSpeed(state);
  } else if (e.key.toLowerCase() === 'r') {
    startLevel(state.levelId);
  } else if (e.key.toLowerCase() === 'm') {
    const nextMuted = !sound.isMuted();
    sound.setMuted(nextMuted);
    saveData = updateMuted(nextMuted);
  }
});

window.addEventListener('resize', resizeCanvas);
resizeCanvas();

let lastTime = performance.now();

function loop(now: number): void {
  accumulator += Math.min(Math.max(0, now - lastTime) / 1000, 0.25);
  lastTime = now;

  while (accumulator >= FIXED_DT) {
    stepSim(state, FIXED_DT);
    accumulator -= FIXED_DT;
  }
  if (state.events.length > 0) {
    sound.handleEvents(state.events);
    state.events.length = 0;
  }

  if (
    (state.status === 'victory' || state.status === 'defeat') &&
    modalShownForStatus !== state.status
  ) {
    const result = state.status;
    modalShownForStatus = result;
    if (result === 'victory') {
      saveData = recordLevelClear(state.levelId, calculateStars(state), state.elapsed);
    }
    prepareResultModal(result);
    if (drawerEl.classList.contains('hidden')) {
      modalTimerId = window.setTimeout(() => {
        modalTimerId = undefined;
        overlayEl.classList.remove('hidden');
      }, 360);
    }
  }

  refreshHover();
  ctx.save();
  const scaleX = canvas.width / LAYOUT.worldW;
  const scaleY = canvas.height / LAYOUT.worldH;
  ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
  renderGame(ctx, state, sound.isMuted(), now / 1000);
  ctx.restore();

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
