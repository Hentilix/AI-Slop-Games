import { describe, expect, test } from 'bun:test';
import {
  BASE_CRIT_MULTIPLIER,
  BLADE_HALF_WIDTH,
  BLADE_INNER_RADIUS,
  canPetCrossElevation,
  computeAdaptiveScaling,
  computeBoardPower,
  computePetPower,
  createEmptyEnhancements,
  ELITE_REVIVE_HP_RATIO,
  ELITE_REVIVE_SPEED_MULT,
  ELITE_REVIVE_TICKS,
  ENHANCE_MUTATION_RANGES,
  ENHANCE_NORMAL_RANGES,
  FRENZY_DURATION_TICKS,
  FRENZY_SPEED_MULTIPLIER,
  getEggHpForWave,
  getEnhanceCost,
  getEnhanceSuccessRate,
  getMeteorDamageForWave,
  getMutationChance,
  getPetEffectiveStats,
  getPetTierSpec,
  isMutationSuccess,
  KNOCKBACK_DISTANCE,
  MAX_CRIT_CHANCE,
  MAX_ENHANCE_PER_TIER,
  MIN_EGG_INTERVAL_TICKS,
  MUTATION_FAIL_REFUND,
  SHAMAN_BIND_DURATION_TICKS,
  SHAMAN_CAST_RANGE,
  SIM_DT,
  SKILL_SPECS,
  SLOW_DURATION_TICKS,
  SLOW_SPEED_FACTOR,
} from '../src/config/constants.ts';
import { getLevelConfig, LEVEL_LIST } from '../src/config/levels.ts';
import { computeBladeHitHalfAngle, GameSimulation } from '../src/sim/simulation.ts';
import type { GameEvent, LevelId, PathWaypoint, Pet, Phase } from '../src/sim/types.ts';

function snapshot(sim: GameSimulation): string {
  return JSON.stringify(sim.state);
}

function polylineLength(points: PathWaypoint[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return total;
}

function pointToSegmentDist(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Follow dense groups and the boss, moving the strongest unbound defender first. */
function reposition(sim: GameSimulation, level: ReturnType<typeof getLevelConfig>): void {
  const s = sim.state;
  const targets = [...s.enemies.filter(e => e.reviveState !== 'reviving'), ...s.eggs];
  const claimed = new Set<number>();
  const covered = new Set<typeof targets[number]>();
  for (const p of [...s.pets].sort((a, b) => b.tier - a.tier)) {
    if (p.slotId === null || p.boundTicks) continue;
    const stats = getPetEffectiveStats(p, false);
    const reaches = (i: number, e: typeof targets[number]) => {
      const slot = level.slots[i];
      return (stats.canCrossElevation || slot.elevation === e.elevation) &&
        Math.hypot(slot.x - e.x, slot.y - e.y) <= stats.orbitRadius + e.radius;
    };
    let best = p.slotId;
    let max = -Infinity;
    for (let i = 0; i < level.slots.length; i++) {
      if (claimed.has(i)) continue;
      const slot = level.slots[i];
      if (p.tier === 6 && s.enemies.some(e => e.kind === 'shaman' && e.castCooldownTicks <= 10 &&
        slot.elevation === e.elevation && Math.hypot(slot.x - e.x, slot.y - e.y) < SHAMAN_CAST_RANGE + 8)) continue;
      const other = s.pets.find(q => q.slotId === i);
      if (other && other !== p && (other.boundTicks || other.tier === p.tier)) continue;
      let score = i === p.slotId ? 0.4 : 0;
      for (const e of targets) {
        if (!reaches(i, e)) continue;
        const priority = !('kind' in e) ? 2 : e.kind === 'boss' ? 100 : e.kind === 'shaman' ? 2 : 1;
        score += priority * (1 + (e.distance / 600) ** 3) * (covered.has(e) ? 0.3 : 1);
      }
      if (score > max) {
        max = score;
        best = i;
      }
    }
    if (best !== p.slotId) sim.dispatch({ type: 'drop', petId: p.id, slotId: best });
    claimed.add(best);
    for (const e of targets) if (reaches(best, e)) covered.add(e);
  }
}

interface PlaythroughOptions {
  evolutionStrategy?: 'safe' | 'mutation';
  maxTicks?: number;
  stopAtEvolution?: boolean;
  stopAtTier4?: boolean;
  stopAtWave?: number;
  delayDefenseTicks?: number;
  useSkills?: boolean;
  useEnhance?: boolean;
  reserveCrystals?: number;
}

/**
 * Automated player using ONLY public dispatch() commands (zero cheats).
 * Balances both elevations (valley e=0 and plateau e=1), prioritizes key chokes/hairpins,
 * and targets shamans/elites/boss with skills.
 */
function runPlaythrough(
  levelId: LevelId,
  seed: number,
  options: PlaythroughOptions = {},
): {
  sim: GameSimulation;
  events: GameEvent[];
  evolutionTriggered: boolean;
  skillCasts: number;
  bossSeconds: number;
  bossProgress: number;
} {
  const sim = new GameSimulation(levelId, seed);
  const level = getLevelConfig(levelId);
  const lenByRoute = {
    upper: polylineLength(level.routes.upper),
    lower: polylineLength(level.routes.lower),
  };
  const lowOrder = levelId === 3 ? [0, 3, 4, 1, 2] : [0, 4, 1, 3, 2];
  const highOrder = levelId === 3 ? [6, 7, 5, 9, 8] : [5, 6, 9, 8, 7];

  const allEvents: GameEvent[] = [];
  const maxTicks = options.maxTicks ?? 60000;
  const delayDefenseTicks = options.delayDefenseTicks ?? 0;
  const evolutionStrategy = options.evolutionStrategy ?? 'safe';
  const useSkills = options.useSkills ?? true;
  const useEnhance = options.useEnhance ?? true;
  const reserveCrystals = options.reserveCrystals ?? 0;
  let evolutionTriggered = false;
  let skillCasts = 0;
  let bossTicks = 0;
  let bossProgress = 0;
  const result = () => ({
    sim, events: allEvents, evolutionTriggered, skillCasts, bossSeconds: bossTicks / 60, bossProgress,
  });

  if (delayDefenseTicks > 0 && level.slots.length >= 10) {
    // Move initial pets to back slots initially to allow controlled early damage
    const initIds = sim.state.pets.map((p) => p.id);
    if (initIds[0] !== undefined) {
      sim.dispatch({ type: 'drop', petId: initIds[0], slotId: 3 });
    }
    if (initIds[1] !== undefined) {
      sim.dispatch({ type: 'drop', petId: initIds[1], slotId: 7 });
    }
  }

  for (let t = 0; t < maxTicks; t += 1) {
    if (sim.state.phase === 'won' || sim.state.phase === 'lost') {
      break;
    }

    const boss = sim.state.enemies.find(e => e.kind === 'boss');
    if (boss) {
      bossTicks++;
      bossProgress = boss.distance / lenByRoute[boss.routeId];
    }
    if (sim.state.pets.some(p => p.tier > 6)) throw new Error('Tier overflow during campaign');
    if (options.stopAtWave !== undefined && sim.state.wave >= options.stopAtWave) {
      break;
    }

    if (sim.state.phase === 'evolving') {
      evolutionTriggered = true;
      if (options.stopAtEvolution) {
        break;
      }
      sim.dispatch({ type: 'evolve', choice: evolutionStrategy });
    }

    if (options.stopAtTier4 && sim.state.pets.some((p) => p.tier >= 4)) {
      break;
    }

    if (t >= delayDefenseTicks && t % 10 === 0 && sim.state.phase === 'running') {
      // 1. Deploy any bench pets to empty slots balancing both elevations
      for (const pet of [...sim.state.pets]) {
        if (pet.slotId !== null) continue;
        const occ = new Set(
          sim.state.pets.filter((p) => p.slotId !== null).map((p) => p.slotId as number),
        );
        const lowCnt = sim.state.pets.filter(
          (p) => p.slotId !== null && level.slots[p.slotId].elevation === 0,
        ).length;
        const highCnt = sim.state.pets.filter(
          (p) => p.slotId !== null && level.slots[p.slotId].elevation === 1,
        ).length;
        const pref = lowCnt <= highCnt ? [...lowOrder, ...highOrder] : [...highOrder, ...lowOrder];
        for (const s of pref) {
          if (!occ.has(s) && sim.dispatch({ type: 'drop', petId: pet.id, slotId: s })) {
            break;
          }
        }
      }

      // 2. Merge matching tiers (highest first), skipping bound pets and keeping both routes covered
      const byTier = new Map<number, Pet[]>();
      for (const p of sim.state.pets) {
        if (p.boundTicks > 0) continue;
        const list = byTier.get(p.tier) ?? [];
        list.push(p);
        byTier.set(p.tier, list);
      }
      const rankList = [
        lowOrder[0],
        highOrder[0],
        lowOrder[1],
        highOrder[1],
        ...lowOrder.slice(2),
        ...highOrder.slice(2),
      ];
      for (const tier of [...byTier.keys()].sort((a, b) => b - a)) {
        const group = byTier.get(tier)!;
        if (tier >= 6 || group.length < 2) continue;
        if (tier === 5 && !sim.state.pets.some(p => p.tier >= 3 && p.tier < 5)) continue;
        const onBench = group.filter((p) => p.slotId === null);
        const onBoard = group.filter((p) => p.slotId !== null);
        if (onBoard.length === 0) continue;

        const sorted = [...onBoard].sort(
          (a, b) => rankList.indexOf(a.slotId!) - rankList.indexOf(b.slotId!),
        );
        const target = sorted[0];
        const source = onBench.length > 0 ? onBench[0] : sorted[sorted.length - 1];
        if (source.id !== target.id && target.slotId !== null) {
          sim.dispatch({ type: 'drop', petId: source.id, slotId: target.slotId });
          if (sim.state.pendingEvolution !== null) {
            evolutionTriggered = true;
            if (options.stopAtEvolution) {
              allEvents.push(...sim.drainEvents());
              return result();
            }
            sim.dispatch({ type: 'evolve', choice: evolutionStrategy });
          }
          break;
        }
      }

      if (options.stopAtTier4 && sim.state.pets.some((p) => p.tier >= 4)) {
        allEvents.push(...sim.drainEvents());
        return result();
      }

      // 3. Move defenders as targets advance, including during the boss fight.
      reposition(sim, level);

      // 4. Enhance highest-tier eligible pet (>= 4) while reserving tactical skill budget
      if (useEnhance && sim.state.phase === 'running') {
        const enhanceable = sim.state.pets
          .filter((p) => p.tier >= 4 && p.enhanceCountAtTier < MAX_ENHANCE_PER_TIER)
          .sort((a, b) => b.tier - a.tier);
        if (enhanceable.length > 0) {
          const top = enhanceable[0];
          const cost = getEnhanceCost(top.tier);
          const minKeep = Math.max(reserveCrystals, useSkills ? (sim.state.wave >= 18 ? 64 : sim.state.wave <= 11 ? 20 : 0) : 0);
          if (sim.state.crystals >= cost + minKeep) {
            sim.dispatch({ type: 'enhance', petId: top.id });
          }
        }
      }

      // 5. Cast tactical skills (meteor shamans/boss, frenzy on boss/late waves, knockback/slow near gate)
      if (useSkills && sim.state.phase === 'running') {
        const activeEnemies = sim.state.enemies.filter((e) => e.reviveState !== 'reviving');
        const boss = activeEnemies.find((e) => e.kind === 'boss');
        const activeShamans = activeEnemies.filter((e) => e.kind === 'shaman');
        const boundCount = sim.state.pets.filter((p) => p.boundTicks > 0).length;

        if (boss) {
          if (
            sim.state.cooldownTicks.frenzy === 0 &&
            sim.state.crystals >= SKILL_SPECS.frenzy.cost + reserveCrystals
          ) {
            if (sim.dispatch({ type: 'cast', skill: 'frenzy' })) skillCasts += 1;
          } else if (
            boss.hp <= getMeteorDamageForWave(sim.state.wave) && sim.state.cooldownTicks.meteor === 0 &&
            sim.state.crystals >= SKILL_SPECS.meteor.cost + reserveCrystals
          ) {
            if (sim.dispatch({ type: 'cast', skill: 'meteor', target: { x: boss.x, y: boss.y } })) {
              skillCasts += 1;
            }
          } else if (
            sim.state.cooldownTicks.slow === 0 &&
            sim.state.crystals >= SKILL_SPECS.slow.cost + reserveCrystals &&
            sim.state.activeEffects.slowTicks === 0
          ) {
            if (sim.dispatch({ type: 'cast', skill: 'slow' })) skillCasts += 1;
          } else if (
            sim.state.cooldownTicks.knockback === 0 &&
            sim.state.crystals >= SKILL_SPECS.knockback.cost + reserveCrystals &&
            boss.distance / lenByRoute[boss.routeId] > 0.72
          ) {
            if (sim.dispatch({ type: 'cast', skill: 'knockback' })) skillCasts += 1;
          }
        } else if (
          boundCount > 0 && sim.state.wave <= 11 &&
          activeShamans.length > 0 &&
          sim.state.cooldownTicks.meteor === 0 &&
          sim.state.crystals >= SKILL_SPECS.meteor.cost + reserveCrystals
        ) {
          const s = activeShamans[0];
          if (sim.dispatch({ type: 'cast', skill: 'meteor', target: { x: s.x, y: s.y } })) {
            skillCasts += 1;
          }
        } else if (activeEnemies.length >= 1) {
          const front = [...activeEnemies].sort(
            (a, b) => b.distance / lenByRoute[b.routeId] - a.distance / lenByRoute[a.routeId],
          )[0];
          const prog = front.distance / lenByRoute[front.routeId];
          if (
            prog > 0.94 &&
            sim.state.cooldownTicks.knockback === 0 &&
            sim.state.crystals >= SKILL_SPECS.knockback.cost + reserveCrystals
          ) {
            if (sim.dispatch({ type: 'cast', skill: 'knockback' })) skillCasts += 1;
          } else if (
            prog > 0.9 &&
            sim.state.activeEffects.slowTicks === 0 &&
            sim.state.cooldownTicks.slow === 0 &&
            sim.state.crystals >= SKILL_SPECS.slow.cost + reserveCrystals
          ) {
            if (sim.dispatch({ type: 'cast', skill: 'slow' })) skillCasts += 1;
          } else if (
            sim.state.wave >= 9 && sim.state.wave < 18 &&
            activeEnemies.length >= 4 &&
            sim.state.cooldownTicks.frenzy === 0 &&
            sim.state.crystals >= SKILL_SPECS.frenzy.cost + 24 + reserveCrystals
          ) {
            if (sim.dispatch({ type: 'cast', skill: 'frenzy' })) skillCasts += 1;
          }
        }
      }
    }

    sim.step(SIM_DT);
    allEvents.push(...sim.drainEvents());
  }

  return result();
}

describe('1. Determinism, Pause/Evolving Freeze, and Invalid dt Safety', () => {
  test('same seed and command sequence produce byte-identical state', () => {
    const a = new GameSimulation(1, 424242);
    const b = new GameSimulation(1, 424242);

    for (let tick = 0; tick < 2400; tick += 1) {
      if (tick === 240) {
        expect(a.dispatch({ type: 'drop', petId: 2, slotId: 6 })).toBe(
          b.dispatch({ type: 'drop', petId: 2, slotId: 6 }),
        );
      }
      if (tick === 1200 && a.state.crystals >= SKILL_SPECS.knockback.cost) {
        expect(a.dispatch({ type: 'cast', skill: 'knockback' })).toBe(
          b.dispatch({ type: 'cast', skill: 'knockback' }),
        );
      }
      if (tick === 1800 && a.state.crystals >= SKILL_SPECS.slow.cost) {
        expect(a.dispatch({ type: 'cast', skill: 'slow' })).toBe(b.dispatch({ type: 'cast', skill: 'slow' }));
      }
      a.step(SIM_DT);
      b.step(SIM_DT);
    }

    expect(snapshot(a)).toBe(snapshot(b));
  });

  test('pausing freezes combat, eggs, cooldowns, and tick across 600 steps and rejects non-resume commands', () => {
    const sim = new GameSimulation(1, 1001);
    for (let i = 0; i < 240; i += 1) sim.step(SIM_DT);
    sim.drainEvents();

    expect(sim.dispatch({ type: 'pause' })).toBe(true);
    expect(sim.state.phase).toBe('paused');
    const frozen = snapshot(sim);

    for (let i = 0; i < 600; i += 1) {
      sim.step(SIM_DT);
    }
    expect(snapshot(sim)).toBe(frozen);
    expect(sim.drainEvents()).toHaveLength(0);

    expect(sim.dispatch({ type: 'drop', petId: 1, slotId: 1 })).toBe(false);
    expect(sim.dispatch({ type: 'cast', skill: 'knockback' })).toBe(false);
    expect(sim.dispatch({ type: 'enhance', petId: 1 })).toBe(false);
    expect(snapshot(sim)).toBe(frozen);

    expect(sim.dispatch({ type: 'resume' })).toBe(true);
    expect(sim.state.phase).toBe('running');
    sim.step(SIM_DT);
    expect(sim.state.tick).toBe(241);
  });

  test('step ignores NaN, Infinity, negative, and zero dt without polluting state', () => {
    const sim = new GameSimulation(1, 1002);
    for (let i = 0; i < 120; i += 1) sim.step(SIM_DT);
    sim.drainEvents();

    const before = snapshot(sim);
    const tickBefore = sim.state.tick;

    sim.step(Number.NaN);
    sim.step(Number.POSITIVE_INFINITY);
    sim.step(Number.NEGATIVE_INFINITY);
    sim.step(-1);
    sim.step(0);

    expect(snapshot(sim)).toBe(before);
    expect(sim.drainEvents()).toHaveLength(0);

    sim.step(SIM_DT);
    expect(sim.state.tick).toBe(tickBefore + 1);
    expect(Number.isFinite(sim.state.elapsed)).toBe(true);
    expect(Number.isFinite(sim.state.pets[0].angle)).toBe(true);
  });
});

describe('2. Forked Dual-Path Elevation Isolation & Floating Cross-Elevation Breakthrough', () => {
  test('T4/T5-safe at south cliff S9 (e=1) covers lower y=556 planarly but scores 0 hits on e=0 enemies & eggs; T5-mutation/T6 hits BOTH e=1 and e=0', () => {
    const level = getLevelConfig(1);
    const slot9 = level.slots[9];
    expect(slot9).toEqual({ x: 402, y: 452, elevation: 1 });
    const distToLowerRoad = 556 - slot9.y;
    expect(distToLowerRoad).toBe(104);
    expect(getPetTierSpec(4).orbitRadius + 15 + BLADE_HALF_WIDTH).toBeGreaterThan(distToLowerRoad);

    // Part A: Put T4 (金狮圣骑) at S9, verify it scores ZERO hits on e=0 lower-route enemies & eggs passing directly under S9!
    const runT4 = runPlaythrough(1, 202601, {
      stopAtTier4: true,
      useEnhance: false,
      useSkills: false,
    });
    const simT4 = runT4.sim;
    const t4 = simT4.state.pets.find((p) => p.tier === 4)!;
    expect(t4).toBeDefined();
    expect(getPetEffectiveStats(t4, false).name).toBe('金狮圣骑');
    expect(getPetEffectiveStats(t4, false).canCrossElevation).toBe(false);

    if (t4.slotId !== 9) {
      expect(simT4.dispatch({ type: 'drop', petId: t4.id, slotId: 9 })).toBe(true);
    }
    // Move all other pets off e=0 onto plateau slots (5,6,7,8) so lower-route enemies & eggs pass untouched below S9
    for (const pet of [...simT4.state.pets]) {
      if (pet.id === t4.id || pet.slotId === null) continue;
      if (level.slots[pet.slotId].elevation === 0) {
        const freeHigh = [5, 6, 7, 8].find((s) => !simT4.state.pets.some((p) => p.slotId === s));
        if (freeHigh !== undefined) {
          simT4.dispatch({ type: 'drop', petId: pet.id, slotId: freeHigh });
        }
      }
    }

    const seenLowerEnemy = new Set<number>();
    const seenLowerEgg = new Set<number>();
    let illegalT4HitsOnLower = 0;

    for (let t = 0; t < 4200 && simT4.state.phase === 'running'; t += 1) {
      const elevByEnemy = new Map(simT4.state.enemies.map((e) => [e.id, e.elevation]));
      const elevByEgg = new Map(simT4.state.eggs.map((g) => [g.id, g.elevation]));
      simT4.step(SIM_DT);
      const evs = simT4.drainEvents();
      for (const e of simT4.state.enemies) {
        if (e.elevation === 0 && Math.hypot(e.x - slot9.x, e.y - slot9.y) <= 108) {
          seenLowerEnemy.add(e.id);
        }
      }
      for (const g of simT4.state.eggs) {
        if (g.elevation === 0 && Math.hypot(g.x - slot9.x, g.y - slot9.y) <= 108) {
          seenLowerEgg.add(g.id);
        }
      }
      for (const ev of evs) {
        // Strictly check our sole T4 pet at S9 (newly hatched T1s spawn into empty S0 on e=0)
        if (ev.type === 'bladeHit' && ev.petTier === 4) {
          const elev =
            ev.targetKind === 'enemy' ? elevByEnemy.get(ev.targetId) : elevByEgg.get(ev.targetId);
          if (elev === 0) illegalT4HitsOnLower += 1;
        }
      }
      // Keep S0..S4 clear if an upper egg hatches into S0 so lower-route targets pass freely under S9
      for (const pet of [...simT4.state.pets]) {
        if (pet.id !== t4.id && pet.slotId !== null && level.slots[pet.slotId].elevation === 0) {
          const freeHigh = [5, 6, 7, 8].find((s) => !simT4.state.pets.some((p) => p.slotId === s));
          if (freeHigh !== undefined) simT4.dispatch({ type: 'drop', petId: pet.id, slotId: freeHigh });
        }
      }
    }
    expect(seenLowerEnemy.size).toBeGreaterThanOrEqual(1);
    expect(seenLowerEgg.size).toBeGreaterThanOrEqual(1);
    expect(illegalT4HitsOnLower).toBe(0);

    // Part B: Obtain T5 mutation (炎翼魔龙) via public dispatch() evolution and verify it hits BOTH e=1 and e=0 from S9!
    let verifiedCrossElevation = false;
    for (let seed = 101; seed < 140 && !verifiedCrossElevation; seed += 1) {
      const runEvo = runPlaythrough(1, seed, {
        stopAtEvolution: true,
        useEnhance: false,
        useSkills: true,
      });
      const sim = runEvo.sim;
      if (!sim.state.pendingEvolution) continue;
      sim.drainEvents();
      expect(sim.dispatch({ type: 'evolve', choice: 'mutation' })).toBe(true);
      const resolved = sim.drainEvents().find((e) => e.type === 'evolutionResolved');
      if (!resolved || resolved.type !== 'evolutionResolved' || resolved.outcome !== 'mutation_success') {
        continue;
      }

      const dragon = sim.state.pets.find((p) => p.id === resolved.petId)!;
      expect(getPetEffectiveStats(dragon, false).name).toBe('炎翼魔龙');
      expect(getPetEffectiveStats(dragon, false).canCrossElevation).toBe(true);

      if (dragon.slotId !== 9) {
        sim.dispatch({ type: 'drop', petId: dragon.id, slotId: 9 });
      }
      for (const pet of [...sim.state.pets]) {
        if (pet.id === dragon.id || pet.slotId === null) continue;
        if (level.slots[pet.slotId].elevation === 0) {
          const freeHigh = [5, 6, 7, 8].find((s) => !sim.state.pets.some((p) => p.slotId === s));
          if (freeHigh !== undefined) {
            sim.dispatch({ type: 'drop', petId: pet.id, slotId: freeHigh });
          }
        }
      }

      let hitUpperFromS9 = false;
      let hitLowerFromS9 = false;
      for (let t = 0; t < 4500 && sim.state.phase === 'running'; t += 1) {
        const elevByEnemy = new Map(sim.state.enemies.map((e) => [e.id, e.elevation]));
        const elevByEgg = new Map(sim.state.eggs.map((g) => [g.id, g.elevation]));
        sim.step(SIM_DT);
        for (const ev of sim.drainEvents()) {
          if (ev.type === 'bladeHit' && ev.petTier === 5) {
            const elev =
              ev.targetKind === 'enemy' ? elevByEnemy.get(ev.targetId) : elevByEgg.get(ev.targetId);
            if (elev === 1 && Math.hypot(ev.x - slot9.x, ev.y - slot9.y) <= 135) {
              hitUpperFromS9 = true;
            }
            if (elev === 0 && Math.hypot(ev.x - slot9.x, ev.y - slot9.y) <= 135) {
              hitLowerFromS9 = true;
            }
          }
        }
        if (hitUpperFromS9 && hitLowerFromS9) {
          verifiedCrossElevation = true;
          break;
        }
      }
    }
    expect(verifiedCrossElevation).toBe(true);
  });

  test('all 4 active skills ignore elevation and affect e=0 and e=1 enemies/towers simultaneously', () => {
    const sim = new GameSimulation(1, 202605);
    const level = getLevelConfig(1);

    let readyTick = false;
    for (let t = 0; t < 3000; t += 1) {
      if (sim.state.wave === 2 && !readyTick) {
        const [p0, p1] = sim.state.pets;
        if (p0 && p0.slotId !== 3) sim.dispatch({ type: 'drop', petId: p0.id, slotId: 3 });
        if (p1 && p1.slotId !== 9) sim.dispatch({ type: 'drop', petId: p1.id, slotId: 9 });
      }
      sim.step(SIM_DT);
      sim.drainEvents();
      const hasE0 = sim.state.enemies.some((e) => e.elevation === 0 && e.distance > 180);
      const hasE1 = sim.state.enemies.some((e) => e.elevation === 1 && e.distance > 220);
      if (hasE0 && hasE1 && sim.state.crystals >= 20) {
        readyTick = true;
        break;
      }
    }
    expect(readyTick).toBe(true);

    // 1. Knockback affects BOTH e=0 and e=1
    const e0Target = sim.state.enemies.find((e) => e.elevation === 0 && e.distance > 180)!;
    const e1Target = sim.state.enemies.find((e) => e.elevation === 1 && e.distance > 220)!;
    const d0Before = e0Target.distance;
    const d1Before = e1Target.distance;
    expect(sim.dispatch({ type: 'cast', skill: 'knockback' })).toBe(true);
    expect(e0Target.distance).toBeCloseTo(d0Before - KNOCKBACK_DISTANCE, 5);
    expect(e1Target.distance).toBeCloseTo(d1Before - KNOCKBACK_DISTANCE, 5);

    // 2. Slow affects BOTH e=0 and e=1
    const sim2 = new GameSimulation(1, 202605);
    for (let t = 0; t < 3000; t += 1) {
      if (sim2.state.wave === 2) {
        const [p0, p1] = sim2.state.pets;
        if (p0 && p0.slotId !== 3) sim2.dispatch({ type: 'drop', petId: p0.id, slotId: 3 });
        if (p1 && p1.slotId !== 9) sim2.dispatch({ type: 'drop', petId: p1.id, slotId: 9 });
      }
      sim2.step(SIM_DT);
      sim2.drainEvents();
      if (
        sim2.state.enemies.some((e) => e.elevation === 0 && e.distance > 180) &&
        sim2.state.enemies.some((e) => e.elevation === 1 && e.distance > 220) &&
        sim2.state.crystals >= 20
      ) {
        break;
      }
    }
    const sE0 = sim2.state.enemies.find((e) => e.elevation === 0 && e.distance > 180)!;
    const sE1 = sim2.state.enemies.find((e) => e.elevation === 1 && e.distance > 220)!;
    expect(sim2.dispatch({ type: 'cast', skill: 'slow' })).toBe(true);
    const sd0 = sE0.distance;
    const sd1 = sE1.distance;
    sim2.step(SIM_DT);
    expect(sE0.distance - sd0).toBeCloseTo(sE0.speed * SLOW_SPEED_FACTOR * SIM_DT, 6);
    expect(sE1.distance - sd1).toBeCloseTo(sE1.speed * SLOW_SPEED_FACTOR * SIM_DT, 6);

    // 3. Frenzy boosts BOTH e=0 and e=1 towers simultaneously
    const sim3 = new GameSimulation(1, 202605);
    for (let t = 0; t < 4500; t += 1) {
      if (sim3.state.wave === 2 && sim3.state.crystals >= 20) {
        const lp = sim3.state.pets.find((p) => p.slotId !== null && level.slots[p.slotId].elevation === 0)!;
        const hp = sim3.state.pets.find((p) => p.slotId !== null && level.slots[p.slotId].elevation === 1)!;
        const lpNormal = getPetEffectiveStats(lp, false);
        const hpNormal = getPetEffectiveStats(hp, false);
        expect(sim3.dispatch({ type: 'cast', skill: 'frenzy' })).toBe(true);
        const aL = lp.angle;
        const aH = hp.angle;
        sim3.step(SIM_DT);
        expect(lp.angle - aL).toBeCloseTo(lpNormal.angularSpeed * FRENZY_SPEED_MULTIPLIER * SIM_DT, 6);
        expect(hp.angle - aH).toBeCloseTo(hpNormal.angularSpeed * FRENZY_SPEED_MULTIPLIER * SIM_DT, 6);
        break;
      }
      sim3.step(SIM_DT);
    }

    // 4. Meteor hits BOTH e=0 and e=1 enemies within 110px simultaneously
    const sim4 = new GameSimulation(1, 202605);
    let verifiedMeteorBothElevs = false;
    for (let t = 0; t < 3500; t += 1) {
      if (sim4.state.wave === 2) {
        const [p0, p1] = sim4.state.pets;
        if (p0 && p0.slotId !== 3) sim4.dispatch({ type: 'drop', petId: p0.id, slotId: 3 });
        if (p1 && p1.slotId !== 9) sim4.dispatch({ type: 'drop', petId: p1.id, slotId: 9 });
      }
      sim4.step(SIM_DT);
      sim4.drainEvents();
      if (sim4.state.crystals < SKILL_SPECS.meteor.cost) continue;
      const e0s = sim4.state.enemies.filter((e) => e.elevation === 0);
      const e1s = sim4.state.enemies.filter((e) => e.elevation === 1);
      for (const a of e0s) {
        for (const b of e1s) {
          if (Math.hypot(a.x - b.x, a.y - b.y) <= 210) {
            const mx = (a.x + b.x) * 0.5;
            const my = (a.y + b.y) * 0.5;
            sim4.drainEvents();
            expect(sim4.dispatch({ type: 'cast', skill: 'meteor', target: { x: mx, y: my } })).toBe(true);
            const evs = sim4.drainEvents();
            const hitIds = new Set(
              evs.filter((e) => e.type === 'bladeHit').map((e) => (e.type === 'bladeHit' ? e.targetId : -1)),
            );
            expect(hitIds.has(a.id)).toBe(true);
            expect(hitIds.has(b.id)).toBe(true);
            verifiedMeteorBothElevs = true;
            break;
          }
        }
        if (verifiedMeteorBothElevs) break;
      }
      if (verifiedMeteorBothElevs) break;
    }
    expect(verifiedMeteorBothElevs).toBe(true);
  });
});

describe('3. Vine Shaman Binding Full State Machine & Zero-Deadlock', () => {
  test('shaman respects elevation isolation, freezes bound pet & rejects drops, and cleanly unbinds on caster_killed, expired (300 ticks), and caster_exited', () => {
    const level = getLevelConfig(1);

    const baseRun = () =>
      runPlaythrough(1, 202610, {
        stopAtWave: 5,
        useEnhance: false,
        useSkills: false,
      }).sim;

    // Sub-test A: Low-valley (e=0) shaman NEVER binds high-plateau (e=1) tower even when planar distance < 190px
    const simIso = baseRun();
    // Move all pets onto high plateau slots (S5..S9), placing pets on cliff-edge S8 and S9
    const plateauSlots = [8, 9, 5, 6, 7];
    for (const pet of [...simIso.state.pets]) {
      if (pet.slotId !== null && level.slots[pet.slotId].elevation === 0) {
        const freeHigh = plateauSlots.find((s) => !simIso.state.pets.some((p) => p.slotId === s));
        if (freeHigh !== undefined) {
          simIso.dispatch({ type: 'drop', petId: pet.id, slotId: freeHigh });
        }
      }
    }
    if (!simIso.state.pets.some((p) => p.slotId === 8)) {
      const anyPet = simIso.state.pets.find((p) => p.slotId !== null)!;
      simIso.dispatch({ type: 'drop', petId: anyPet.id, slotId: 8 });
    }
    expect(
      simIso.state.pets.filter((p) => p.slotId !== null && level.slots[p.slotId].elevation === 0),
    ).toHaveLength(0);

    let lowShamanCameWithinRangeOfHighSlot = false;
    let illegalCrossElevBind = false;
    for (let t = 0; t < 2600 && simIso.state.phase === 'running'; t += 1) {
      simIso.step(SIM_DT);
      const evs = simIso.drainEvents();
      const lowShamans = simIso.state.enemies.filter((e) => e.kind === 'shaman' && e.routeId === 'lower');
      for (const s of lowShamans) {
        if (s.elevation === 0 && Math.hypot(s.x - level.slots[8].x, s.y - level.slots[8].y) < SHAMAN_CAST_RANGE) {
          lowShamanCameWithinRangeOfHighSlot = true;
        }
      }
      for (const ev of evs) {
        if (ev.type === 'towerBound') {
          const caster = simIso.state.enemies.find((e) => e.id === ev.casterId);
          if (caster && caster.routeId === 'lower' && level.slots[ev.slotId].elevation === 1) {
            illegalCrossElevBind = true;
          }
        }
      }
    }
    expect(lowShamanCameWithinRangeOfHighSlot).toBe(true);
    expect(illegalCrossElevBind).toBe(false);

    // Sub-test B: Path (1) caster_killed — verify frozen angle, 0 damage, drop rejection, and immediate unbind on shaman kill
    const simKill = baseRun();
    // Move any front-fork S0 pet back to S1 (e=0) and S5 pet to S6 (e=1) so W5 shamans live past their 45-tick initial cast delay
    const petAt0 = simKill.state.pets.find((p) => p.slotId === 0);
    if (petAt0) {
      const targetLow = !simKill.state.pets.some((p) => p.slotId === 1) ? 1 : 2;
      simKill.dispatch({ type: 'drop', petId: petAt0.id, slotId: targetLow });
    }
    const petAt5 = simKill.state.pets.find((p) => p.slotId === 5);
    if (petAt5) {
      const targetHigh = !simKill.state.pets.some((p) => p.slotId === 6) ? 6 : 7;
      simKill.dispatch({ type: 'drop', petId: petAt5.id, slotId: targetHigh });
    }
    let boundEvent: Extract<GameEvent, { type: 'towerBound' }> | null = null;
    for (let t = 0; t < 2400 && simKill.state.phase === 'running'; t += 1) {
      simKill.step(SIM_DT);
      const ev = simKill.drainEvents().find((e) => e.type === 'towerBound');
      if (ev && ev.type === 'towerBound') {
        boundEvent = ev;
        break;
      }
    }
    expect(boundEvent).not.toBeNull();
    const boundPet = simKill.state.pets.find((p) => p.id === boundEvent!.petId)!;
    const boundSlot = boundPet.slotId!;
    const otherPet = simKill.state.pets.find((p) => p.id !== boundPet.id && p.slotId !== null)!;
    const emptySlot = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].find(
      (s) => !simKill.state.pets.some((p) => p.slotId === s),
    )!;

    expect(boundPet.boundTicks).toBe(SHAMAN_BIND_DURATION_TICKS);
    expect(boundPet.boundByEnemyId).toBe(boundEvent!.casterId);

    expect(simKill.dispatch({ type: 'drop', petId: boundPet.id, slotId: emptySlot })).toBe(false);
    expect(simKill.dispatch({ type: 'drop', petId: otherPet.id, slotId: boundSlot })).toBe(false);

    const frozenAngle = boundPet.angle;
    for (let k = 0; k < 5; k += 1) {
      simKill.step(SIM_DT);
      simKill.drainEvents();
      expect(boundPet.angle).toBe(frozenAngle);
    }

    const caster = simKill.state.enemies.find((e) => e.id === boundEvent!.casterId)!;
    expect(caster).toBeDefined();
    expect(simKill.state.crystals).toBeGreaterThanOrEqual(SKILL_SPECS.meteor.cost);
    simKill.drainEvents();
    expect(simKill.dispatch({ type: 'cast', skill: 'meteor', target: { x: caster.x, y: caster.y } })).toBe(true);
    const killEvents = simKill.drainEvents();
    const unbindKill = killEvents.find((e) => e.type === 'towerUnbound' && e.petId === boundPet.id);
    expect(unbindKill).toBeDefined();
    if (unbindKill && unbindKill.type === 'towerUnbound') {
      expect(unbindKill.reason).toBe('caster_killed');
    }
    expect(boundPet.boundTicks).toBe(0);
    expect(boundPet.boundByEnemyId).toBeNull();
    simKill.step(SIM_DT);
    expect(boundPet.angle).toBeGreaterThan(frozenAngle);

    // Sub-test C: Path (2) expired — shaman stays alive for 300 ticks, bind expires at exact tick 300
    const simExp = baseRun();
    const petsExp = [...simExp.state.pets];
    for (let i = 1; i < petsExp.length; i += 1) {
      const p = petsExp[i];
      if (p.slotId !== null && level.slots[p.slotId].elevation === 0) {
        const freeHigh = [5, 6, 7, 8, 9].find((s) => !simExp.state.pets.some((q) => q.slotId === s));
        if (freeHigh !== undefined) simExp.dispatch({ type: 'drop', petId: p.id, slotId: freeHigh });
      }
    }
    // Put sole low-valley pet at S1 (138, 278, e=0) so lower shaman survives past 45-tick cast delay, binds S1, and walks > 300 ticks unharmed
    if (petsExp[0].slotId !== 1) {
      simExp.dispatch({ type: 'drop', petId: petsExp[0].id, slotId: 1 });
    }
    let expBoundPetId: number | null = null;
    let expTicks = 0;
    let observedExpired = false;
    for (let t = 0; t < 2600 && simExp.state.phase === 'running'; t += 1) {
      simExp.step(SIM_DT);
      const evs = simExp.drainEvents();
      if (expBoundPetId === null) {
        const bEv = evs.find((e) => e.type === 'towerBound' && e.slotId === 1);
        if (bEv && bEv.type === 'towerBound') {
          expBoundPetId = bEv.petId;
          expTicks = 0;
        }
      } else {
        expTicks += 1;
        const uEv = evs.find((e) => e.type === 'towerUnbound' && e.petId === expBoundPetId);
        if (uEv && uEv.type === 'towerUnbound') {
          expect(uEv.reason).toBe('expired');
          expect(expTicks).toBe(SHAMAN_BIND_DURATION_TICKS);
          observedExpired = true;
          break;
        }
      }
    }
    expect(observedExpired).toBe(true);

    // Sub-test D: Path (3) caster_exited — lower shaman walks near castle gate, binds S4 right before exit, then exits!
    const simExit = baseRun();
    for (const p of [...simExit.state.pets]) {
      if (p.slotId !== null && level.slots[p.slotId].elevation === 0) {
        const freeHigh = [5, 6, 7, 8, 9].find((s) => !simExit.state.pets.some((q) => q.slotId === s));
        if (freeHigh !== undefined) simExit.dispatch({ type: 'drop', petId: p.id, slotId: freeHigh });
      }
    }
    let placedBaitAtS4 = false;
    let exitBoundPetId: number | null = null;
    let observedExited = false;
    for (let t = 0; t < 3800 && simExit.state.phase === 'running'; t += 1) {
      const lowShaman = simExit.state.enemies.find((e) => e.kind === 'shaman' && e.routeId === 'lower');
      if (!placedBaitAtS4 && lowShaman && lowShaman.distance > 1230) {
        const bait = simExit.state.pets.find((p) => p.slotId !== null && p.boundTicks === 0)!;
        expect(simExit.dispatch({ type: 'drop', petId: bait.id, slotId: 4 })).toBe(true);
        placedBaitAtS4 = true;
      }
      simExit.step(SIM_DT);
      const evs = simExit.drainEvents();
      if (exitBoundPetId === null) {
        const bEv = evs.find((e) => e.type === 'towerBound' && e.slotId === 4);
        if (bEv && bEv.type === 'towerBound') {
          exitBoundPetId = bEv.petId;
        }
      } else {
        const uEv = evs.find((e) => e.type === 'towerUnbound' && e.petId === exitBoundPetId);
        if (uEv && uEv.type === 'towerUnbound') {
          expect(uEv.reason).toBe('caster_exited');
          observedExited = true;
          break;
        }
      }
    }
    expect(observedExited).toBe(true);
  });
});

describe('4. Reviving Elite State Machine & Anti-Double-Accounting', () => {
  test('first 0 HP triggers 48-tick invulnerable stasis (immune to blades/meteor/knockback), revives at 60% HP & 1.25x speed, and awards 2 crystals ONLY on true kill', () => {
    const run = runPlaythrough(1, 202601, {
      stopAtWave: 4,
      useEnhance: true,
      useSkills: true,
      reserveCrystals: 36,
    });
    const sim = run.sim;
    expect(sim.state.wave).toBe(4);

    let revivingId: number | null = null;
    let eliteMaxHp = 0;
    let eliteBaseSpeed = 0;

    for (let t = 0; t < 4000 && sim.state.phase === 'running'; t += 1) {
      reposition(sim, getLevelConfig(1));
      const eliteBefore = sim.state.enemies.find((e) => e.kind === 'elite');
      if (eliteBefore && eliteBaseSpeed === 0) {
        eliteMaxHp = eliteBefore.maxHp;
        eliteBaseSpeed = eliteBefore.speed;
      }
      const killsBefore = sim.state.kills;
      const crystalsBefore = sim.state.crystals;
      sim.step(SIM_DT);
      const evs = sim.drainEvents();
      const revEv = evs.find((e) => e.type === 'enemyReviving');
      if (revEv && revEv.type === 'enemyReviving') {
        revivingId = revEv.enemyId;
        expect(revEv.durationTicks).toBe(ELITE_REVIVE_TICKS);
        expect(evs.filter((e) => e.type === 'enemyKilled' && e.enemyId === revivingId)).toHaveLength(0);
        const otherKills = evs.filter((e) => e.type === 'enemyKilled').length;
        const otherRewards = evs.reduce(
          (sum, e) => sum + (e.type === 'enemyKilled' || e.type === 'waveCleared' ? e.reward : 0),
          0,
        );
        expect(sim.state.kills).toBe(killsBefore + otherKills);
        expect(sim.state.crystals).toBe(crystalsBefore + otherRewards);
        break;
      }
    }

    expect(revivingId).not.toBeNull();
    const elite = sim.state.enemies.find((e) => e.id === revivingId)!;
    expect(elite.reviveState).toBe('reviving');
    expect(elite.reviveTicks).toBe(ELITE_REVIVE_TICKS);
    expect(elite.hp).toBe(0);

    const stasisX = elite.x;
    const stasisY = elite.y;
    const stasisDist = elite.distance;

    // Knockback & meteor immunity during stasis
    expect(sim.state.crystals).toBeGreaterThanOrEqual(SKILL_SPECS.knockback.cost + SKILL_SPECS.meteor.cost);
    if (sim.state.cooldownTicks.knockback === 0) {
      expect(sim.dispatch({ type: 'cast', skill: 'knockback' })).toBe(true);
      expect(elite.distance).toBe(stasisDist);
      expect(elite.x).toBe(stasisX);
      expect(elite.y).toBe(stasisY);
    }
    if (sim.state.cooldownTicks.meteor === 0) {
      sim.drainEvents();
      expect(sim.dispatch({ type: 'cast', skill: 'meteor', target: { x: elite.x, y: elite.y } })).toBe(true);
      const mEvs = sim.drainEvents();
      expect(mEvs.filter((e) => e.type === 'bladeHit' && e.targetId === revivingId)).toHaveLength(0);
      expect(mEvs.filter((e) => e.type === 'enemyKilled' && e.enemyId === revivingId)).toHaveLength(0);
      expect(elite.reviveState).toBe('reviving');
    }

    let revivedEv: Extract<GameEvent, { type: 'enemyRevived' }> | null = null;
    for (let tick = 1; tick <= ELITE_REVIVE_TICKS; tick += 1) {
      sim.step(SIM_DT);
      const evs = sim.drainEvents();
      expect(evs.filter((e) => e.type === 'bladeHit' && e.targetId === revivingId)).toHaveLength(0);
      expect(elite.distance).toBe(stasisDist);
      if (tick < ELITE_REVIVE_TICKS) {
        expect(elite.reviveState).toBe('reviving');
        expect(evs.filter((e) => e.type === 'enemyRevived')).toHaveLength(0);
      } else {
        const found = evs.find((e) => e.type === 'enemyRevived' && e.enemyId === revivingId);
        expect(found).toBeDefined();
        if (found && found.type === 'enemyRevived') {
          revivedEv = found;
        }
      }
    }

    expect(revivedEv).not.toBeNull();
    expect(elite.reviveState).toBe('revived');
    expect(elite.hp).toBe(Math.round(eliteMaxHp * ELITE_REVIVE_HP_RATIO));
    expect(elite.speed).toBe(Math.round(eliteBaseSpeed * ELITE_REVIVE_SPEED_MULT));

    // Continue until true death -> exactly 1 enemyKilled with reward === 2
    let eliteKillEvents = 0;
    for (let t = 0; t < 2500 && sim.state.phase === 'running'; t += 1) {
      const crystalsBefore = sim.state.crystals;
      const killsBefore = sim.state.kills;
      sim.step(SIM_DT);
      const evs = sim.drainEvents();
      reposition(sim, getLevelConfig(1));
      const killed = evs.filter((e) => e.type === 'enemyKilled' && e.enemyId === revivingId);
      if (killed.length > 0) {
        expect(killed).toHaveLength(1);
        const kEv = killed[0];
        if (kEv.type === 'enemyKilled') {
          expect(kEv.reward).toBe(2);
        }
        const extraRewards = evs.reduce(
          (sum, e) =>
            sum +
            ((e.type === 'enemyKilled' && e.enemyId !== revivingId) || e.type === 'waveCleared'
              ? e.reward
              : 0),
          0,
        );
        const extraKills = evs.filter((e) => e.type === 'enemyKilled' && e.enemyId !== revivingId).length;
        expect(sim.state.crystals).toBe(crystalsBefore + 2 + extraRewards);
        expect(sim.state.kills).toBe(killsBefore + 1 + extraKills);
        eliteKillEvents += 1;
        break;
      }
    }
    expect(eliteKillEvents).toBe(1);
  });
});

describe('5. Tightened Economy Ledger, Adaptive Scaling, and Egg Pacing Floor', () => {
  test('all waves and bosses scale up as base HP and starting crystals decrease', () => {
    expect(LEVEL_LIST.map(l => l.baseMaxHp)).toEqual([10, 8, 6]);
    expect(LEVEL_LIST.map(l => l.startingCrystals)).toEqual([10, 8, 6]);
    expect(LEVEL_LIST.map(l => l.eggSpeed)).toEqual([48, 52, 55]);
    const [first, second, third] = LEVEL_LIST;
    expect(first.waves[0].groups[0]).toMatchObject({
      count: 1, route: 'lower', spec: { kind: 'shield', speed: 26, maxHp: 135, armor: 2, baseDamage: 2 },
    });
    expect(first.waves[3].groups[0].spec).toMatchObject({ kind: 'elite', maxHp: 340, canRevive: true });
    for (const [easy, hard] of [[first, second], [second, third]]) {
      const specs = (l: typeof first) => [...l.waves.flatMap(w => w.groups.map(g => g.spec)), l.boss];
      const harder = specs(hard);
      specs(easy).forEach((spec, i) => {
        expect(harder[i].kind).toBe(spec.kind);
        expect(harder[i].maxHp).toBeGreaterThan(spec.maxHp);
        expect(harder[i].speed).toBeGreaterThan(spec.speed);
        expect(harder[i].armor).toBeGreaterThan(spec.armor);
      });
    }
  });

  test('fractional board gains always increase net power, even at armor and scaling boundaries', () => {
    let last = 0;
    for (let i = 950; i <= 3650; i++) {
      const board = i / 100;
      const net = board / computeAdaptiveScaling(board, 10).hpScale;
      expect(net).toBeGreaterThan(last);
      last = net;
    }
  });

  test('computeAdaptiveScaling matches sublinear curve & cap, and merging/enhancing strictly improves net kill efficiency', () => {
    expect(computeAdaptiveScaling(2.0, 2.0)).toEqual({ hpScale: 1, armorBonus: 0 });
    expect(computeAdaptiveScaling(1.0, 2.0)).toEqual({ hpScale: 1, armorBonus: 0 });
    expect(computeAdaptiveScaling(15.0, 10.0)).toEqual({ hpScale: 1.275, armorBonus: 1 });
    expect(computeAdaptiveScaling(20.0, 10.0)).toEqual({ hpScale: 1.55, armorBonus: 2 });
    expect(computeAdaptiveScaling(40.0, 10.0)).toEqual({ hpScale: 2.4, armorBonus: 7 });

    const s1 = computeAdaptiveScaling(10, 10).hpScale;
    const s2 = computeAdaptiveScaling(20, 10).hpScale;
    const s3 = computeAdaptiveScaling(35, 10).hpScale;
    expect(20 / s2).toBeGreaterThan(10 / s1);
    expect(35 / s3).toBeGreaterThan(20 / s2);

    const sim = new GameSimulation(1, 1);
    expect(computePetPower(sim.state.pets[0])).toBe(1.0);
    expect(computeBoardPower(sim.state.pets)).toBe(2.0);
    expect(sim.state.boardPower).toBe(2.0);
    expect(sim.state.waveThreatScale).toBe(1);
  });

  test('all levels enforce 20 waves, hand-painted maps, geometry clearances, eggIntervalTicks >= 300, steepened egg HP, and >= 1200 ticks for 4 eggs in W20', () => {
    expect(getEggHpForWave(1)).toBe(42);
    expect(getEggHpForWave(4)).toBe(127);
    expect(getEggHpForWave(8)).toBe(387);
    expect(getEggHpForWave(12)).toBe(855);
    expect(getEggHpForWave(16)).toBe(1659);
    expect(getEggHpForWave(20)).toBe(2927);

    for (const lvl of LEVEL_LIST) {
      expect(lvl.waves.length).toBe(20);
      expect(lvl.eggIntervalTicksByWave.length).toBe(20);
      expect(lvl.hasHandPaintedMap).toBe(true);
      for (const interval of lvl.eggIntervalTicksByWave) {
        expect(interval).toBeGreaterThanOrEqual(MIN_EGG_INTERVAL_TICKS);
      }

      let minSlotRoad = Infinity;
      for (const route of [lvl.routes.upper, lvl.routes.lower]) {
        for (let i = 0; i < route.length - 1; i += 1) {
          const a = route[i];
          const b = route[i + 1];
          for (const s of lvl.slots) {
            minSlotRoad = Math.min(minSlotRoad, pointToSegmentDist(s.x, s.y, a.x, a.y, b.x, b.y));
          }
        }
      }
      expect(minSlotRoad).toBeGreaterThanOrEqual(52);

      let minSlotSlot = Infinity;
      for (let i = 0; i < lvl.slots.length; i += 1) {
        for (let j = i + 1; j < lvl.slots.length; j += 1) {
          const d = Math.hypot(lvl.slots[i].x - lvl.slots[j].x, lvl.slots[i].y - lvl.slots[j].y);
          minSlotSlot = Math.min(minSlotSlot, d);
        }
      }
      expect(minSlotSlot).toBeGreaterThanOrEqual(100);
    }

    const run = runPlaythrough(1, 202601, {
      stopAtWave: 20,
      evolutionStrategy: 'safe',
      useEnhance: true,
      useSkills: true,
    });
    const sim = run.sim;
    expect(sim.state.wave).toBe(20);

    // Start timing from a fresh W20 egg spawn (0 progress toward the next 4 eggs needed for a new T3)
    const seenEggIds = new Set(sim.state.eggs.map((g) => g.id));
    let anchorEggId: number | null = null;
    let measureStartTick: number | null = null;
    let hatchedSinceStart = 0;
    let elapsedTicksForFourEggs = 0;
    for (let t = 0; t < 4000 && sim.state.phase === 'running'; t += 1) {
      sim.step(SIM_DT);
      const evs = sim.drainEvents();
      if (anchorEggId === null) {
        const freshEgg = sim.state.eggs.find((g) => !seenEggIds.has(g.id));
        if (freshEgg) {
          anchorEggId = freshEgg.id;
          measureStartTick = sim.state.tick;
        }
      } else if (measureStartTick !== null) {
        for (const ev of evs) {
          if (ev.type === 'eggHatched' && ev.eggId > anchorEggId) {
            hatchedSinceStart += 1;
            if (hatchedSinceStart === 4) {
              elapsedTicksForFourEggs = sim.state.tick - measureStartTick;
              break;
            }
          }
        }
        if (hatchedSinceStart >= 4) break;
      }
    }
    expect(hatchedSinceStart).toBe(4);
    expect(elapsedTicksForFourEggs).toBeGreaterThanOrEqual(1200);
  });

  test('L1 economy ledger: normal kills=0, elite=2, boss=10, 20 exact waveCleared bounties (W1-10=14, W11-20=18), full clear totalCrystalsEarned in [400,450]', () => {
    const { sim, events } = runPlaythrough(1, 202601, { evolutionStrategy: 'safe' });
    expect(sim.state.phase).toBe('won');
    expect(sim.state.baseHp).toBe(sim.state.maxBaseHp);

    const clearedWaves: Array<{ wave: number; reward: number }> = [];
    let normalKills = 0;
    let eliteKills = 0;
    let bossKills = 0;
    let critHits = 0;
    let nonCritHits = 0;

    for (const ev of events) {
      if (ev.type === 'enemyKilled') {
        if (ev.kind === 'boss') {
          bossKills += 1;
          expect(ev.reward).toBe(10);
        } else if (ev.kind === 'elite') {
          eliteKills += 1;
          expect(ev.reward).toBe(2);
        } else {
          normalKills += 1;
          expect(ev.reward).toBe(0);
        }
      } else if (ev.type === 'waveCleared') {
        clearedWaves.push({ wave: ev.wave, reward: ev.reward });
      } else if (ev.type === 'bladeHit') {
        if (ev.isCrit) critHits += 1;
        else nonCritHits += 1;
      }
    }

    expect(clearedWaves).toHaveLength(20);
    expect(new Set(clearedWaves.map((w) => w.wave)).size).toBe(20);
    for (const cw of clearedWaves) {
      expect(cw.reward).toBe(cw.wave <= 10 ? 14 : 18);
    }

    expect(eliteKills).toBe(46);
    expect(bossKills).toBe(1);
    expect(normalKills).toBe(416);
    expect(sim.state.totalCrystalsEarned).toBe(422);
    expect(sim.state.totalCrystalsEarned).toBe(320 + eliteKills * 2 + 10);
    expect(sim.state.totalCrystalsEarned).toBeGreaterThanOrEqual(400);
    expect(sim.state.totalCrystalsEarned).toBeLessThanOrEqual(450);
    expect(sim.state.crystals).toBeLessThanOrEqual(100);
    expect(critHits).toBeGreaterThan(0);
    expect(nonCritHits).toBeGreaterThan(0);
  });
});

describe('6. Dual-Route Pet Eggs, Same-Frame Precedence, and Anti-Exploit Swept Blade Collision', () => {
  test('eggs split deterministically lower/upper, hatch directly to bench, and miss harmlessly with 0 base HP loss', () => {
    const simMiss = new GameSimulation(1, 2222);
    const level = getLevelConfig(1);
    expect(simMiss.state.pets.map((p) => p.slotId)).toEqual(level.initialSlots);

    const [p0] = simMiss.state.pets;
    expect(simMiss.dispatch({ type: 'drop', petId: p0.id, slotId: 6 })).toBe(true);

    let firstEggId: number | null = null;
    let secondEggRoute: string | null = null;
    let observedMiss = false;

    for (let t = 0; t < 3600; t += 1) {
      if (firstEggId === null && simMiss.state.eggs.length > 0) {
        const egg = simMiss.state.eggs[0];
        firstEggId = egg.id;
        expect(egg.routeId).toBe('lower');
        expect(egg.x).toBeCloseTo(level.routes.lower[0].x + level.eggSpeed * SIM_DT, 6);
        expect(egg.y).toBe(level.routes.lower[0].y);
      }
      if (secondEggRoute === null && simMiss.state.eggs.length >= 2) {
        secondEggRoute = simMiss.state.eggs[1].routeId;
      }

      const hpBefore = simMiss.state.baseHp;
      simMiss.step(SIM_DT);
      const evs = simMiss.drainEvents();
      const baseHitsThisTick = evs.filter((e) => e.type === 'baseHit');
      const missedThisTick = evs.filter((e) => e.type === 'eggMissed' && e.eggId === firstEggId);
      if (missedThisTick.length > 0) {
        expect(missedThisTick.length).toBe(1);
        expect(simMiss.state.eggsMissed).toBeGreaterThanOrEqual(1);
        const expectedDamage = baseHitsThisTick.reduce(
          (sum, e) => sum + (e.type === 'baseHit' ? e.damage : 0),
          0,
        );
        expect(simMiss.state.baseHp).toBe(hpBefore - expectedDamage);
        observedMiss = true;
        break;
      }
    }
    expect(observedMiss).toBe(true);
    expect(secondEggRoute).toBe('upper');

    // Even with empty slots, new pets must wait for deployment.
    const simBench = new GameSimulation(1, 3333);
    let benchEggPetId: number | null = null;
    for (let t = 0; t < 12000 && simBench.state.phase === 'running'; t += 1) {
      simBench.step(SIM_DT);
      for (const ev of simBench.drainEvents()) {
        if (ev.type === 'eggHatched') {
          expect(ev.slotId).toBeNull();
          benchEggPetId = ev.petId;
          break;
        }
      }
      if (benchEggPetId !== null) break;
    }
    expect(benchEggPetId).not.toBeNull();
    const benchPet = simBench.state.pets.find((p) => p.id === benchEggPetId)!;
    expect(benchPet.slotId).toBeNull();
    expect(simBench.state.pets.filter((p) => p.slotId !== null).length).toBe(level.initialSlots.length);
  });

  test('same-frame egg break vs castle arrival settles ONLY eggHatched and never eggMissed', () => {
    const level = getLevelConfig(1);
    const pathLen = polylineLength(level.routes.lower);
    let criticalVerified = false;

    for (let waitTicks = 0; waitTicks < 700 && !criticalVerified; waitTicks += 20) {
      const s2 = new GameSimulation(1, 5150);
      const [a, b] = s2.state.pets;
      // Keep T1 pet `a` at S0 (18 dmg, 1 blade) to chip lower egg #1 (42 -> 24 HP),
      // while T1 pet `b` stays on plateau S6. Once chipped, move `a` onto `b` to merge T2 (27 dmg >= 24 HP)!
      s2.dispatch({ type: 'drop', petId: b.id, slotId: 6 });
      let eId: number | null = null;
      let mergedT2Id: number | null = null;
      let mergeAtTick = -1;

      for (let t = 0; t < 3500; t += 1) {
        if (eId === null && s2.state.eggs.length > 0) eId = s2.state.eggs[0].id;
        const eg = s2.state.eggs.find((g) => g.id === eId);
        if (!eg && eId !== null) break;
        if (eg && mergedT2Id === null && eg.hp < eg.maxHp && eg.hp <= 24) {
          // Retreat `a` to plateau S7 first so egg #1 walks unharmed to castle gate, then merge after waitTicks to vary phase!
          s2.dispatch({ type: 'drop', petId: a.id, slotId: 7 });
          mergeAtTick = t + waitTicks;
          mergedT2Id = -1;
        }
        if (mergedT2Id === -1 && t === mergeAtTick) {
          s2.dispatch({ type: 'drop', petId: a.id, slotId: 6 });
          mergedT2Id = b.id;
        }
        if (
          eg &&
          mergedT2Id !== null &&
          mergedT2Id > 0 &&
          eg.distance < pathLen &&
          eg.distance + eg.speed * SIM_DT >= pathLen
        ) {
          // Drop T2 onto S4 (408, 622, e=0) right beside castle gate (472, 668, dist=78.8 < 84 + 17 + 5 = 106)
          s2.dispatch({ type: 'drop', petId: mergedT2Id, slotId: 4 });
          const petsBefore = s2.state.pets.length;
          s2.drainEvents();
          s2.step(SIM_DT);
          const evs = s2.drainEvents();
          const hatched = evs.filter((e) => e.type === 'eggHatched' && e.eggId === eId);
          if (hatched.length === 1) {
            expect(evs.filter((e) => e.type === 'eggMissed' && e.eggId === eId).length).toBe(0);
            expect(s2.state.pets.length).toBe(petsBefore + 1);
            criticalVerified = true;
          }
          break;
        }
        s2.step(SIM_DT);
        s2.drainEvents();
      }
    }

    expect(criticalVerified).toBe(true);
  });

  test('blade hits at most once per full 360° rev across round-trip move & low-tier merge, and closed-form half-angle prevents tunneling', () => {
    expect(computeBladeHitHalfAngle(100, 10, 76, 23)).toBeNull();
    expect(computeBladeHitHalfAngle(2, 30, 76, 23)).toBeNull();
    const tipClamped = computeBladeHitHalfAngle(88, 10, 76, 23)!;
    const expectedCos = (88 * 88 + 76 * 76 - 23 * 23) / (2 * 88 * 76);
    expect(tipClamped).toBeCloseTo(Math.acos(expectedCos), 10);

    const sim = new GameSimulation(1, 2026);
    const [p0, p1] = sim.state.pets;
    let targetId: number | null = null;
    for (let t = 0; t < 400; t += 1) {
      sim.step(SIM_DT);
      const hit = sim.drainEvents().find((e) => e.type === 'bladeHit' && e.targetKind === 'enemy');
      if (hit && hit.type === 'bladeHit') {
        targetId = hit.targetId;
        break;
      }
    }
    expect(targetId).not.toBeNull();
    const hpAfterFirstHit = sim.state.enemies.find((e) => e.id === targetId)!.hp;

    expect(sim.dispatch({ type: 'drop', petId: p0.id, slotId: 1 })).toBe(true);
    expect(sim.dispatch({ type: 'drop', petId: p0.id, slotId: 0 })).toBe(true);
    for (let t = 0; t < 15; t += 1) {
      sim.step(SIM_DT);
      expect(
        sim.drainEvents().filter((e) => e.type === 'bladeHit' && e.targetKind === 'enemy' && e.targetId === targetId),
      ).toHaveLength(0);
    }
    expect(sim.state.enemies.find((e) => e.id === targetId)!.hp).toBe(hpAfterFirstHit);

    expect(sim.dispatch({ type: 'drop', petId: p1.id, slotId: 0 })).toBe(true);
    sim.drainEvents();
    sim.step(SIM_DT);
    expect(
      sim.drainEvents().filter((e) => e.type === 'bladeHit' && e.targetKind === 'enemy' && e.targetId === targetId),
    ).toHaveLength(0);

    const simLeap = new GameSimulation(1, 2026);
    const slot0 = getLevelConfig(1).slots[0];
    const spec = getPetTierSpec(1);
    const TWO_PI = Math.PI * 2;
    let pinnedId: number | null = null;
    let sectorEnd = 0;
    let hpBefore = 0;

    for (let t = 0; t < 400; t += 1) {
      simLeap.step(SIM_DT);
      simLeap.drainEvents();
      const enemy = simLeap.state.enemies[0];
      const pet = simLeap.state.pets[0];
      if (!enemy || enemy.hp !== enemy.maxHp) continue;
      const dx = enemy.x - slot0.x;
      const dy = enemy.y - slot0.y;
      const dist = Math.hypot(dx, dy);
      if (dist > spec.orbitRadius + enemy.radius - 6) continue;
      const targetAngle = Math.atan2(dy, dx);
      const halfAngle = computeBladeHitHalfAngle(dist, BLADE_INNER_RADIUS, spec.orbitRadius, enemy.radius + BLADE_HALF_WIDTH);
      if (halfAngle === null) continue;
      const kNext = Math.ceil((pet.angle - (targetAngle - halfAngle)) / TWO_PI);
      const nextStart = targetAngle - halfAngle + kNext * TWO_PI;
      const nextEnd = targetAngle + halfAngle + kNext * TWO_PI;
      const gap = nextStart - pet.angle;
      if (gap > 0.12 && gap < 0.6) {
        pinnedId = enemy.id;
        sectorEnd = nextEnd;
        hpBefore = enemy.hp;
        break;
      }
    }
    expect(pinnedId).not.toBeNull();
    simLeap.step(0.45);
    const events = simLeap.drainEvents();
    expect(simLeap.state.pets[0].angle).toBeGreaterThan(sectorEnd);
    const hit = events.find((e) => e.type === 'bladeHit' && e.targetKind === 'enemy' && e.targetId === pinnedId);
    expect(hit).toBeDefined();
    if (hit && hit.type === 'bladeHit') {
      const damage = spec.baseDamage - 2; // W1 shield armor
      const expected = hit.isCrit ? Math.round(damage * BASE_CRIT_MULTIPLIER) : damage;
      expect(hit.damage).toBe(expected);
      expect(simLeap.state.enemies.find((e) => e.id === pinnedId)!.hp).toBe(hpBefore - expected);
    }
  });
});

describe('7. Tier 4+ Enhancement, 4+4 Evolution Inheritance, and Species Naming', () => {
  // Isolated unit fixtures only. Campaign runs above never seed pets or edit simulation state.
  test('T6 pairs swap instead of evolving, even with capped affixes', () => {
    const sim = new GameSimulation(1, 1);
    const maxed = { attackBonus: 0.9, speedBonus: 0.6, critChanceBonus: 0.5, critMultiplierBonus: 1.2, totalSuccesses: 8 };
    const a = sim['createPet'](6, 1, 1.5, 'mutation', { ...maxed });
    const b = sim['createPet'](6, 2, 1, 'safe', createEmptyEnhancements());
    expect(sim.dispatch({ type: 'drop', petId: a.id, slotId: 2 })).toBe(true);
    expect(sim.drainEvents()).toContainEqual({ type: 'petSwapped', petIdA: a.id, petIdB: b.id });
    expect([a.slotId, b.slotId]).toEqual([2, 1]);
    expect(sim.state.pendingEvolution).toBeNull();
    expect(getPetTierSpec(7)).toEqual(getPetTierSpec(6));
    const stats = getPetEffectiveStats(a, false);
    expect(stats).toMatchObject({ damage: 399, critChance: 0.55, critMultiplier: 2.7, bladeCount: 6 });
    const dps = stats.damage * stats.angularSpeed * stats.bladeCount *
      (1 + stats.critChance * (stats.critMultiplier - 1)) / (2 * Math.PI);
    expect(dps).toBeLessThan(6100);
    expect(computePetPower(a)).toBeCloseTo(62 * 1.15 * 1.5 * 1.9 * 1.6 * 1.935 / 1.025, 8);
  });

  test('affix rolls and evolution cap each stat, preserve a sole parent and halve the smaller bonus', () => {
    const sim = new GameSimulation(1, 1);
    const full = { attackBonus: 0.9, speedBonus: 0.6, critChanceBonus: 0.5, critMultiplierBonus: 1.2, totalSuccesses: 8 };
    const near = { attackBonus: 0.8, speedBonus: 0.55, critChanceBonus: 0.46, critMultiplierBonus: 1.1, totalSuccesses: 7 };
    const rolled = { ...near };
    for (const stat of ['attack', 'speed', 'critChance', 'critMultiplier'] as const) {
      sim['applyEnhanceAffix'](rolled, stat, 0.12);
    }
    expect(rolled).toEqual({ ...full, totalSuccesses: 7 });
    const minor = { attackBonus: 0.1, speedBonus: 0.2, critChanceBonus: 0.05, critMultiplierBonus: 0, totalSuccesses: 3 };
    const major = { attackBonus: 0.2, speedBonus: 0.1, critChanceBonus: 0, critMultiplierBonus: 0.3, totalSuccesses: 4 };
    for (const [left, right, expected] of [
      [near, near, full],
      [major, createEmptyEnhancements(), major],
      [minor, major, { ...major, attackBonus: 0.25, speedBonus: 0.25, critChanceBonus: 0.05, totalSuccesses: 6 }],
    ]) {
      const pair = new GameSimulation(1, 1);
      const a = pair['createPet'](5, 1, 1, 'safe', left);
      pair['createPet'](5, 2, 1, 'safe', right);
      expect(pair.dispatch({ type: 'drop', petId: a.id, slotId: 2 })).toBe(true);
      expect(pair.dispatch({ type: 'evolve', choice: 'safe' })).toBe(true);
      expect(pair.state.pets.find(p => p.slotId === 2)!.enhancements).toEqual(expected);
    }
  });

  test('failed T5 mutation drops two tiers, halves each stronger affix and refunds eight', () => {
    const sim = new GameSimulation(1, 1);
    const a = sim['createPet'](5, 1, 1, 'safe', {
      attackBonus: 0.31, speedBonus: 0.08, critChanceBonus: 0.11, critMultiplierBonus: 0, totalSuccesses: 5,
    });
    sim['createPet'](5, 2, 1, 'safe', {
      attackBonus: 0.15, speedBonus: 0.2, critChanceBonus: 0, critMultiplierBonus: 0.3, totalSuccesses: 3,
    });
    expect(sim.dispatch({ type: 'drop', petId: a.id, slotId: 2 })).toBe(true);
    expect(sim.dispatch({ type: 'evolve', choice: 'mutation' })).toBe(true);
    expect(sim.state.crystals).toBe(18);
    expect(sim.state.pets.find(p => p.slotId === 2)).toMatchObject({
      tier: 3, enhancements: {
        attackBonus: 0.155, speedBonus: 0.1, critChanceBonus: 0.055, critMultiplierBonus: 0.15, totalSuccesses: 2,
      },
    });
  });

  test('pure enhancement formulas and v3 species names match contract', () => {
    expect(getEnhanceSuccessRate(3)).toBe(0);
    expect(getEnhanceSuccessRate(4)).toBe(0.85);
    expect(getEnhanceSuccessRate(5)).toBe(0.7);
    expect(getEnhanceSuccessRate(6)).toBe(0.55);
    expect(getEnhanceSuccessRate(10)).toBe(0.35);
    expect(getEnhanceCost(4)).toBe(16);
    expect(getEnhanceCost(5)).toBe(22);
    expect(getEnhanceCost(6)).toBe(28);

    expect(getPetTierSpec(1).name).toBe('橡果剑鼠');
    expect(getPetTierSpec(2).name).toBe('翠羽游狐');
    expect(getPetTierSpec(3).name).toBe('斗笠浣熊');
    expect(getPetTierSpec(4).name).toBe('金狮圣骑');
    expect(getPetTierSpec(5, 'safe').name).toBe('翡翠森卫');
    expect(getPetTierSpec(5, 'mutation').name).toBe('炎翼魔龙');
    expect(getPetTierSpec(6, 'safe').name).toBe('圣翼龙王');
    expect(canPetCrossElevation(4, 'normal')).toBe(false);
    expect(canPetCrossElevation(5, 'safe')).toBe(false);
    expect(canPetCrossElevation(5, 'mutation')).toBe(true);
    expect(canPetCrossElevation(6, 'safe')).toBe(true);
  });

  test('enhancement covers normal, mutated double affixes, failure without penalty, per-tower independence, cap=2, and PRNG purity', () => {
    const a = new GameSimulation(1, 9090);
    const b = new GameSimulation(1, 9090);
    for (let t = 0; t < 600; t += 1) {
      a.step(SIM_DT);
      b.step(SIM_DT);
    }
    const before = snapshot(a);
    expect(a.dispatch({ type: 'enhance', petId: a.state.pets[0].id })).toBe(false);
    expect(a.dispatch({ type: 'enhance', petId: 99999 })).toBe(false);
    expect(snapshot(a)).toBe(before);
    for (let t = 0; t < 300; t += 1) {
      a.step(SIM_DT);
      b.step(SIM_DT);
    }
    expect(snapshot(a)).toBe(snapshot(b));

    let observedNormal = false;
    let observedMutated = false;
    let observedFailure = false;
    let observedCapAndIndependence = false;

    for (
      let seed = 300;
      seed < 390 && (!observedNormal || !observedMutated || !observedFailure || !observedCapAndIndependence);
      seed += 1
    ) {
      const run = runPlaythrough(1, seed, {
        stopAtTier4: true,
        useEnhance: false,
        useSkills: false,
      });
      const sim = run.sim;
      const t4 = sim.state.pets.find((p) => p.tier === 4);
      if (!t4) continue;

      const otherPet = sim.state.pets.find((p) => p.id !== t4.id);
      const otherStatsBefore = otherPet ? getPetEffectiveStats(otherPet, false) : null;
      const cost = getEnhanceCost(t4.tier);

      while (sim.state.crystals >= cost && t4.enhanceCountAtTier < MAX_ENHANCE_PER_TIER) {
        const countBefore = t4.enhanceCountAtTier;
        const crystalsBefore = sim.state.crystals;
        const enhBefore = { ...t4.enhancements };
        sim.drainEvents();
        expect(sim.dispatch({ type: 'enhance', petId: t4.id })).toBe(true);
        expect(sim.state.crystals).toBe(crystalsBefore - cost);

        const ev = sim.drainEvents().find((e) => e.type === 'petEnhanced');
        expect(ev).toBeDefined();
        if (!ev || ev.type !== 'petEnhanced') continue;
        if (ev.success) {
          expect(t4.enhanceCountAtTier).toBe(countBefore + 1);
          if (ev.mutated) {
            expect(ev.affixes).toHaveLength(2);
            expect(ev.affixes[0].stat).not.toBe(ev.affixes[1].stat);
            for (const affix of ev.affixes) {
              const [lo, hi] = ENHANCE_MUTATION_RANGES[affix.stat];
              expect(Math.round(affix.delta * 100)).toBeGreaterThanOrEqual(lo);
              expect(Math.round(affix.delta * 100)).toBeLessThanOrEqual(hi);
            }
            observedMutated = true;
          } else {
            expect(ev.affixes).toHaveLength(1);
            const [lo, hi] = ENHANCE_NORMAL_RANGES[ev.affixes[0].stat];
            expect(Math.round(ev.affixes[0].delta * 100)).toBeGreaterThanOrEqual(lo);
            expect(Math.round(ev.affixes[0].delta * 100)).toBeLessThanOrEqual(hi);
            observedNormal = true;
          }
        } else {
          expect(t4.tier).toBe(4);
          expect(t4.enhanceCountAtTier).toBe(countBefore);
          expect(t4.enhancements).toEqual(enhBefore);
          observedFailure = true;
        }
      }

      if (t4.enhanceCountAtTier === MAX_ENHANCE_PER_TIER && sim.state.crystals >= cost) {
        const snapAtCap = snapshot(sim);
        expect(sim.dispatch({ type: 'enhance', petId: t4.id })).toBe(false);
        expect(snapshot(sim)).toBe(snapAtCap);
        if (otherPet && otherStatsBefore) {
          expect(getPetEffectiveStats(otherPet, false)).toEqual(otherStatsBefore);
        }
        expect(getPetEffectiveStats(t4, false).critChance).toBeLessThanOrEqual(MAX_CRIT_CHANCE);
        observedCapAndIndependence = true;
      }
    }

    expect(observedNormal).toBe(true);
    expect(observedMutated).toBe(true);
    expect(observedFailure).toBe(true);
    expect(observedCapAndIndependence).toBe(true);
  });

  test('4+4 evolution freezes during modal, follows 55->45->35->35->35 ladder, and inherits enhancements across safe/mutation_success/mutation_fail', () => {
    const expectedChances = [0.55, 0.45, 0.35, 0.35, 0.35];
    expectedChances.forEach((threshold, n) => {
      expect(getMutationChance(n)).toBe(threshold);
      expect(isMutationSuccess(threshold - 1e-6, n)).toBe(true);
      expect(isMutationSuccess(threshold, n)).toBe(false);
    });

    let verifiedSafe = false;
    let verifiedMutSuccess = false;
    let verifiedMutFail = false;

    for (let seed = 100; seed < 170 && (!verifiedSafe || !verifiedMutSuccess || !verifiedMutFail); seed += 1) {
      const run = runPlaythrough(1, seed, {
        stopAtEvolution: true,
        useEnhance: true,
        useSkills: true,
      });
      const sim = run.sim;
      if (!run.evolutionTriggered || !sim.state.pendingEvolution) continue;

      const pending = sim.state.pendingEvolution;
      const src = sim.state.pets.find((p) => p.id === pending.sourcePetId)!;
      const dst = sim.state.pets.find((p) => p.id === pending.targetPetId)!;
      const [weak, strong] = [src.enhancements.totalSuccesses, dst.enhancements.totalSuccesses].sort((a, b) => a - b);
      const expectedTotalSuccesses = strong + Math.ceil(weak / 2);
      const [minor, major] = [src.enhancements.attackBonus, dst.enhancements.attackBonus].sort((a, b) => a - b);
      const expectedAtkBonus = Number((major + minor / 2).toFixed(4));
      if (expectedTotalSuccesses === 0) continue;

      if (!verifiedSafe) {
        const frozen = snapshot(sim);
        for (let k = 0; k < 600; k += 1) sim.step(SIM_DT);
        expect(snapshot(sim)).toBe(frozen);
        expect(sim.dispatch({ type: 'evolve', choice: 'safe' })).toBe(true);
        const evolved = sim.state.pets.find((p) => p.slotId === pending.slotId)!;
        expect(evolved.tier).toBe(5);
        expect(evolved.variant).toBe('safe');
        expect(evolved.enhanceCountAtTier).toBe(0);
        expect(evolved.enhancements.totalSuccesses).toBe(expectedTotalSuccesses);
        expect(evolved.enhancements.attackBonus).toBe(expectedAtkBonus);
        expect(sim.dispatch({ type: 'evolve', choice: 'safe' })).toBe(false);
        verifiedSafe = true;
        continue;
      }

      const crystalsBefore = sim.state.crystals;
      sim.drainEvents();
      expect(sim.dispatch({ type: 'evolve', choice: 'mutation' })).toBe(true);
      const ev = sim.drainEvents().find((e) => e.type === 'evolutionResolved');
      const resultPet = sim.state.pets.find((p) => p.slotId === pending.slotId)!;
      expect(resultPet.enhanceCountAtTier).toBe(0);


      if (ev && ev.type === 'evolutionResolved' && ev.outcome === 'mutation_success') {
        expect(resultPet.enhancements.totalSuccesses).toBe(expectedTotalSuccesses);
        expect(resultPet.tier).toBe(5);
        expect(resultPet.attackMultiplier).toBe(1.5);
        expect(canPetCrossElevation(resultPet.tier, resultPet.variant)).toBe(true);
        verifiedMutSuccess = true;
      } else if (ev && ev.type === 'evolutionResolved' && ev.outcome === 'mutation_fail') {
        expect(resultPet.enhancements.totalSuccesses).toBe(Math.floor(strong / 2));
        expect(resultPet.enhancements.attackBonus).toBeCloseTo(major / 2, 4);
        expect(resultPet.tier).toBe(2);
        expect(ev.refund).toBe(MUTATION_FAIL_REFUND);
        expect(sim.state.crystals).toBe(crystalsBefore + MUTATION_FAIL_REFUND);
        verifiedMutFail = true;
      }
    }

    expect(verifiedSafe).toBe(true);
    expect(verifiedMutSuccess).toBe(true);
    expect(verifiedMutFail).toBe(true);
  });
});

describe('8. Skills Boundary, Three-Level 20-Wave Playability, Boss Wait, and Star Thresholds', () => {
  test('skills enforce wave-scaled meteor damage, integer tick durations, egg immunity, meteor OOB rejection, and immediate meteor Boss victory', () => {
    expect(getMeteorDamageForWave(1)).toBe(160);
    expect(getMeteorDamageForWave(5)).toBe(300);
    expect(getMeteorDamageForWave(10)).toBe(475);
    expect(getMeteorDamageForWave(15)).toBe(650);
    expect(getMeteorDamageForWave(20)).toBe(825);

    const sim = runPlaythrough(3, 7070, { stopAtWave: 3, useSkills: false }).sim;
    expect(sim.state.crystals).toBeGreaterThanOrEqual(SKILL_SPECS.meteor.cost);
    const beforeInvalid = snapshot(sim);
    for (const bad of [
      { x: 300, y: 800 },
      { x: -1, y: 200 },
      { x: 601, y: 200 },
      { x: 300, y: -5 },
      { x: Number.NaN, y: 100 },
    ]) {
      expect(sim.dispatch({ type: 'cast', skill: 'meteor', target: bad })).toBe(false);
    }
    expect(snapshot(sim)).toBe(beforeInvalid);

    for (let t = 0; t < 650 && !sim.state.eggs.length; t++) sim.step(SIM_DT);
    const egg = sim.state.eggs[0];
    expect(egg).toBeDefined();
    const eggHpBefore = egg.hp;
    expect(sim.dispatch({ type: 'cast', skill: 'meteor', target: { x: egg.x, y: egg.y } })).toBe(true);
    expect(sim.state.eggs.find((g) => g.id === egg.id)!.hp).toBe(eggHpBefore);

    // Wait for earned crystals and simultaneous egg/enemy targets.
    const simTimers = runPlaythrough(3, 7071, { stopAtWave: 3, useSkills: false }).sim;
    for (let t = 0; t < 650 && (!simTimers.state.eggs.length || !simTimers.state.enemies.length); t++) {
      simTimers.step(SIM_DT);
    }
    const e0 = simTimers.state.enemies[0];
    const g0 = simTimers.state.eggs[0];
    expect(simTimers.dispatch({ type: 'cast', skill: 'slow' })).toBe(true);
    const ed0 = e0.distance;
    const gd0 = g0.distance;
    simTimers.step(SIM_DT);
    expect(e0.distance - ed0).toBeCloseTo(e0.speed * SLOW_SPEED_FACTOR * SIM_DT, 6);
    expect(g0.distance - gd0).toBeCloseTo(g0.speed * SIM_DT, 6);
    for (let t = 2; t <= SLOW_DURATION_TICKS; t += 1) simTimers.step(SIM_DT);
    expect(simTimers.state.activeEffects.slowTicks).toBe(0);

    // Frenzy exact 480 ticks
    const simFrenzy = new GameSimulation(1, 7072);
    for (let t = 0; t < 3600 && simFrenzy.state.crystals < 24; t += 1) {
      simFrenzy.step(SIM_DT);
      simFrenzy.drainEvents();
    }
    expect(simFrenzy.dispatch({ type: 'cast', skill: 'frenzy' })).toBe(true);
    expect(simFrenzy.state.activeEffects.frenzyTicks).toBe(FRENZY_DURATION_TICKS);
    for (let t = 1; t <= FRENZY_DURATION_TICKS; t += 1) simFrenzy.step(SIM_DT);
    expect(simFrenzy.state.activeEffects.frenzyTicks).toBe(0);

    // Immediate victory when meteor finishes Boss
    const runPreBoss = runPlaythrough(1, 202601, {
      stopAtWave: 20,
      evolutionStrategy: 'safe',
      useEnhance: true,
      useSkills: true,
      reserveCrystals: 20,
    });
    const simBoss = runPreBoss.sim;
    let finishedWithMeteor = false;
    for (let t = 0; t < 24000 && simBoss.state.phase === 'running'; t += 1) {
      if (simBoss.state.pendingEvolution !== null) {
        simBoss.dispatch({ type: 'evolve', choice: 'safe' });
      }
      const boss = simBoss.state.enemies.find((e) => e.kind === 'boss');
      if (
        boss &&
        simBoss.state.enemies.length === 1 &&
        boss.hp <= getMeteorDamageForWave(simBoss.state.wave) &&
        simBoss.state.cooldownTicks.meteor === 0 &&
        simBoss.state.crystals >= SKILL_SPECS.meteor.cost
      ) {
        simBoss.drainEvents();
        expect(simBoss.dispatch({ type: 'cast', skill: 'meteor', target: { x: boss.x, y: boss.y } })).toBe(true);
        const readPhase = (): Phase => simBoss.state.phase;
        expect(readPhase()).toBe('won');
        expect(simBoss.state.bossDefeated).toBe(true);
        expect(simBoss.drainEvents().filter((e) => e.type === 'gameWon')).toHaveLength(1);
        expect(simBoss.dispatch({ type: 'pause' })).toBe(false);
        finishedWithMeteor = true;
        break;
      }
      if (t % 10 === 0) {
        reposition(simBoss, getLevelConfig(1));
        for (const p of simBoss.state.pets) {
          if (p.slotId === null) {
            for (let s = 0; s < 10; s += 1) {
              if (!simBoss.state.pets.some((q) => q.slotId === s)) {
                simBoss.dispatch({ type: 'drop', petId: p.id, slotId: s });
                break;
              }
            }
          }
        }
        if (boss && simBoss.state.cooldownTicks.frenzy === 0 && simBoss.state.crystals >= 44) {
          simBoss.dispatch({ type: 'cast', skill: 'frenzy' });
        }
      }
      simBoss.step(SIM_DT);
      simBoss.drainEvents();
    }
    expect(finishedWithMeteor).toBe(true);
  });

  test('L1 idle loses by W4 and merging without enhancements or skills cannot win', () => {
    const idleSim = new GameSimulation(1, 202601);
    for (let t = 0; t < 24000; t += 1) {
      if (idleSim.state.phase === 'won' || idleSim.state.phase === 'lost') break;
      idleSim.step(SIM_DT);
      idleSim.drainEvents();
    }
    expect(idleSim.state.phase).toBe('lost');
    expect(idleSim.state.baseHp).toBe(0);
    expect(idleSim.state.stars).toBe(0);
    expect(idleSim.state.wave).toBeLessThanOrEqual(4);
    expect(idleSim.state.tick).toBeLessThanOrEqual(5400);
    const plain = runPlaythrough(1, 202601, { useSkills: false, useEnhance: false });
    expect(plain.sim.state.phase).toBe('lost');

  });

  for (const levelId of [1, 2, 3] as const) {
    test('L' + levelId + ' clears through dispatch with sustained boss combat', () => {
      for (const seed of [202601, 202602, 202603]) {
        const { sim, events, bossSeconds, bossProgress, skillCasts } = runPlaythrough(levelId, seed);
        const s = sim.state;
        expect(s.phase).toBe('won');
        expect(s.wave).toBe(20);
        expect(s.bossSpawned).toBe(true);
        expect(s.bossDefeated).toBe(true);
        expect(events.filter(e => e.type === 'bossSpawned')).toHaveLength(1);
        expect(events.every(e => e.type !== 'eggHatched' || e.slotId === null)).toBe(true);
        expect(skillCasts).toBeGreaterThan(0);
        expect(s.enhanceSuccesses).toBeGreaterThan(0);
        expect(bossSeconds).toBeGreaterThanOrEqual(10);
        expect(bossProgress).toBeGreaterThanOrEqual(0.22);
        expect(s.crystals).toBeLessThanOrEqual(100);
      }
    });
  }

  test('Boss waits until all W20 normal enemies clear, and star thresholds award 3★, 2★, and 1★', () => {
    const run3 = runPlaythrough(1, 202601, { evolutionStrategy: 'safe' });
    expect(run3.sim.state.phase).toBe('won');
    expect(run3.sim.state.baseHp).toBe(run3.sim.state.maxBaseHp);
    expect(run3.sim.state.stars).toBe(3);

    const preW20 = runPlaythrough(1, 202601, {
      stopAtWave: 20,
      evolutionStrategy: 'safe',
      reserveCrystals: 16,
    });
    const simWait = preW20.sim;
    let verifiedBossWait = false;
    for (let t = 0; t < 24000 && simWait.state.phase === 'running'; t += 1) {
      if (
        !simWait.state.bossSpawned &&
        simWait.state.enemies.length >= 3 &&
        simWait.state.cooldownTicks.slow === 0 &&
        simWait.state.crystals >= SKILL_SPECS.slow.cost
      ) {
        simWait.dispatch({ type: 'cast', skill: 'slow' });
      }
      if (t % 10 === 0) reposition(simWait, getLevelConfig(1));
      const normalBefore = simWait.state.enemies.filter((e) => e.kind !== 'boss').length;
      simWait.step(SIM_DT);
      const evs = simWait.drainEvents();
      if (evs.some((e) => e.type === 'bossSpawned')) {
        expect(normalBefore).toBe(0);
        expect(simWait.state.enemies.filter((e) => e.kind !== 'boss')).toHaveLength(0);
        verifiedBossWait = true;
        break;
      }
    }
    expect(verifiedBossWait).toBe(true);

    // Delaying deployment exposes the exact half-HP boundary and one HP below it.
    for (const [delayDefenseTicks, hp, stars] of [[2550, 5, 2], [2850, 4, 1]]) {
      const { sim } = runPlaythrough(1, 202601, { delayDefenseTicks });
      expect(sim.state.phase).toBe('won');
      expect(sim.state.baseHp).toBe(hp);
      expect(sim.state.stars).toBe(stars);
    }
  });
});
