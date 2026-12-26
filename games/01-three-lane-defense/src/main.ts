import { SoundSynth } from './audio/synth';
import { PLAYER_KEY_SPEED, PLAYER_MAX_X, PLAYER_MIN_X, SIM_DT } from './config/constants';
import { GameRenderer } from './render/gameRenderer';
import { GameSimulation } from './sim/simulation';
import type { GameMode, SimEvent } from './sim/types';
import { GameHud } from './ui/hud';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const sim = new GameSimulation();
const renderer = new GameRenderer(canvas);
const sound = new SoundSynth();

const hud = new GameHud({
  onStartOrRestart: (mode: GameMode) => {
    sound.unlock();
    sim.startGame(mode);
  },
  onEnterEndless: () => {
    sound.unlock();
    sim.enterEndlessMode();
  },
  onSelectMode: (mode: GameMode) => {
    sim.setMode(mode);
  },
  onTogglePause: () => {
    sound.unlock();
    sim.togglePause();
  },
  onReturnToMenu: () => {
    sim.returnToTitle();
  },
  onToggleMute: () => {
    sound.unlock();
    return sound.toggleMute();
  },
  onDebugSkipWave: () => sim.debugSkipWave(),
  onDebugAddSquad: () => sim.debugAddSquad(10),
});

// Input state: relative touch drag (finger never blocks squad view) + direct mouse steer + keyboard
let pointerDown = false;
let activeTouchId: number | null = null;
let touchStartClientX = 0;
let touchStartTargetX = 0;
const keys = { left: false, right: false };

function steerFromPointer(clientX: number, clientY: number): void {
  const worldX = renderer.screenToWorldX(clientX, clientY);
  if (worldX !== null) {
    sim.setTargetX(worldX);
  }
}

canvas.addEventListener('pointerdown', (e) => {
  sound.unlock();
  if (sim.state.phase !== 'playing' || sim.state.paused) return;
  pointerDown = true;
  canvas.setPointerCapture(e.pointerId);
  if (e.pointerType === 'touch') {
    activeTouchId = e.pointerId;
    touchStartClientX = e.clientX;
    touchStartTargetX = sim.state.targetX;
  } else {
    steerFromPointer(e.clientX, e.clientY);
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (sim.state.phase !== 'playing' || sim.state.paused) return;
  if (e.pointerType === 'touch') {
    if (!pointerDown || activeTouchId !== e.pointerId) return;
    const rect = canvas.getBoundingClientRect();
    const worldSpan = PLAYER_MAX_X - PLAYER_MIN_X;
    const dxNorm = (e.clientX - touchStartClientX) / Math.max(1, rect.width);
    sim.setTargetX(touchStartTargetX + dxNorm * worldSpan * 1.18);
  } else if (pointerDown || e.pointerType === 'mouse') {
    steerFromPointer(e.clientX, e.clientY);
  }
});

canvas.addEventListener('pointerup', (e) => {
  if (activeTouchId === e.pointerId) activeTouchId = null;
  pointerDown = false;
  if (canvas.hasPointerCapture(e.pointerId)) {
    canvas.releasePointerCapture(e.pointerId);
  }
});

canvas.addEventListener('pointercancel', (e) => {
  if (activeTouchId === e.pointerId) activeTouchId = null;
  pointerDown = false;
});

window.addEventListener('keydown', (e) => {
  sound.unlock();
  if (e.code === 'KeyA' || e.code === 'ArrowLeft') keys.left = true;
  if (e.code === 'KeyD' || e.code === 'ArrowRight') keys.right = true;
  if ((e.code === 'KeyP' || e.code === 'Escape') && sim.state.phase === 'playing') {
    sim.togglePause();
  }
  if (e.code === 'Space' && sim.state.phase === 'title') {
    sim.startGame();
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyA' || e.code === 'ArrowLeft') keys.left = false;
  if (e.code === 'KeyD' || e.code === 'ArrowRight') keys.right = false;
});

window.addEventListener('resize', () => renderer.resize());

function dispatchEvents(events: SimEvent[]): void {
  renderer.consumeEvents(events);

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    switch (ev.type) {
      case 'shoot':
        sound.playShoot(ev.value ?? 0);
        break;
      case 'enemy_hit':
        sound.playHitTick(Boolean(ev.isElite));
        break;
      case 'gate_multiply':
        sound.playGateMultiply(ev.value ?? 2);
        if (ev.label) {
          const p = renderer.worldToScreen(ev.x, 1.8, ev.z);
          hud.spawnFloatingText(p.x, p.y, ev.label, '#fef08a');
        }
        break;
      case 'kill_streak':
        sound.playStreakMilestone();
        if (ev.label) {
          hud.showUpgradeToast(ev.label);
        }
        break;
      case 'pickup':
        sound.playPickup(sim.state.pickupCombo);
        if (ev.label) {
          const p = renderer.worldToScreen(ev.x, 1.0, ev.z);
          hud.spawnFloatingText(p.x, p.y, ev.label, '#38bdf8');
        }
        break;
      case 'crate_break':
        sound.playCrateBreak();
        if (ev.label) hud.showUpgradeToast(`⚡ ${ev.label}`);
        break;
      case 'heal':
        sound.playHeal();
        if (ev.label) hud.showUpgradeToast(`💚 ${ev.label}`);
        break;
      case 'blocker_break':
        sound.playCrateBreak();
        if (ev.label) hud.showUpgradeToast(`🔓 ${ev.label}`);
        break;
      case 'explosion':
        sound.playExplosion(false);
        break;
      case 'enemy_kill':
        if (ev.isElite) {
          sound.playExplosion(true);
          if (ev.label) {
            const p = renderer.worldToScreen(ev.x, 2.2, ev.z);
            hud.spawnFloatingText(p.x, p.y, ev.label, '#fde047');
          }
        }
        break;
      case 'elite_spawn':
        sound.playEliteAlarm();
        break;
      case 'breach':
        sound.playBreach(false);
        if (ev.label) {
          const p = renderer.worldToScreen(ev.x, 1.2, ev.z);
          hud.spawnFloatingText(p.x, p.y, ev.label, '#f87171');
        }
        break;
      case 'elite_wipe':
        sound.playBreach(true);
        break;
      case 'victory':
        sound.playVictoryFanfare();
        break;
    }
  }
}

// Fixed-timestep simulation + smooth requestAnimationFrame render loop
let lastTime = performance.now();
let accumulator = 0;
let fpsSmooth = 60;

function tick(now: number): void {
  const frameDt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;
  if (frameDt > 0) {
    fpsSmooth += (1 / frameDt - fpsSmooth) * 0.1;
  }

  // Apply keyboard steering smoothly
  if (sim.state.phase === 'playing' && !sim.state.paused) {
    const dir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    if (dir !== 0) {
      sim.shiftTargetX(dir * PLAYER_KEY_SPEED * frameDt);
    }
  }

  accumulator += frameDt;
  while (accumulator >= SIM_DT) {
    sim.step(SIM_DT);
    if (sim.state.events.length > 0) {
      dispatchEvents(sim.state.events);
    }
    accumulator -= SIM_DT;
  }

  renderer.render(sim.state, frameDt);
  hud.update(sim.state, frameDt, fpsSmooth, renderer.getDrawCalls());

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
