import { SoundSynth } from './audio/synth.ts';
import { MAX_FRAME_DT, SIM_DT, SKILL_SPECS } from './config/constants.ts';
import { getLevelConfig } from './config/levels.ts';
import { GameRenderer, type DragState } from './render/gameRenderer.ts';
import { GameSimulation } from './sim/simulation.ts';
import type { LevelId, Point, Skill } from './sim/types.ts';
import { HudController } from './ui/hud.ts';
import { getBrowserStorage, persistVictoryEvents, saveLevelStars } from './ui/progress.ts';

const svg = document.getElementById('game-svg') as unknown as SVGSVGElement;
const renderer = new GameRenderer(svg);
const synth = new SoundSynth();

let sim: GameSimulation | null = null;
let currentLevelId: LevelId = 1;
let runSeedCounter = 20261226;
let inMenu = true;
let resultPersisted = false;

let dragState: DragState | null = null;
let activePointerId: number | null = null;
let aimingMeteor = false;
let meteorAimPos: Point | null = null;

function startLevel(levelId: LevelId): void {
  synth.unlock();
  currentLevelId = levelId;
  inMenu = false;
  resultPersisted = false;
  dragState = null;
  activePointerId = null;
  aimingMeteor = false;
  meteorAimPos = null;

  runSeedCounter += 97;
  sim = new GameSimulation(levelId, runSeedCounter);
  renderer.loadLevel(getLevelConfig(levelId));
  hud.showGame();
  hud.update(sim.state, false);
}

const hud = new HudController({
  onSelectLevel: (levelId) => startLevel(levelId),
  onSummon: () => {
    synth.unlock();
    if (!sim) return;
    sim.dispatch({ type: 'summon' });
    flushEvents();
  },
  onUpgrade: (stat) => {
    synth.unlock();
    if (!sim) return;
    sim.dispatch({ type: 'upgrade', stat });
    flushEvents();
  },
  onSkillClick: (skill: Skill) => {
    synth.unlock();
    if (!sim || sim.state.phase !== 'running') return;
    if (skill === 'meteor') {
      if (aimingMeteor) {
        aimingMeteor = false;
        meteorAimPos = null;
        return;
      }
      if (sim.state.cooldowns.meteor > 0 || sim.state.crystals < SKILL_SPECS.meteor.cost) return;
      aimingMeteor = true;
      meteorAimPos = { x: 300, y: 320 };
      return;
    }
    sim.dispatch({ type: 'cast', skill });
    flushEvents();
  },
  onEvolve: (choice) => {
    synth.unlock();
    if (!sim) return;
    sim.dispatch({ type: 'evolve', choice });
    flushEvents();
  },
  onPauseToggle: () => {
    synth.unlock();
    if (!sim) return;
    aimingMeteor = false;
    meteorAimPos = null;
    dragState = null;
    if (sim.state.phase === 'running') {
      sim.dispatch({ type: 'pause' });
    } else if (sim.state.phase === 'paused') {
      sim.dispatch({ type: 'resume' });
    }
  },
  onMuteToggle: () => {
    synth.unlock();
    return synth.toggleMute();
  },
  onRestart: () => startLevel(currentLevelId),
  onOpenMenu: () => {
    persistVictoryStarsIfNeeded();
    aimingMeteor = false;
    meteorAimPos = null;
    dragState = null;
    inMenu = true;
    hud.showMenu();
  },
});

function persistVictoryStarsIfNeeded(): void {
  if (!sim || resultPersisted || sim.state.phase !== 'won') return;
  resultPersisted = true;
  saveLevelStars(getBrowserStorage(), sim.state.levelId, sim.state.stars);
  hud.renderLevelSelect();
}

function flushEvents(): void {
  if (!sim) return;
  const events = sim.drainEvents();
  if (events.length === 0) return;
  renderer.ingestEvents(events);
  synth.consumeEvents(events);
  if (!resultPersisted && persistVictoryEvents(getBrowserStorage(), sim.state.levelId, events, false)) {
    resultPersisted = true;
    hud.renderLevelSelect();
  }
}

// Pointer Events with capture + SVG inverse CTM for crisp mobile & desktop drag/drop
svg.addEventListener('pointerdown', (e) => {
  synth.unlock();
  if (!sim || inMenu || sim.state.phase !== 'running') return;
  const world = renderer.screenToWorld(e.clientX, e.clientY);
  if (!world) return;

  if (aimingMeteor) {
    const castOk = sim.dispatch({ type: 'cast', skill: 'meteor', target: world });
    if (castOk) {
      aimingMeteor = false;
      meteorAimPos = null;
      flushEvents();
    }
    return;
  }

  const pet = renderer.findPetAt(sim.state, world);
  if (!pet) return;

  activePointerId = e.pointerId;
  svg.setPointerCapture(e.pointerId);
  dragState = {
    petId: pet.id,
    petTier: pet.tier,
    petVariant: pet.variant,
    pointerPos: world,
    hoverSlotId: renderer.findSlotAt(world),
  };
});

svg.addEventListener('pointermove', (e) => {
  if (!sim || inMenu) return;
  const world = renderer.screenToWorld(e.clientX, e.clientY);
  if (!world) return;

  if (aimingMeteor) {
    meteorAimPos = world;
    return;
  }

  if (dragState && activePointerId === e.pointerId) {
    dragState.pointerPos = world;
    dragState.hoverSlotId = renderer.findSlotAt(world);
  }
});

function finishDrag(e: PointerEvent, commit: boolean): void {
  if (!dragState || activePointerId !== e.pointerId) return;
  if (svg.hasPointerCapture(e.pointerId)) {
    svg.releasePointerCapture(e.pointerId);
  }
  const finished = dragState;
  dragState = null;
  activePointerId = null;

  if (!commit || !sim || sim.state.phase !== 'running') return;

  const releaseWorld = renderer.screenToWorld(e.clientX, e.clientY);
  if (!releaseWorld) return;
  const releaseSlotId = renderer.findSlotAt(releaseWorld);
  if (releaseSlotId === null) return;

  sim.dispatch({ type: 'drop', petId: finished.petId, slotId: releaseSlotId });
  flushEvents();
}

svg.addEventListener('pointerup', (e) => finishDrag(e, true));
svg.addEventListener('pointercancel', (e) => finishDrag(e, false));

window.addEventListener('keydown', (e) => {
  if (e.repeat || inMenu || !sim) return;
  if (e.key === 'Escape' && aimingMeteor) {
    aimingMeteor = false;
    meteorAimPos = null;
    return;
  }
  if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
    if (sim.state.phase === 'running') {
      sim.dispatch({ type: 'pause' });
    } else if (sim.state.phase === 'paused') {
      sim.dispatch({ type: 'resume' });
    }
  }
});

// Preload Level 1 background behind menu so stage looks vibrant immediately
renderer.loadLevel(getLevelConfig(1));
hud.showMenu();

let lastTime = performance.now();
let accumulator = 0;

function frame(now: number): void {
  const frameDt = Math.min(MAX_FRAME_DT, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;

  if (sim && !inMenu) {
    if (sim.state.phase === 'running') {
      accumulator += frameDt;
      while (accumulator >= SIM_DT) {
        sim.step(SIM_DT);
        accumulator -= SIM_DT;
        if (sim.state.phase !== 'running') {
          accumulator = 0;
          break;
        }
      }
    } else {
      accumulator = 0;
      aimingMeteor = false;
      meteorAimPos = null;
    }

    flushEvents();
    persistVictoryStarsIfNeeded();

    renderer.render(sim.state, frameDt, dragState, aimingMeteor ? meteorAimPos : null);
    hud.update(sim.state, aimingMeteor);
  }

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
