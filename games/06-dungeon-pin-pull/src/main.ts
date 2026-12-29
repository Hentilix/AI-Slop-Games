import { SoundEngine } from './audio.ts';
import { LEVELS, WORLD_HEIGHT, WORLD_WIDTH } from './levels.ts';
import { DungeonRenderer } from './renderer.ts';
import {
  consumeEvents,
  createSim,
  FIXED_DT,
  getHintPinId,
  hitTestPin,
  pullPin,
  stepSim,
} from './sim.ts';
import type { FailReason, SimState } from './types.ts';

const STORAGE_KEY = 'dungeon-pin-pull-progress-v1';

interface ProgressData {
  completed: number[];
  currentLevel: number;
}

function loadProgress(): ProgressData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { completed: [], currentLevel: 1 };
    const parsed = JSON.parse(raw) as Partial<ProgressData>;
    const completed = Array.isArray(parsed.completed)
      ? parsed.completed.filter((n): n is number => typeof n === 'number')
      : [];
    const currentLevel =
      typeof parsed.currentLevel === 'number' &&
      parsed.currentLevel >= 1 &&
      parsed.currentLevel <= LEVELS.length
        ? parsed.currentLevel
        : 1;
    return { completed, currentLevel };
  } catch {
    return { completed: [], currentLevel: 1 };
  }
}

function saveProgress(data: ProgressData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

function failReasonCopy(reason: FailReason): { title: string; desc: string } {
  switch (reason) {
    case 'hero_burned':
      return {
        title: '勇者被岩浆吞没！',
        desc: '滚烫的岩浆流到了勇者身上。试着避开岩浆，或先用水流将其冷却成黑曜石。',
      };
    case 'hero_crushed':
      return {
        title: '勇者被巨石砸扁！',
        desc: '巨石顺着通道滚落到了勇者头顶。先把巨石引导到安全落坑再拆桥吧。',
      };
    case 'hero_slain':
      return {
        title: '勇者被哥布林偷袭！',
        desc: '在让勇者接触怪物前，先用岩浆或巨石消灭哥布林！',
      };
    case 'gold_melted':
      return {
        title: '金币在岩浆中融化！',
        desc: '金币掉进未冷却的岩浆里被烧毁了。先用水流将岩浆变成黑曜石再放金币！',
      };
    default:
      return {
        title: '挑战失败',
        desc: '再试一次，换个拉针顺序！',
      };
  }
}

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const hudLevelBadge = document.getElementById('hud-level-badge')!;
const hudLevelName = document.getElementById('hud-level-name')!;
const hudObjective = document.getElementById('hud-objective')!;
const btnLevels = document.getElementById('btn-levels') as HTMLButtonElement;
const btnAudio = document.getElementById('btn-audio') as HTMLButtonElement;
const btnRetry = document.getElementById('btn-retry') as HTMLButtonElement;
const btnHint = document.getElementById('btn-hint') as HTMLButtonElement;

const overlay = document.getElementById('overlay')!;
const modalBadge = document.getElementById('modal-badge')!;
const modalTitle = document.getElementById('modal-title')!;
const modalDesc = document.getElementById('modal-desc')!;
const modalStats = document.getElementById('modal-stats')!;
const modalActions = document.getElementById('modal-actions')!;

const levelDrawer = document.getElementById('level-drawer')!;
const drawerClose = document.getElementById('drawer-close') as HTMLButtonElement;
const levelList = document.getElementById('level-list')!;

// HiDPI canvas setup
const dpr = Math.min(window.devicePixelRatio || 1, 2);
canvas.width = WORLD_WIDTH * dpr;
canvas.height = WORLD_HEIGHT * dpr;
const ctx = canvas.getContext('2d')!;
ctx.scale(dpr, dpr);

const renderer = new DungeonRenderer(canvas, WORLD_WIDTH, WORLD_HEIGHT);
const audio = new SoundEngine();

const progress = loadProgress();
let sim: SimState = createSim(progress.currentLevel);
let hoveredPinId: string | null = null;
let hintActive = false;
let modalShownForStatus: SimState['status'] = 'playing';

// Pointer drag state for pulling pins
let dragPinId: string | null = null;
let dragStartX = 0;
let dragStartY = 0;
let dragPulled = false;

function toWorldCoords(e: PointerEvent): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((e.clientX - rect.left) / rect.width) * WORLD_WIDTH,
    y: ((e.clientY - rect.top) / rect.height) * WORLD_HEIGHT,
  };
}

function loadLevel(levelId: number): void {
  sim = createSim(levelId);
  progress.currentLevel = sim.levelId;
  saveProgress(progress);
  hoveredPinId = null;
  hintActive = false;
  modalShownForStatus = 'playing';
  overlay.classList.add('hidden');
  levelDrawer.classList.add('hidden');
  updateHud();
}

function updateHud(): void {
  hudLevelBadge.textContent = `LEVEL ${sim.level.id} / ${LEVELS.length}`;
  hudLevelName.textContent = sim.level.title;
  hudObjective.textContent = sim.level.objective;
  btnAudio.textContent = audio.isMuted() ? '🔇' : '🔊';
}

function renderLevelDrawer(): void {
  levelList.innerHTML = '';
  for (const lvl of LEVELS) {
    const done = progress.completed.includes(lvl.id);
    const active = lvl.id === sim.levelId;
    const item = document.createElement('button');
    item.className = `level-item${active ? ' active' : ''}`;
    item.innerHTML = `
      <div>
        <div class="level-item-title">${lvl.id}. ${lvl.title}</div>
        <div class="level-item-sub">${lvl.subtitle}</div>
      </div>
      <div class="level-status">${done ? '★ 已通关' : active ? '进行中' : '未通关'}</div>
    `;
    item.addEventListener('click', () => {
      audio.unlock();
      loadLevel(lvl.id);
    });
    levelList.appendChild(item);
  }
}

function showResultModal(): void {
  if (sim.status === 'victory') {
    if (!progress.completed.includes(sim.levelId)) {
      progress.completed.push(sim.levelId);
      saveProgress(progress);
    }
    const hasNext = sim.levelId < LEVELS.length;
    modalBadge.textContent = 'VICTORY';
    modalBadge.classList.remove('defeat');
    modalTitle.textContent = hasNext ? '宝藏到手！' : '全关卡制霸！';
    modalDesc.textContent = hasNext
      ? `第 ${sim.levelId} 关「${sim.level.title}」完美通关，继续深入下一座地牢吧！`
      : '恭喜你解开了全部 8 座地牢的物理拉针谜题，成为真正的宝藏猎人！';
    modalStats.innerHTML = `
      <div class="stat-chip">🪙 金币 ${sim.goldCollected}/${sim.requiredGold}</div>
      <div class="stat-chip">🔑 拉针 ${sim.pinsPulled.length} 次</div>
      <div class="stat-chip">⏱ ${sim.time.toFixed(1)}s</div>
    `;
    modalActions.innerHTML = '';

    const retryBtn = document.createElement('button');
    retryBtn.className = 'action-btn';
    retryBtn.textContent = '重玩本关';
    retryBtn.addEventListener('click', () => loadLevel(sim.levelId));
    modalActions.appendChild(retryBtn);

    const nextBtn = document.createElement('button');
    nextBtn.className = 'action-btn primary';
    nextBtn.textContent = hasNext ? '下一关 →' : '从第 1 关重玩';
    nextBtn.addEventListener('click', () =>
      loadLevel(hasNext ? sim.levelId + 1 : 1),
    );
    modalActions.appendChild(nextBtn);
  } else if (sim.status === 'defeat') {
    const copy = failReasonCopy(sim.failReason);
    modalBadge.textContent = 'DEFEAT';
    modalBadge.classList.add('defeat');
    modalTitle.textContent = copy.title;
    modalDesc.textContent = copy.desc;
    modalStats.innerHTML = `
      <div class="stat-chip">🪙 已收集 ${sim.goldCollected}/${sim.requiredGold}</div>
      <div class="stat-chip">🔑 已拉针 ${sim.pinsPulled.length} 次</div>
    `;
    modalActions.innerHTML = '';

    const hintRetryBtn = document.createElement('button');
    hintRetryBtn.className = 'action-btn';
    hintRetryBtn.textContent = '💡 重玩并提示';
    hintRetryBtn.addEventListener('click', () => {
      loadLevel(sim.levelId);
      hintActive = true;
    });
    modalActions.appendChild(hintRetryBtn);

    const retryBtn = document.createElement('button');
    retryBtn.className = 'action-btn primary';
    retryBtn.textContent = '立即重玩 (R)';
    retryBtn.addEventListener('click', () => loadLevel(sim.levelId));
    modalActions.appendChild(retryBtn);
  }
  overlay.classList.remove('hidden');
}

// Pointer controls (click or drag along pin axis)
canvas.addEventListener('pointerdown', (e) => {
  audio.unlock();
  if (sim.status !== 'playing') return;
  const pt = toWorldCoords(e);
  const pinId = hitTestPin(sim, pt.x, pt.y);
  if (pinId) {
    dragPinId = pinId;
    dragStartX = pt.x;
    dragStartY = pt.y;
    dragPulled = false;
    canvas.setPointerCapture(e.pointerId);
  }
});

canvas.addEventListener('pointermove', (e) => {
  const pt = toWorldCoords(e);
  if (dragPinId && !dragPulled) {
    const pin = sim.pins.find((p) => p.id === dragPinId);
    if (pin && pin.state === 'closed') {
      const dx = pt.x - dragStartX;
      const dy = pt.y - dragStartY;
      const proj = dx * pin.ux + dy * pin.uy;
      if (proj > 12) {
        pullPin(sim, dragPinId);
        dragPulled = true;
        hintActive = false;
      }
    }
    return;
  }
  hoveredPinId = sim.status === 'playing' ? hitTestPin(sim, pt.x, pt.y) : null;
  canvas.style.cursor = hoveredPinId ? 'grab' : 'default';
});

canvas.addEventListener('pointerup', (e) => {
  if (dragPinId) {
    if (!dragPulled && sim.status === 'playing') {
      // Quick click/tap pulls the pin immediately
      pullPin(sim, dragPinId);
      hintActive = false;
    }
    dragPinId = null;
    dragPulled = false;
    if (canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }
  }
});

canvas.addEventListener('pointerleave', () => {
  hoveredPinId = null;
});

// HUD buttons
btnRetry.addEventListener('click', () => {
  audio.unlock();
  loadLevel(sim.levelId);
});

btnHint.addEventListener('click', () => {
  audio.unlock();
  if (sim.status !== 'playing') return;
  hintActive = true;
});

btnAudio.addEventListener('click', () => {
  audio.toggleMute();
  updateHud();
});

btnLevels.addEventListener('click', () => {
  audio.unlock();
  renderLevelDrawer();
  levelDrawer.classList.remove('hidden');
});

drawerClose.addEventListener('click', () => {
  levelDrawer.classList.add('hidden');
});

levelDrawer.addEventListener('click', (e) => {
  if (e.target === levelDrawer) {
    levelDrawer.classList.add('hidden');
  }
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'r' || e.key === 'R') {
    loadLevel(sim.levelId);
  } else if (e.key === 'h' || e.key === 'H') {
    if (sim.status === 'playing') hintActive = true;
  } else if (e.key === 'm' || e.key === 'M') {
    audio.toggleMute();
    updateHud();
  } else if (e.key === 'Escape') {
    levelDrawer.classList.add('hidden');
  }
});

// Fixed-timestep simulation + render loop
updateHud();
let lastTime = performance.now();
let accumulator = 0;
let modalDelay = 0;

function frame(now: number): void {
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;
  accumulator += dt;

  while (accumulator >= FIXED_DT) {
    stepSim(sim, FIXED_DT);
    accumulator -= FIXED_DT;
  }

  const events = consumeEvents(sim);
  for (const evt of events) {
    audio.play(evt);
  }

  if (sim.status !== 'playing' && modalShownForStatus === 'playing') {
    modalDelay += dt;
    if (modalDelay >= 0.75) {
      modalShownForStatus = sim.status;
      modalDelay = 0;
      showResultModal();
    }
  } else {
    modalDelay = 0;
  }

  const hintPinId = hintActive ? getHintPinId(sim) : null;
  renderer.render(sim, { hoveredPinId, hintPinId });

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
