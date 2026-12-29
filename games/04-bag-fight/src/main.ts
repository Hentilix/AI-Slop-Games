import { SoundEngine } from './audio';
import {
  LAYOUT,
  LOGICAL_H,
  LOGICAL_W,
  type DragState,
  getCellRect,
  getShopLockRect,
  getShopSlotRect,
  pointInRect,
  renderGame,
  screenToGridAnchor,
} from './renderer';
import {
  GRID_COLS,
  GRID_ROWS,
  buyShopItemAt,
  createInitialState,
  drainEvents,
  expandCell,
  getItemAtCell,
  moveOrMergeGridItem,
  quickBuyShopItem,
  refreshShop,
  rotateGridItem,
  sellGridItem,
  startBattle,
  stepSimulation,
  toggleShopLock,
} from './sim';
import { loadSave, recordRunProgress, writeSave } from './storage';
import type { GameState } from './types';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;

const overlayEl = document.getElementById('overlay') as HTMLDivElement;
const modalBadgeEl = document.getElementById('modal-badge') as HTMLDivElement;
const modalTitleEl = document.getElementById('modal-title') as HTMLHeadingElement;
const modalDescEl = document.getElementById('modal-desc') as HTMLParagraphElement;
const modalStatsEl = document.getElementById('modal-stats') as HTMLDivElement;
const modalActionsEl = document.getElementById('modal-actions') as HTMLDivElement;

let saveData = loadSave();
const sound = new SoundEngine(saveData.muted);
let state: GameState = createInitialState(Date.now() & 0x7fffffff);

let speedMult: 1 | 2 = 1;
let paused = false;
let selectedItemId: string | null = null;
let drag: DragState | null = null;
let dragStartX = 0;
let dragStartY = 0;
let modalShownForPhase: string | null = null;

function resizeCanvas(): void {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const pad = vw < 500 ? 6 : 18;
  const scale = Math.min((vw - pad * 2) / LOGICAL_W, (vh - pad * 2) / LOGICAL_H);
  const cssW = Math.max(260, Math.floor(LOGICAL_W * scale));
  const cssH = Math.max(460, Math.floor(LOGICAL_H * scale));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  canvas.width = Math.round(LOGICAL_W * dpr);
  canvas.height = Math.round(LOGICAL_H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function clientToLogical(e: PointerEvent): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((e.clientX - rect.left) / rect.width) * LOGICAL_W,
    y: ((e.clientY - rect.top) / rect.height) * LOGICAL_H,
  };
}

function restartGame(): void {
  state = createInitialState(Date.now() & 0x7fffffff);
  selectedItemId = null;
  drag = null;
  paused = false;
  modalShownForPhase = null;
  overlayEl.classList.add('hidden');
}

function showEndModal(won: boolean): void {
  saveData = recordRunProgress(saveData, state.wave, state.score, won);
  modalBadgeEl.textContent = won ? 'VICTORY · 守城成功' : 'DEFEAT · 城门失守';
  modalTitleEl.textContent = won ? '黑曜霸主已被击溃！' : `止步第 ${state.wave} 波`;
  modalDescEl.textContent = won
    ? '你的背包构筑与星级联动完美抵御了全部 10 波怪潮！'
    : '尝试多用二合一合成高阶武器，并用疾风宝石/熔炉符文叠加相邻加成。';

  modalStatsEl.innerHTML = `
    <div class="stat-box"><div class="stat-label">最终波次</div><div class="stat-value">W${state.wave}/${state.maxWaves}</div></div>
    <div class="stat-box"><div class="stat-label">本局得分</div><div class="stat-value">${state.score}</div></div>
    <div class="stat-box"><div class="stat-label">击杀怪物</div><div class="stat-value">${state.totalKills}</div></div>
    <div class="stat-box"><div class="stat-label">合成次数</div><div class="stat-value">${state.totalMerges}</div></div>
  `;

  modalActionsEl.innerHTML = '';
  const retryBtn = document.createElement('button');
  retryBtn.className = 'btn btn-primary';
  retryBtn.textContent = won ? '再来一局' : '重新挑战';
  retryBtn.addEventListener('click', () => {
    sound.playBuy();
    restartGame();
  });
  modalActionsEl.appendChild(retryBtn);
  overlayEl.classList.remove('hidden');
}

function handleHudClick(px: number, py: number): boolean {
  if (pointInRect(px, py, LAYOUT.speedBtn)) {
    speedMult = speedMult === 1 ? 2 : 1;
    sound.playRotate();
    return true;
  }
  if (pointInRect(px, py, LAYOUT.pauseBtn)) {
    paused = !paused;
    sound.playRotate();
    return true;
  }
  if (pointInRect(px, py, LAYOUT.muteBtn)) {
    const nextMuted = !sound.isMuted();
    sound.setMuted(nextMuted);
    saveData = { ...saveData, muted: nextMuted };
    writeSave(saveData);
    return true;
  }
  if (pointInRect(px, py, LAYOUT.resetBtn)) {
    sound.playRotate();
    restartGame();
    return true;
  }
  return false;
}

function handleActionBarClick(px: number, py: number): boolean {
  if (pointInRect(px, py, LAYOUT.fightBtn)) {
    if (state.phase === 'prep') {
      selectedItemId = null;
      startBattle(state);
      return true;
    }
    if (state.phase === 'battle') {
      speedMult = speedMult === 1 ? 2 : 1;
      sound.playRotate();
      return true;
    }
  }

  if (state.phase !== 'prep') return false;

  if (pointInRect(px, py, LAYOUT.refreshBtn)) {
    if (!refreshShop(state)) sound.playError();
    return true;
  }
  if (pointInRect(px, py, LAYOUT.rotateBtn)) {
    if (selectedItemId && rotateGridItem(state, selectedItemId)) {
      sound.playRotate();
    } else {
      sound.playError();
    }
    return true;
  }
  if (pointInRect(px, py, LAYOUT.sellBtn)) {
    if (selectedItemId) {
      const refunded = sellGridItem(state, selectedItemId);
      if (refunded > 0) {
        selectedItemId = null;
      } else {
        sound.playError();
      }
    }
    return true;
  }

  return false;
}

function findGridCellAtPoint(px: number, py: number): { col: number; row: number } | null {
  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLS; c++) {
      if (pointInRect(px, py, getCellRect(c, r))) {
        return { col: c, row: r };
      }
    }
  }
  return null;
}

canvas.addEventListener('pointerdown', (e) => {
  sound.unlock();
  const { x, y } = clientToLogical(e);

  if (handleHudClick(x, y)) return;
  if (paused || state.phase === 'victory' || state.phase === 'defeat') return;
  if (handleActionBarClick(x, y)) return;

  if (state.phase !== 'prep') return;

  // Check Shop lock buttons or start drag from shop
  for (let i = 0; i < 3; i++) {
    const slot = state.shop[i];
    if (!slot || slot.sold) continue;
    if (pointInRect(x, y, getShopLockRect(i))) {
      toggleShopLock(state, i);
      sound.playRotate();
      return;
    }
    if (pointInRect(x, y, getShopSlotRect(i))) {
      if (state.gold < slot.cost) {
        sound.playError();
        return;
      }
      drag = {
        source: 'shop',
        shopIndex: i,
        defId: slot.defId,
        tier: slot.tier,
        rotation: 0,
        pointerX: x,
        pointerY: y,
        moved: false,
      };
      dragStartX = x;
      dragStartY = y;
      sound.playPickup();
      canvas.setPointerCapture(e.pointerId);
      return;
    }
  }

  // Check Grid click (expandable cell or item drag)
  const cell = findGridCellAtPoint(x, y);
  if (cell) {
    if (!state.unlocked[cell.row][cell.col]) {
      if (expandCell(state, cell.col, cell.row)) {
        selectedItemId = null;
      }
      return;
    }

    const item = getItemAtCell(state, cell.col, cell.row);
    if (item) {
      selectedItemId = item.id;
      drag = {
        source: 'grid',
        itemId: item.id,
        defId: item.defId,
        tier: item.tier,
        rotation: item.rotation,
        pointerX: x,
        pointerY: y,
        moved: false,
      };
      dragStartX = x;
      dragStartY = y;
      sound.playPickup();
      canvas.setPointerCapture(e.pointerId);
      return;
    }
  }

  selectedItemId = null;
});

canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const { x, y } = clientToLogical(e);
  drag.pointerX = x;
  drag.pointerY = y;
  if (!drag.moved && Math.hypot(x - dragStartX, y - dragStartY) > 7) {
    drag.moved = true;
  }
});

function finishDrag(e: PointerEvent): void {
  if (!drag) return;
  const current = drag;
  drag = null;

  if (canvas.hasPointerCapture(e.pointerId)) {
    canvas.releasePointerCapture(e.pointerId);
  }

  const { x, y } = clientToLogical(e);

  // Quick tap on shop card -> auto buy / auto merge
  if (current.source === 'shop' && !current.moved && current.shopIndex !== undefined) {
    const res = quickBuyShopItem(state, current.shopIndex);
    if (res === 'invalid') sound.playError();
    return;
  }

  // Quick tap on grid item -> keep selected (if already selected, nothing extra needed)
  if (current.source === 'grid' && !current.moved) {
    return;
  }

  // Drag grid item to Sell button or Shop tray -> sell!
  if (
    current.source === 'grid' &&
    current.itemId &&
    (pointInRect(x, y, LAYOUT.sellBtn) || pointInRect(x, y, LAYOUT.shopTray))
  ) {
    sellGridItem(state, current.itemId);
    selectedItemId = null;
    return;
  }

  const anchor = screenToGridAnchor(x, y, current.defId, current.rotation);
  if (!anchor) {
    sound.playError();
    return;
  }

  if (current.source === 'grid' && current.itemId) {
    const res = moveOrMergeGridItem(state, current.itemId, anchor.col, anchor.row, current.rotation);
    if (res === 'moved') {
      sound.playPlace();
    } else if (res === 'merged') {
      selectedItemId = null;
    } else {
      sound.playError();
    }
  } else if (current.source === 'shop' && current.shopIndex !== undefined) {
    const res = buyShopItemAt(state, current.shopIndex, anchor.col, anchor.row, current.rotation);
    if (res === 'invalid') {
      sound.playError();
    }
  }
}

canvas.addEventListener('pointerup', finishDrag);
canvas.addEventListener('pointercancel', finishDrag);

window.addEventListener('keydown', (e) => {
  if (e.key === 'r' || e.key === 'R') {
    if (drag) {
      drag.rotation = drag.rotation === 0 ? 1 : 0;
      sound.playRotate();
    } else if (state.phase === 'prep' && selectedItemId) {
      if (rotateGridItem(state, selectedItemId)) {
        sound.playRotate();
      } else {
        sound.playError();
      }
    }
  } else if (e.key === ' ') {
    e.preventDefault();
    if (state.phase === 'prep' && !paused) {
      selectedItemId = null;
      startBattle(state);
    } else if (state.phase === 'battle') {
      paused = !paused;
    }
  } else if (e.key === '1') {
    speedMult = 1;
  } else if (e.key === '2') {
    speedMult = 2;
  } else if (e.key === 'm' || e.key === 'M') {
    const nextMuted = !sound.isMuted();
    sound.setMuted(nextMuted);
    saveData = { ...saveData, muted: nextMuted };
    writeSave(saveData);
  }
});

window.addEventListener('resize', resizeCanvas);
resizeCanvas();

let lastTs = performance.now();

function frame(ts: number): void {
  const rawDt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
  lastTs = ts;

  if (!paused) {
    const steps = state.phase === 'battle' ? speedMult : 1;
    for (let i = 0; i < steps; i++) {
      stepSimulation(state, rawDt);
    }
  }

  const events = drainEvents(state);
  sound.playEvents(events);

  // Track best wave progress live
  if (state.wave > saveData.bestWave) {
    saveData = { ...saveData, bestWave: state.wave };
    writeSave(saveData);
  }

  if ((state.phase === 'victory' || state.phase === 'defeat') && modalShownForPhase !== state.phase) {
    modalShownForPhase = state.phase;
    showEndModal(state.phase === 'victory');
  }

  renderGame(ctx, state, {
    drag,
    selectedItemId,
    speedMult,
    paused,
    muted: sound.isMuted(),
    bestWave: saveData.bestWave,
    nowSec: ts / 1000,
  });

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
