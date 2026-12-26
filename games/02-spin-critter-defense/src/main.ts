import { SoundSynth } from './audio/synth.ts';
import { MAX_FRAME_DT, SIM_DT, SKILL_SPECS } from './config/constants.ts';
import { getLevelConfig } from './config/levels.ts';
import { GameRenderer, type DragState } from './render/gameRenderer.ts';
import { GameSimulation } from './sim/simulation.ts';
import type { LevelId, Pet, Point, Skill } from './sim/types.ts';
import { HudController } from './ui/hud.ts';
import { getBrowserStorage, persistVictoryEvents, saveLevelStars } from './ui/progress.ts';

const DRAG_THRESHOLD_PX = 8;

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const renderer = new GameRenderer(canvas);
const synth = new SoundSynth();

let sim: GameSimulation | null = null;
let currentLevelId: LevelId = 1;
let runSeedCounter = 20261226;
let inMenu = true;
let resultPersisted = false;

interface PendingPointer {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  pet: Pet;
  isDragging: boolean;
}

let pendingPointer: PendingPointer | null = null;
let dragState: DragState | null = null;
let selectedPetId: number | null = null;
let aimingMeteor = false;
let meteorAimPos: Point | null = null;

function startLevel(levelId: LevelId): void {
  synth.unlock();
  currentLevelId = levelId;
  inMenu = false;
  resultPersisted = false;
  pendingPointer = null;
  dragState = null;
  selectedPetId = null;
  aimingMeteor = false;
  meteorAimPos = null;

  runSeedCounter += 97;
  sim = new GameSimulation(levelId, runSeedCounter);
  renderer.loadLevel(getLevelConfig(levelId));
  hud.showGame();
  renderer.syncCanvasSize();
  hud.update(sim.state, false, selectedPetId);
}

const hud = new HudController({
  onSelectLevel: (levelId) => startLevel(levelId),
  onEnhance: (petId) => {
    synth.unlock();
    if (!sim || sim.state.phase !== 'running') return;
    sim.dispatch({ type: 'enhance', petId });
    flushEvents();
  },
  onCloseTowerPanel: () => {
    selectedPetId = null;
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
      if (sim.state.cooldownTicks.meteor > 0 || sim.state.crystals < SKILL_SPECS.meteor.cost) return;
      aimingMeteor = true;
      meteorAimPos = { x: 300, y: 340 };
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
    pendingPointer = null;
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
    pendingPointer = null;
    dragState = null;
    selectedPetId = null;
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

  for (const ev of events) {
    if (ev.type === 'petEnhanced') {
      hud.showEnhanceToast(ev);
    } else if (ev.type === 'waveCleared') {
      hud.showWaveBanner(ev);
    } else if (ev.type === 'evolutionResolved') {
      selectedPetId = ev.petId;
    } else if (ev.type === 'petMerged' && selectedPetId !== null) {
      if (!sim.state.pets.some((p) => p.id === selectedPetId)) {
        selectedPetId = ev.petId;
      }
    }
  }

  renderer.ingestEvents(events);
  synth.consumeEvents(events);

  if (!resultPersisted && persistVictoryEvents(getBrowserStorage(), sim.state.levelId, events, false)) {
    resultPersisted = true;
    hud.renderLevelSelect();
  }
}

// Pointer Events with capture + <8px click-to-select vs >=8px drag-to-drop discrimination
canvas.addEventListener('pointerdown', (e) => {
  synth.unlock();
  if (!sim || inMenu || sim.state.phase !== 'running') return;
  const world = renderer.clientToWorld(e.clientX, e.clientY);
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

  const pet = renderer.hitTestPet(sim.state, world);
  if (!pet) {
    selectedPetId = null;
    return;
  }

  canvas.setPointerCapture(e.pointerId);
  pendingPointer = {
    pointerId: e.pointerId,
    startClientX: e.clientX,
    startClientY: e.clientY,
    pet,
    isDragging: false,
  };
});

canvas.addEventListener('pointermove', (e) => {
  if (!sim || inMenu) return;
  const world = renderer.clientToWorld(e.clientX, e.clientY);
  if (!world) return;

  if (aimingMeteor) {
    meteorAimPos = world;
    return;
  }

  if (!pendingPointer || pendingPointer.pointerId !== e.pointerId) return;

  if (!pendingPointer.isDragging) {
    const moveDist = Math.hypot(
      e.clientX - pendingPointer.startClientX,
      e.clientY - pendingPointer.startClientY,
    );
    if (moveDist < DRAG_THRESHOLD_PX) return;

    const livePet = sim.state.pets.find((p) => p.id === pendingPointer!.pet.id);
    if (!livePet || livePet.boundTicks > 0) {
      if (livePet && livePet.boundTicks > 0) {
        selectedPetId = livePet.id;
        hud.showBoundToast();
      }
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
      pendingPointer = null;
      dragState = null;
      return;
    }

    pendingPointer.isDragging = true;
    dragState = {
      petId: livePet.id,
      petTier: livePet.tier,
      petVariant: livePet.variant,
      pointerPos: world,
      hoverSlotId: renderer.hitTestSlot(world),
    };
  } else if (dragState) {
    dragState.pointerPos = world;
    dragState.hoverSlotId = renderer.hitTestSlot(world);
  }
});

function finishPointer(e: PointerEvent, commit: boolean): void {
  if (!pendingPointer || pendingPointer.pointerId !== e.pointerId) return;
  if (canvas.hasPointerCapture(e.pointerId)) {
    canvas.releasePointerCapture(e.pointerId);
  }

  const ended = pendingPointer;
  const finishedDrag = dragState;
  pendingPointer = null;
  dragState = null;

  if (!commit || !sim || sim.state.phase !== 'running') return;

  // Displacement < 8px => click-to-select tower (never triggers drop)
  if (!ended.isDragging || !finishedDrag) {
    selectedPetId = ended.pet.id;
    return;
  }

  const releaseWorld = renderer.clientToWorld(e.clientX, e.clientY);
  if (!releaseWorld) return;
  const releaseSlotId = renderer.hitTestSlot(releaseWorld);
  if (releaseSlotId === null) return;

  const dropped = sim.dispatch({ type: 'drop', petId: finishedDrag.petId, slotId: releaseSlotId });
  if (dropped) {
    selectedPetId = finishedDrag.petId;
    flushEvents();
  } else {
    const targetOccupant = sim.state.pets.find((p) => p.slotId === releaseSlotId);
    const sourceLive = sim.state.pets.find((p) => p.id === finishedDrag.petId);
    if ((targetOccupant && targetOccupant.boundTicks > 0) || (sourceLive && sourceLive.boundTicks > 0)) {
      hud.showBoundToast();
    }
  }
}

canvas.addEventListener('pointerup', (e) => finishPointer(e, true));
canvas.addEventListener('pointercancel', (e) => finishPointer(e, false));

window.addEventListener('resize', () => renderer.syncCanvasSize());

window.addEventListener('keydown', (e) => {
  if (e.repeat || inMenu || !sim) return;
  if (e.key === 'Escape') {
    if (aimingMeteor) {
      aimingMeteor = false;
      meteorAimPos = null;
      return;
    }
    if (selectedPetId !== null && sim.state.phase === 'running') {
      selectedPetId = null;
      return;
    }
  }
  if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
    if (sim.state.phase === 'running') {
      sim.dispatch({ type: 'pause' });
    } else if (sim.state.phase === 'paused') {
      sim.dispatch({ type: 'resume' });
    }
  }
});

// Preload Level 1 backdrop behind menu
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
      pendingPointer = null;
      dragState = null;
    }

    flushEvents();
    persistVictoryStarsIfNeeded();

    // Auto-clear stale selection if pet disappeared
    if (selectedPetId !== null && !sim.state.pets.some((p) => p.id === selectedPetId)) {
      selectedPetId = null;
    }

    renderer.render(
      sim.state,
      frameDt,
      dragState,
      aimingMeteor ? meteorAimPos : null,
      selectedPetId,
    );
    hud.update(sim.state, aimingMeteor, selectedPetId);
  }

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
