import { LEVELS, WORLD_HEIGHT, WORLD_WIDTH } from './levels.ts';
import type {
  FxKind,
  LevelDef,
  Particle,
  PinState,
  SimState,
  SoundEvent,
  WallSegment,
} from './types.ts';

export const FIXED_DT = 1 / 60;
const SUBSTEPS = 3;
const GRAVITY = 560;
const WALL_DEFAULT_HALF_THICKNESS = 7;
const PIN_HALF_THICKNESS = 6;
const PARTICLE_RADIUS = 6.5;
const PIN_PULL_DURATION = 0.28;

function nextRand(state: SimState): number {
  let x = state.rngState | 0;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  state.rngState = x;
  return ((x >>> 0) % 10000) / 10000;
}

function pushEvent(state: SimState, evt: SoundEvent): void {
  if (state.events.length < 32) {
    state.events.push(evt);
  }
}

function spawnFx(
  state: SimState,
  x: number,
  y: number,
  kind: FxKind,
  count: number,
): void {
  for (let i = 0; i < count; i++) {
    if (state.fx.length > 260) break;
    const angle = nextRand(state) * Math.PI * 2;
    const speed =
      kind === 'steam'
        ? 18 + nextRand(state) * 32
        : kind === 'coin'
          ? 30 + nextRand(state) * 60
          : 40 + nextRand(state) * 90;
    const maxLife =
      kind === 'steam'
        ? 0.55 + nextRand(state) * 0.4
        : kind === 'coin'
          ? 0.35 + nextRand(state) * 0.25
          : 0.3 + nextRand(state) * 0.35;
    state.fx.push({
      x: x + (nextRand(state) - 0.5) * 6,
      y: y + (nextRand(state) - 0.5) * 6,
      vx: Math.cos(angle) * speed,
      vy:
        kind === 'steam'
          ? -35 - nextRand(state) * 45
          : Math.sin(angle) * speed - 20,
      life: maxLife,
      maxLife,
      size:
        kind === 'steam'
          ? 7 + nextRand(state) * 7
          : kind === 'poof'
            ? 6 + nextRand(state) * 6
            : 2.5 + nextRand(state) * 3,
      kind,
    });
  }
}

export function getLevelById(levelId: number): LevelDef {
  return LEVELS.find((l) => l.id === levelId) ?? LEVELS[0];
}

export function createSim(levelId: number): SimState {
  const level = getLevelById(levelId);
  const state: SimState = {
    levelId: level.id,
    level,
    width: WORLD_WIDTH,
    height: WORLD_HEIGHT,
    time: 0,
    status: 'playing',
    failReason: null,
    walls: level.walls.map((w) => ({ ...w })),
    pins: [],
    particles: [],
    boulders: [],
    goblins: [],
    hero: {
      x: level.hero.x,
      y: level.hero.y,
      vx: 0,
      vy: 0,
      radius: level.hero.radius ?? 18,
      alive: true,
      facing: 1,
      celebrateTimer: 0,
      walkCycle: 0,
    },
    fx: [],
    goldCollected: 0,
    totalGoldSpawned: 0,
    requiredGold: level.requiredGold,
    pinsPulled: [],
    events: [],
    rngState: (level.id * 2654435761) ^ 0x5f3759df,
    nextEntityId: 1,
    screenShake: 0,
  };

  for (const p of level.pins) {
    const dx = p.ax - p.bx;
    const dy = p.ay - p.by;
    const length = Math.hypot(dx, dy) || 1;
    state.pins.push({
      id: p.id,
      ax: p.ax,
      ay: p.ay,
      bx: p.bx,
      by: p.by,
      ux: dx / length,
      uy: dy / length,
      length,
      pullDistance: p.pullDistance ?? length + 42,
      state: 'closed',
      pullProgress: 0,
      label: p.label,
    });
  }

  for (const c of level.clusters) {
    const spacing = c.spacing ?? 13.8;
    const startX = c.x - ((c.cols - 1) * spacing) / 2;
    const startY = c.y - ((c.rows - 1) * spacing) / 2;
    for (let row = 0; row < c.rows; row++) {
      for (let col = 0; col < c.cols; col++) {
        const jitterX = (nextRand(state) - 0.5) * 2.2;
        const jitterY = (nextRand(state) - 0.5) * 2.2;
        state.particles.push({
          id: state.nextEntityId++,
          kind: c.kind,
          x: startX + col * spacing + jitterX,
          y: startY + row * spacing + jitterY,
          vx: 0,
          vy: 0,
          radius: PARTICLE_RADIUS,
          coolingCharges: c.kind === 'water' ? 3 : 0,
          phase: nextRand(state) * Math.PI * 2,
        });
        if (c.kind === 'gold') {
          state.totalGoldSpawned++;
        }
      }
    }
  }

  for (const b of level.boulders) {
    state.boulders.push({
      id: state.nextEntityId++,
      x: b.x,
      y: b.y,
      vx: 0,
      vy: 0,
      radius: b.radius ?? 18,
      angle: 0,
      omega: 0,
    });
  }

  for (const g of level.goblins) {
    state.goblins.push({
      id: g.id,
      x: g.x,
      y: g.y,
      vx: 0,
      vy: 0,
      radius: g.radius ?? 17,
      alive: true,
      facing: g.x > level.hero.x ? -1 : 1,
      deathTimer: 0,
    });
  }

  return state;
}

export function getPinSegment(pin: PinState): {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
} {
  const offset = pin.pullProgress * pin.pullDistance;
  return {
    x1: pin.ax + pin.ux * offset,
    y1: pin.ay + pin.uy * offset,
    x2: pin.bx + pin.ux * offset,
    y2: pin.by + pin.uy * offset,
  };
}

export function pullPin(state: SimState, pinId: string): boolean {
  if (state.status !== 'playing') return false;
  const pin = state.pins.find((p) => p.id === pinId);
  if (!pin || pin.state !== 'closed') return false;
  pin.state = 'pulling';
  state.pinsPulled.push(pin.id);
  pushEvent(state, 'pinPull');
  return true;
}

export function getHintPinId(state: SimState): string | null {
  if (state.status !== 'playing') return null;
  for (const pinId of state.level.solution) {
    const pin = state.pins.find((p) => p.id === pinId);
    if (pin && pin.state === 'closed') {
      return pin.id;
    }
  }
  return null;
}

export function hitTestPin(
  state: SimState,
  px: number,
  py: number,
): string | null {
  let bestId: string | null = null;
  let bestDist = 26;
  for (const pin of state.pins) {
    if (pin.state !== 'closed') continue;
    // Check handle ring first with generous radius
    const ringX = pin.ax + pin.ux * 14;
    const ringY = pin.ay + pin.uy * 14;
    const ringDist = Math.hypot(px - ringX, py - ringY);
    if (ringDist <= 28 && ringDist < bestDist) {
      bestDist = ringDist;
      bestId = pin.id;
    }
    const segDist = pointToSegmentDist(px, py, pin.ax, pin.ay, pin.bx, pin.by);
    if (segDist <= 18 && segDist < bestDist) {
      bestDist = segDist;
      bestId = pin.id;
    }
  }
  return bestId;
}

function pointToSegmentDist(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function collideCircleSegment(
  body: { x: number; y: number; vx: number; vy: number; radius: number },
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  halfThickness: number,
  restitution: number,
  friction: number,
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let t = 0;
  if (lenSq > 1e-6) {
    t = Math.max(
      0,
      Math.min(1, ((body.x - x1) * dx + (body.y - y1) * dy) / lenSq),
    );
  }
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  let nx = body.x - cx;
  let ny = body.y - cy;
  const distSq = nx * nx + ny * ny;
  const minDist = body.radius + halfThickness;

  if (distSq >= minDist * minDist) return false;

  const dist = Math.sqrt(distSq);
  if (dist > 1e-5) {
    nx /= dist;
    ny /= dist;
  } else {
    // Fallback normal perpendicular to segment
    const len = Math.sqrt(lenSq) || 1;
    nx = -dy / len;
    ny = dx / len;
  }

  const overlap = minDist - dist;
  body.x += nx * overlap;
  body.y += ny * overlap;

  const vn = body.vx * nx + body.vy * ny;
  if (vn < 0) {
    const tx = -ny;
    const ty = nx;
    const vt = body.vx * tx + body.vy * ty;
    const newVn = -vn * restitution;
    const newVt = vt * (1 - friction);
    body.vx = nx * newVn + tx * newVt;
    body.vy = ny * newVn + ty * newVt;
  }
  return true;
}

function collideWithAllBarriers(
  body: { x: number; y: number; vx: number; vy: number; radius: number },
  walls: WallSegment[],
  pins: PinState[],
  restitution: number,
  friction: number,
): boolean {
  let hit = false;
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    if (
      collideCircleSegment(
        body,
        w.x1,
        w.y1,
        w.x2,
        w.y2,
        w.thickness ?? WALL_DEFAULT_HALF_THICKNESS,
        restitution,
        friction,
      )
    ) {
      hit = true;
    }
  }
  for (let i = 0; i < pins.length; i++) {
    const p = pins[i];
    if (p.state === 'removed') continue;
    const seg = getPinSegment(p);
    if (
      collideCircleSegment(
        body,
        seg.x1,
        seg.y1,
        seg.x2,
        seg.y2,
        PIN_HALF_THICKNESS,
        restitution,
        friction,
      )
    ) {
      hit = true;
    }
  }
  return hit;
}

function resolveParticlePairs(state: SimState): void {
  const particles = state.particles;
  const n = particles.length;
  const toRemove = new Set<number>();

  for (let i = 0; i < n; i++) {
    const a = particles[i];
    if (toRemove.has(a.id)) continue;

    for (let j = i + 1; j < n; j++) {
      const b = particles[j];
      if (toRemove.has(b.id)) continue;

      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const minDist = a.radius + b.radius;
      const reactDist = minDist + 22;
      const distSq = dx * dx + dy * dy;

      if (distSq > reactDist * reactDist) continue;

      // Lava + Water => Obsidian + Steam
      if (
        (a.kind === 'lava' && b.kind === 'water') ||
        (a.kind === 'water' && b.kind === 'lava')
      ) {
        const lava = a.kind === 'lava' ? a : b;
        const water = a.kind === 'water' ? a : b;
        lava.kind = 'obsidian';
        lava.vx *= 0.25;
        lava.vy *= 0.25;
        water.coolingCharges -= 1;
        spawnFx(state, (a.x + b.x) * 0.5, (a.y + b.y) * 0.5, 'steam', 3);
        pushEvent(state, 'sizzle');
        if (water.coolingCharges <= 0) {
          toRemove.add(water.id);
          continue;
        }
      }

      // Lava + Gold => Gold melts!
      if (
        distSq <= (minDist + 1.5) * (minDist + 1.5) &&
        ((a.kind === 'lava' && b.kind === 'gold') ||
          (a.kind === 'gold' && b.kind === 'lava'))
      ) {
        const gold = a.kind === 'gold' ? a : b;
        toRemove.add(gold.id);
        spawnFx(state, gold.x, gold.y, 'spark', 4);
        pushEvent(state, 'sizzle');
        continue;
      }

      if (distSq >= minDist * minDist) continue;

      const dist = Math.sqrt(distSq) || 0.01;
      const nx = dx / dist;
      const ny = dy / dist;
      const overlap = (minDist - dist) * 0.52;

      a.x -= nx * overlap;
      a.y -= ny * overlap;
      b.x += nx * overlap;
      b.y += ny * overlap;

      const rvx = b.vx - a.vx;
      const rvy = b.vy - a.vy;
      const vn = rvx * nx + rvy * ny;
      if (vn < 0) {
        const isSolid = a.kind === 'obsidian' || b.kind === 'obsidian';
        const bounce = isSolid ? 0.08 : 0.16;
        const imp = -(1 + bounce) * vn * 0.5;
        a.vx -= nx * imp;
        a.vy -= ny * imp;
        b.vx += nx * imp;
        b.vy += ny * imp;
      }
    }
  }

  if (toRemove.size > 0) {
    state.particles = particles.filter((p) => !toRemove.has(p.id));
  }
}

function stepSub(state: SimState, subDt: number): void {
  // 1. Advance pulling pins
  for (const pin of state.pins) {
    if (pin.state === 'pulling') {
      pin.pullProgress += subDt / PIN_PULL_DURATION;
      if (pin.pullProgress >= 1) {
        pin.pullProgress = 1;
        pin.state = 'removed';
      }
    }
  }

  // 2. Integrate & collide particles
  for (let i = 0; i < state.particles.length; i++) {
    const p = state.particles[i];
    p.vy += GRAVITY * subDt;

    // Slight fluid slip prevents unnatural static arching in narrow funnels
    if (p.kind !== 'obsidian') {
      p.vx += (nextRand(state) - 0.5) * 14 * subDt;
    }

    const damping = p.kind === 'obsidian' ? 0.985 : 0.996;
    p.vx *= damping;
    p.vy *= damping;

    p.x += p.vx * subDt;
    p.y += p.vy * subDt;

    const rest = p.kind === 'gold' ? 0.16 : p.kind === 'obsidian' ? 0.05 : 0.1;
    const fric =
      p.kind === 'water'
        ? 0.015
        : p.kind === 'lava'
          ? 0.02
          : p.kind === 'gold'
            ? 0.02
            : 0.14;
    collideWithAllBarriers(p, state.walls, state.pins, rest, fric);
  }

  // 3. Particle-particle repulsion & chemical reactions
  resolveParticlePairs(state);

  // 4. Boulders
  for (const b of state.boulders) {
    b.vy += GRAVITY * 1.05 * subDt;
    b.vx *= 0.998;
    b.vy *= 0.998;
    b.x += b.vx * subDt;
    b.y += b.vy * subDt;

    const prevSpeed = Math.hypot(b.vx, b.vy);
    const hit = collideWithAllBarriers(b, state.walls, state.pins, 0.18, 0.015);
    if (hit && prevSpeed > 180) {
      pushEvent(state, 'boulderHit');
      state.screenShake = Math.max(state.screenShake, 4);
    }
    b.omega = b.vx / b.radius;
    b.angle += b.omega * subDt;

    // Boulder pushes particles out of its way
    for (let i = 0; i < state.particles.length; i++) {
      const p = state.particles[i];
      const dx = p.x - b.x;
      const dy = p.y - b.y;
      const minDist = b.radius + p.radius;
      const distSq = dx * dx + dy * dy;
      if (distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq) || 0.01;
        const nx = dx / dist;
        const ny = dy / dist;
        p.x = b.x + nx * minDist;
        p.y = b.y + ny * minDist;
        p.vx += nx * 45 + b.vx * 0.25;
        p.vy += ny * 45 + b.vy * 0.25;
      }
    }
  }

  // 5. Goblins
  for (const g of state.goblins) {
    if (!g.alive) {
      g.deathTimer += subDt;
      continue;
    }
    g.vy += GRAVITY * subDt;
    g.vx *= 0.95;

    // Chase hero if on roughly same floor
    if (state.hero.alive && Math.abs(g.y - state.hero.y) < 42) {
      const dir = Math.sign(state.hero.x - g.x);
      g.vx += dir * 180 * subDt;
      if (Math.abs(g.vx) > 65) g.vx = Math.sign(g.vx) * 65;
      g.facing = dir || g.facing;
    }

    g.x += g.vx * subDt;
    g.y += g.vy * subDt;
    collideWithAllBarriers(g, state.walls, state.pins, 0.08, 0.15);

    // Check boulder crushing goblin
    for (const b of state.boulders) {
      const dist = Math.hypot(b.x - g.x, b.y - g.y);
      if (dist < b.radius + g.radius + 2) {
        g.alive = false;
        spawnFx(state, g.x, g.y, 'poof', 12);
        pushEvent(state, 'goblinDie');
        state.screenShake = Math.max(state.screenShake, 7);
        break;
      }
    }
    if (!g.alive) continue;

    // Check lava burning goblin
    for (let i = 0; i < state.particles.length; i++) {
      const p = state.particles[i];
      if (p.kind !== 'lava') continue;
      if (Math.hypot(p.x - g.x, p.y - g.y) < g.radius + p.radius + 2) {
        g.alive = false;
        spawnFx(state, g.x, g.y, 'ember', 14);
        spawnFx(state, g.x, g.y, 'poof', 8);
        pushEvent(state, 'goblinDie');
        state.screenShake = Math.max(state.screenShake, 6);
        break;
      }
    }
  }

  // 6. Hero movement & interactions
  const hero = state.hero;
  if (hero.alive) {
    hero.vy += GRAVITY * subDt;
    hero.vx *= 0.88;

    // Gently walk toward nearby safe gold on the hero's floor
    if (state.status === 'playing') {
      let nearestGold: Particle | null = null;
      let nearestDist = 140;
      for (let i = 0; i < state.particles.length; i++) {
        const p = state.particles[i];
        if (p.kind !== 'gold') continue;
        if (Math.abs(p.y - hero.y) > 46) continue;
        const d = Math.abs(p.x - hero.x);
        if (d < nearestDist) {
          nearestDist = d;
          nearestGold = p;
        }
      }
      if (nearestGold && nearestDist > 6) {
        const dir = Math.sign(nearestGold.x - hero.x);
        hero.vx += dir * 260 * subDt;
        if (Math.abs(hero.vx) > 78) hero.vx = Math.sign(hero.vx) * 78;
        hero.facing = dir || hero.facing;
        hero.walkCycle += subDt * 12;
      }
    }

    hero.x += hero.vx * subDt;
    hero.y += hero.vy * subDt;
    collideWithAllBarriers(hero, state.walls, state.pins, 0.05, 0.2);

    // Check boulder crushing hero
    if (state.status === 'playing') {
      for (const b of state.boulders) {
        if (Math.hypot(b.x - hero.x, b.y - hero.y) < b.radius + hero.radius - 1) {
          failHero(state, 'hero_crushed');
          break;
        }
      }
    }

    // Check living goblin slaying hero
    if (state.status === 'playing') {
      for (const g of state.goblins) {
        if (!g.alive) continue;
        if (Math.hypot(g.x - hero.x, g.y - hero.y) < g.radius + hero.radius + 1) {
          failHero(state, 'hero_slain');
          break;
        }
      }
    }

    // Check particles touching hero (lava kills, gold collects)
    if (state.status === 'playing') {
      const collectedIds = new Set<number>();
      for (let i = 0; i < state.particles.length; i++) {
        const p = state.particles[i];
        const dist = Math.hypot(p.x - hero.x, p.y - hero.y);
        if (p.kind === 'lava' && dist < hero.radius + p.radius + 1) {
          failHero(state, 'hero_burned');
          break;
        }
        if (p.kind === 'gold' && dist < hero.radius + p.radius + 16) {
          collectedIds.add(p.id);
          state.goldCollected++;
          spawnFx(state, p.x, p.y, 'coin', 3);
          pushEvent(state, 'coin');
        }
      }
      if (collectedIds.size > 0) {
        state.particles = state.particles.filter((p) => !collectedIds.has(p.id));
      }
    }
  }
}

function failHero(
  state: SimState,
  reason: 'hero_burned' | 'hero_crushed' | 'hero_slain',
): void {
  state.hero.alive = false;
  state.status = 'defeat';
  state.failReason = reason;
  state.screenShake = 10;
  spawnFx(
    state,
    state.hero.x,
    state.hero.y,
    reason === 'hero_burned' ? 'ember' : 'poof',
    16,
  );
  pushEvent(state, 'defeat');
}

export function stepSim(state: SimState, dt: number = FIXED_DT): void {
  const clampedDt = Math.min(dt, 0.05);
  state.time += clampedDt;

  if (state.screenShake > 0) {
    state.screenShake = Math.max(0, state.screenShake - clampedDt * 24);
  }

  const subDt = clampedDt / SUBSTEPS;
  for (let s = 0; s < SUBSTEPS; s++) {
    stepSub(state, subDt);
  }

  // Update visual FX
  for (let i = state.fx.length - 1; i >= 0; i--) {
    const f = state.fx[i];
    f.life -= clampedDt;
    if (f.life <= 0) {
      state.fx.splice(i, 1);
      continue;
    }
    f.x += f.vx * clampedDt;
    f.y += f.vy * clampedDt;
    if (f.kind === 'steam') {
      f.vx *= 0.96;
      f.size += clampedDt * 8;
    } else {
      f.vy += 220 * clampedDt;
    }
  }

  // Remove out-of-bounds particles
  state.particles = state.particles.filter(
    (p) => p.x > -40 && p.x < state.width + 40 && p.y < state.height + 60,
  );

  // Check defeat by melted/lost gold or victory
  if (state.status === 'playing') {
    let remainingGold = 0;
    for (let i = 0; i < state.particles.length; i++) {
      if (state.particles[i].kind === 'gold') remainingGold++;
    }
    if (state.goldCollected + remainingGold < state.requiredGold) {
      state.status = 'defeat';
      state.failReason = 'gold_melted';
      pushEvent(state, 'defeat');
    } else {
      const aliveGoblins = state.goblins.filter((g) => g.alive).length;
      if (
        state.hero.alive &&
        state.goldCollected >= state.requiredGold &&
        aliveGoblins === 0
      ) {
        state.status = 'victory';
        pushEvent(state, 'victory');
        spawnFx(state, state.hero.x, state.hero.y - 16, 'coin', 18);
      }
    }
  } else if (state.status === 'victory') {
    state.hero.celebrateTimer += clampedDt;
  }
}

export function consumeEvents(state: SimState): SoundEvent[] {
  if (state.events.length === 0) return [];
  const out = state.events.slice();
  state.events.length = 0;
  return out;
}

export function getCounts(state: SimState): {
  lava: number;
  water: number;
  gold: number;
  obsidian: number;
  aliveGoblins: number;
} {
  let lava = 0;
  let water = 0;
  let gold = 0;
  let obsidian = 0;
  for (const p of state.particles) {
    if (p.kind === 'lava') lava++;
    else if (p.kind === 'water') water++;
    else if (p.kind === 'gold') gold++;
    else if (p.kind === 'obsidian') obsidian++;
  }
  const aliveGoblins = state.goblins.filter((g) => g.alive).length;
  return { lava, water, gold, obsidian, aliveGoblins };
}
