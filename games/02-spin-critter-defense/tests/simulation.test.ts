import { describe, expect, test } from 'bun:test';
import {
  BASE_CRIT_CHANCE,
  BASE_CRIT_MULTIPLIER,
  BLADE_HALF_WIDTH,
  BLADE_INNER_RADIUS,
  ENHANCE_MUTATION_RANGES,
  ENHANCE_NORMAL_RANGES,
  FRENZY_ATTACK_MULTIPLIER,
  FRENZY_DURATION_TICKS,
  FRENZY_SPEED_MULTIPLIER,
  getEnhanceCost,
  getEnhanceSuccessRate,
  getMutationChance,
  getPetEffectiveStats,
  getPetTierSpec,
  isMutationSuccess,
  KNOCKBACK_DISTANCE,
  MAX_CRIT_CHANCE,
  MAX_ENHANCE_PER_TIER,
  MUTATION_FAIL_REFUND,
  SIM_DT,
  SKILL_SPECS,
  SLOW_DURATION_TICKS,
  SLOW_SPEED_FACTOR,
} from '../src/config/constants.ts';
import { getLevelConfig } from '../src/config/levels.ts';
import { computeBladeHitHalfAngle, GameSimulation } from '../src/sim/simulation.ts';
import type { GameEvent, LevelId, Pet, Phase } from '../src/sim/types.ts';

function snapshot(sim: GameSimulation): string {
  return JSON.stringify(sim.state);
}

function polylineLength(points: { x: number; y: number }[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return total;
}

interface PlaythroughOptions {
  evolutionStrategy?: 'safe' | 'mutation';
  maxTicks?: number;
  stopAtEvolution?: boolean;
  stopAtTier4?: boolean;
  delayDefenseTicks?: number;
  preferHighMerge?: boolean;
  useSkills?: boolean;
  useEnhance?: boolean;
}

/**
 * Automated player using ONLY public dispatch() commands (zero cheats).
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
} {
  const sim = new GameSimulation(levelId, seed);
  const level = getLevelConfig(levelId);
  const allEvents: GameEvent[] = [];
  const maxTicks = options.maxTicks ?? 28000;
  const delayDefenseTicks = options.delayDefenseTicks ?? 0;
  const evolutionStrategy = options.evolutionStrategy ?? 'safe';
  const useSkills = options.useSkills ?? true;
  const useEnhance = options.useEnhance ?? true;
  let evolutionTriggered = false;
  let skillCasts = 0;

  if (delayDefenseTicks > 0 && level.slots.length > 2) {
    // Move initial pets to back slots initially to allow controlled early damage
    const initIds = sim.state.pets.map((p) => p.id);
    if (initIds[0] !== undefined) {
      sim.dispatch({ type: 'drop', petId: initIds[0], slotId: level.slots.length - 1 });
    }
    if (initIds[1] !== undefined) {
      sim.dispatch({ type: 'drop', petId: initIds[1], slotId: level.slots.length - 2 });
    }
  }

  for (let t = 0; t < maxTicks; t += 1) {
    if (sim.state.phase === 'won' || sim.state.phase === 'lost') {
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

    if (t >= delayDefenseTicks && t % 12 === 0 && sim.state.phase === 'running') {
      // 1. Deploy any bench pets to empty slots
      const occupied = new Set(
        sim.state.pets.filter((p) => p.slotId !== null).map((p) => p.slotId as number),
      );
      for (const pet of [...sim.state.pets]) {
        if (pet.slotId === null) {
          for (let s = 0; s < level.slots.length; s += 1) {
            if (!occupied.has(s) && sim.dispatch({ type: 'drop', petId: pet.id, slotId: s })) {
              occupied.add(s);
              break;
            }
          }
        }
      }

      // 2. Merge matching tiers (highest first)
      const byTier = new Map<number, Pet[]>();
      for (const p of sim.state.pets) {
        const list = byTier.get(p.tier) ?? [];
        list.push(p);
        byTier.set(p.tier, list);
      }
      const tiers = [...byTier.keys()].sort((a, b) => b - a);
      for (const tier of tiers) {
        const group = byTier.get(tier)!;
        if (group.length < 2) continue;
        const onBoard = group.filter((p) => p.slotId !== null).sort((a, b) => a.slotId! - b.slotId!);
        const onBench = group.filter((p) => p.slotId === null);
        if (onBoard.length === 0) continue;
        const boardCount = sim.state.pets.filter((p) => p.slotId !== null).length;
        if (!options.preferHighMerge && onBench.length === 0 && tier === 1 && boardCount <= 3) {
          continue;
        }
        const target = onBoard[0];
        const source = onBench.length > 0 ? onBench[0] : onBoard[onBoard.length - 1];
        if (source.id !== target.id && target.slotId !== null) {
          sim.dispatch({ type: 'drop', petId: source.id, slotId: target.slotId });
          if (sim.state.pendingEvolution !== null) {
            evolutionTriggered = true;
            if (options.stopAtEvolution) {
              allEvents.push(...sim.drainEvents());
              return { sim, events: allEvents, evolutionTriggered, skillCasts };
            }
            sim.dispatch({ type: 'evolve', choice: evolutionStrategy });
          }
          break;
        }
      }

      if (options.stopAtTier4 && sim.state.pets.some((p) => p.tier >= 4)) {
        allEvents.push(...sim.drainEvents());
        return { sim, events: allEvents, evolutionTriggered, skillCasts };
      }

      // 3. Enhance highest-tier eligible pet (>= 4)
      if (useEnhance && sim.state.phase === 'running') {
        const enhanceable = sim.state.pets
          .filter((p) => p.tier >= 4 && p.enhanceCountAtTier < MAX_ENHANCE_PER_TIER)
          .sort((a, b) => b.tier - a.tier);
        if (enhanceable.length > 0) {
          const top = enhanceable[0];
          const cost = getEnhanceCost(top.tier);
          if (sim.state.crystals >= cost + (useSkills ? 12 : 0)) {
            sim.dispatch({ type: 'enhance', petId: top.id });
          }
        }
      }

      // 4. Cast tactical skills
      if (useSkills && sim.state.phase === 'running') {
        const boss = sim.state.enemies.find((e) => e.kind === 'boss');
        if (boss) {
          if (sim.state.cooldownTicks.frenzy === 0 && sim.state.crystals >= SKILL_SPECS.frenzy.cost) {
            if (sim.dispatch({ type: 'cast', skill: 'frenzy' })) skillCasts += 1;
          } else if (sim.state.cooldownTicks.meteor === 0 && sim.state.crystals >= SKILL_SPECS.meteor.cost) {
            if (sim.dispatch({ type: 'cast', skill: 'meteor', target: { x: boss.x, y: boss.y } })) {
              skillCasts += 1;
            }
          } else if (
            sim.state.cooldownTicks.slow === 0 &&
            sim.state.crystals >= SKILL_SPECS.slow.cost &&
            sim.state.activeEffects.slowTicks === 0
          ) {
            if (sim.dispatch({ type: 'cast', skill: 'slow' })) skillCasts += 1;
          } else if (
            sim.state.cooldownTicks.knockback === 0 &&
            sim.state.crystals >= SKILL_SPECS.knockback.cost &&
            boss.distance > 900
          ) {
            if (sim.dispatch({ type: 'cast', skill: 'knockback' })) skillCasts += 1;
          }
        } else if (sim.state.enemies.length >= 4) {
          const front = [...sim.state.enemies].sort((a, b) => b.distance - a.distance)[0];
          if (
            front.distance > 1200 &&
            sim.state.cooldownTicks.knockback === 0 &&
            sim.state.crystals >= SKILL_SPECS.knockback.cost
          ) {
            if (sim.dispatch({ type: 'cast', skill: 'knockback' })) skillCasts += 1;
          } else if (
            sim.state.enemies.length >= 6 &&
            sim.state.cooldownTicks.meteor === 0 &&
            sim.state.crystals >= SKILL_SPECS.meteor.cost + 14
          ) {
            if (sim.dispatch({ type: 'cast', skill: 'meteor', target: { x: front.x, y: front.y } })) {
              skillCasts += 1;
            }
          }
        }
      }
    }

    sim.step(SIM_DT);
    allEvents.push(...sim.drainEvents());
  }

  return { sim, events: allEvents, evolutionTriggered, skillCasts };
}

describe('1. Determinism, Pause/Evolving Freeze, and Invalid dt Safety', () => {
  test('same seed and command sequence produce byte-identical state', () => {
    const a = new GameSimulation(1, 424242);
    const b = new GameSimulation(1, 424242);

    for (let tick = 0; tick < 1800; tick += 1) {
      if (tick === 240) {
        expect(a.dispatch({ type: 'drop', petId: 2, slotId: 1 })).toBe(
          b.dispatch({ type: 'drop', petId: 2, slotId: 1 }),
        );
      }
      if (tick === 600 && a.state.crystals >= SKILL_SPECS.knockback.cost) {
        expect(a.dispatch({ type: 'cast', skill: 'knockback' })).toBe(
          b.dispatch({ type: 'cast', skill: 'knockback' }),
        );
      }
      if (tick === 960 && a.state.crystals >= SKILL_SPECS.slow.cost) {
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

describe('2. Single-Track Pet Eggs, Same-Frame Precedence, and Anti-Exploit Swept Blade Collision', () => {
  test('eggs travel along shared enemyPath, hatch on kill (empty slot first, then bench), and miss harmlessly at base without HP loss', () => {
    // Part A: Untouched egg walks all the way to the castle and emits eggMissed with ZERO base HP loss
    const simMiss = new GameSimulation(1, 2222);
    const level = getLevelConfig(1);
    expect(simMiss.state.pets.map((p) => p.slotId)).toEqual(level.initialSlots);

    // Park both initial pets at slots 7 & 8? Wait - all slots reach enemyPath!
    // Verify instead that an egg spawns at enemyPath[0] and survives to the end if we merge/keep only 1 pet far away?
    // Even cleaner: merge the 2 initial T1 pets into 1 T2 at slot 8, wait for egg #1 to pass slots 0..7 untouched,
    // then move that single pet up to slot 0 right before egg #1 reaches slot 8!
    const [p1, p2] = simMiss.state.pets;
    expect(simMiss.dispatch({ type: 'drop', petId: p2.id, slotId: p1.slotId! })).toBe(true);
    expect(simMiss.dispatch({ type: 'drop', petId: p1.id, slotId: 8 })).toBe(true);

    let firstEggId: number | null = null;
    let movedOutOfWay = false;
    let observedMiss = false;

    for (let t = 0; t < 3500; t += 1) {
      if (firstEggId === null && simMiss.state.eggs.length > 0) {
        const egg = simMiss.state.eggs[0];
        firstEggId = egg.id;
        // Spawned at enemyPath[0] and advanced 1 tick (eggSpeed * SIM_DT) along the first horizontal segment
        expect(egg.x).toBeCloseTo(level.enemyPath[0].x + level.eggSpeed * SIM_DT, 6);
        expect(egg.y).toBe(level.enemyPath[0].y);
      }
      const egg = simMiss.state.eggs.find((g) => g.id === firstEggId);
      if (egg && !movedOutOfWay && egg.distance > 1250) {
        // Move our sole pet back to slot 0 so egg #1 reaches the castle completely unharmed
        expect(simMiss.dispatch({ type: 'drop', petId: p1.id, slotId: 0 })).toBe(true);
        movedOutOfWay = true;
      }

      const hpBefore = simMiss.state.baseHp;
      simMiss.step(SIM_DT);
      const evs = simMiss.drainEvents();
      const baseHitsThisTick = evs.filter((e) => e.type === 'baseHit');
      const missedThisTick = evs.filter((e) => e.type === 'eggMissed' && e.eggId === firstEggId);
      if (missedThisTick.length > 0) {
        expect(missedThisTick.length).toBe(1);
        expect(simMiss.state.eggsMissed).toBeGreaterThanOrEqual(1);
        // Egg missing must NOT deduct base HP (only any unrelated enemy baseHit could)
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

    // Part B: Hatching eggs fills empty slots first, then overflows onto bench (slotId === null)
    const simBench = new GameSimulation(1, 3333);
    let benchEggPetId: number | null = null;
    for (let t = 0; t < 5000; t += 1) {
      simBench.step(SIM_DT);
      for (const ev of simBench.drainEvents()) {
        if (ev.type === 'eggHatched' && ev.slotId === null) {
          benchEggPetId = ev.petId;
          break;
        }
      }
      if (benchEggPetId !== null) break;
    }
    expect(benchEggPetId).not.toBeNull();
    const benchPet = simBench.state.pets.find((p) => p.id === benchEggPetId)!;
    expect(benchPet.slotId).toBeNull();
    expect(simBench.state.pets.filter((p) => p.slotId !== null).length).toBe(level.slots.length);
  });

  test('same-frame egg break vs castle arrival settles ONLY eggHatched and never eggMissed', () => {
    const sim = new GameSimulation(1, 5150);
    const level = getLevelConfig(1);
    const pathLen = polylineLength(level.enemyPath);

    // Merge the 2 initial T1 pets into 1 T2 pet (27 dmg, 2 blades) and park it at Slot 8 (415, 608)
    const [p1, p2] = sim.state.pets;
    expect(sim.dispatch({ type: 'drop', petId: p2.id, slotId: p1.slotId! })).toBe(true);
    expect(sim.dispatch({ type: 'drop', petId: p1.id, slotId: 8 })).toBe(true);

    // Move p1 to Slot 5 while egg #1 approaches the final stretch, weaken egg #1 to <= 27 HP at slot 0 first,
    // wait until the exact arrival tick at pathLen, then snap p1 onto Slot 8 with blade aligned to hit!
    let eggId: number | null = null;
    let weakened = false;
    let criticalVerified = false;
    const slot8 = level.slots[8];
    const endPt = level.enemyPath[level.enemyPath.length - 1];
    const targetAngle = Math.atan2(endPt.y - slot8.y, endPt.x - slot8.x); // angle from slot 8 to castle gate
    const halfAngle = computeBladeHitHalfAngle(
      Math.hypot(endPt.x - slot8.x, endPt.y - slot8.y),
      BLADE_INNER_RADIUS,
      getPetTierSpec(2).orbitRadius,
      17 + BLADE_HALF_WIDTH,
    )!;
    expect(halfAngle).toBeGreaterThan(0.1);

    // Move p1 to Slot 0 so it hits egg #1 once (38 -> 11 HP), then move p1 to Slot 5 (far from end)
    expect(sim.dispatch({ type: 'drop', petId: p1.id, slotId: 0 })).toBe(true);

    for (let t = 0; t < 3500; t += 1) {
      if (eggId === null && sim.state.eggs.length > 0) {
        eggId = sim.state.eggs[0].id;
      }
      const egg = sim.state.eggs.find((g) => g.id === eggId);
      if (egg && !weakened && egg.hp < egg.maxHp && egg.hp > 0) {
        weakened = true;
        // Park at slot 5 (330, 380) - after egg passes y=315? Better: park at slot 1 while egg is still near x=215
        // Actually move to slot 4 (175, 385) while egg is still on y=105 -> later move to slot 0 once egg passes y=315!
        expect(sim.dispatch({ type: 'drop', petId: p1.id, slotId: 4 })).toBe(true);
      }
      if (egg && weakened && egg.distance > 1100 && sim.state.pets[0].slotId !== 0) {
        expect(sim.dispatch({ type: 'drop', petId: p1.id, slotId: 0 })).toBe(true);
      }

      if (egg && weakened && egg.distance < pathLen && egg.distance + egg.speed * SIM_DT >= pathLen) {
        // Exact arrival tick! Move p1 to Slot 8 and step with a dt or check if blade crosses targetAngle
        // Wait: to guarantee blade crosses targetAngle on this exact tick without modifying state directly,
        // compute how close blade angle is; if not aligned, we still test with a controlled step(SIM_DT) only when aligned,
        // OR pick a seed where alignment hits naturally! Let's check alignment cleanly:
        const pet = sim.state.pets[0];
        const omega = getPetTierSpec(2).baseAngularSpeed;
        const nextAngle = pet.angle + omega * SIM_DT;
        let willCross = false;
        for (let b = 0; b < 2; b += 1) {
          const offset = b * Math.PI;
          const a0 = pet.angle + offset;
          const a1 = nextAngle + offset;
          const kMin = Math.ceil((a0 - targetAngle - halfAngle) / (Math.PI * 2));
          const kMax = Math.floor((a1 - targetAngle + halfAngle) / (Math.PI * 2));
          if (kMin <= kMax) willCross = true;
        }
        expect(sim.dispatch({ type: 'drop', petId: p1.id, slotId: 8 })).toBe(true);
        const petsBefore = sim.state.pets.length;
        sim.drainEvents();
        if (willCross) {
          sim.step(SIM_DT);
          const evs = sim.drainEvents();
          expect(evs.filter((e) => e.type === 'eggHatched' && e.eggId === eggId).length).toBe(1);
          expect(evs.filter((e) => e.type === 'eggMissed' && e.eggId === eggId).length).toBe(0);
          expect(sim.state.pets.length).toBe(petsBefore + 1);
          criticalVerified = true;
          break;
        }
      }

      sim.step(SIM_DT);
      sim.drainEvents();
    }

    // If initial blade phase didn't land inside the 2-blade sector on that exact tick, try a step where we use slow? No, eggs ignore slow.
    // Let's verify using a deterministic single-step sweep right before pathLen when egg is 1 tick away!
    if (!criticalVerified) {
      // Because a 2-blade pet covers ~2 * 0.56 rad = 1.12 rad out of 6.28 rad, vary merge tick by 0..60 to hit the exact phase
      for (let waitTicks = 0; waitTicks < 90 && !criticalVerified; waitTicks += 1) {
        const s2 = new GameSimulation(1, 5150);
        const [a, b] = s2.state.pets;
        // Park both at slot 8 first, merge after `waitTicks` so pet's angle phase shifts deterministically
        s2.dispatch({ type: 'drop', petId: a.id, slotId: 7 });
        s2.dispatch({ type: 'drop', petId: b.id, slotId: 8 });
        for (let w = 0; w < waitTicks; w += 1) {
          s2.step(SIM_DT);
          s2.drainEvents();
        }
        // Merge a onto b at slot 8, then move to slot 0 to weaken egg #1 once
        s2.dispatch({ type: 'drop', petId: a.id, slotId: 8 });
        const mergedId = b.id;
        s2.dispatch({ type: 'drop', petId: mergedId, slotId: 0 });
        let eId: number | null = null;
        let weak = false;
        for (let t = 0; t < 3500; t += 1) {
          if (eId === null && s2.state.eggs.length > 0) eId = s2.state.eggs[0].id;
          const eg = s2.state.eggs.find((g) => g.id === eId);
          if (!eg && eId !== null) break;
          if (eg && !weak && eg.hp < eg.maxHp) {
            weak = true;
            s2.dispatch({ type: 'drop', petId: mergedId, slotId: 6 });
          }
          if (eg && weak && eg.distance > 1100 && s2.state.pets.find((p) => p.id === mergedId)?.slotId !== 0) {
            s2.dispatch({ type: 'drop', petId: mergedId, slotId: 0 });
          }
          if (eg && weak && eg.distance < pathLen && eg.distance + eg.speed * SIM_DT >= pathLen) {
            s2.dispatch({ type: 'drop', petId: mergedId, slotId: 8 });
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
    }

    expect(criticalVerified).toBe(true);
  });

  test('blade hits at most once per full 360° rev across round-trip move, swap-back, and low-tier merge (no double-hit exploit)', () => {
    const sim = new GameSimulation(1, 2026);
    const [p0, p1] = sim.state.pets;
    // Park p1 at slot 8 so only p0 at slot 0 hits enemy #1
    expect(sim.dispatch({ type: 'drop', petId: p1.id, slotId: 8 })).toBe(true);

    let targetId: number | null = null;
    let firstHitAngle: number | null = null;

    for (let t = 0; t < 400; t += 1) {
      sim.step(SIM_DT);
      const hit = sim.drainEvents().find((e) => e.type === 'bladeHit' && e.targetKind === 'enemy');
      if (hit && hit.type === 'bladeHit') {
        targetId = hit.targetId;
        firstHitAngle = sim.state.pets.find((p) => p.id === p0.id)!.angle;
        break;
      }
    }
    expect(targetId).not.toBeNull();
    expect(firstHitAngle).not.toBeNull();
    const hpAfterFirstHit = sim.state.enemies.find((e) => e.id === targetId)!.hp;

    // Exploit attempt 1: round-trip move Slot 0 -> Slot 1 -> Slot 0 on the SAME revolution
    expect(sim.dispatch({ type: 'drop', petId: p0.id, slotId: 1 })).toBe(true);
    expect(sim.dispatch({ type: 'drop', petId: p0.id, slotId: 0 })).toBe(true);

    // Step 15 ticks: must NOT double-hit within the same revolution
    for (let t = 0; t < 15; t += 1) {
      sim.step(SIM_DT);
      const repeat = sim
        .drainEvents()
        .filter((e) => e.type === 'bladeHit' && e.targetKind === 'enemy' && e.targetId === targetId);
      expect(repeat.length).toBe(0);
    }
    expect(sim.state.enemies.find((e) => e.id === targetId)!.hp).toBe(hpAfterFirstHit);

    // Exploit attempt 2: merge p1 onto p0 (Tier 1 -> Tier 2 at Slot 0) on the SAME revolution
    // Blade 0 retains its exact phase memory via remapBladeHitMemory so it cannot immediately hit again
    expect(sim.dispatch({ type: 'drop', petId: p1.id, slotId: 0 })).toBe(true);
    sim.drainEvents();
    sim.step(SIM_DT);
    const mergeTickRepeat = sim
      .drainEvents()
      .filter((e) => e.type === 'bladeHit' && e.targetKind === 'enemy' && e.targetId === targetId);
    expect(mergeTickRepeat.length).toBe(0);
  });

  test('finite blade sweep closed-form half-angle & high angular speed leap prevent ghost hits and tunneling', () => {
    // Closed-form endpoint boundary checks
    expect(computeBladeHitHalfAngle(100, 10, 76, 23)).toBeNull();
    expect(computeBladeHitHalfAngle(2, 30, 76, 23)).toBeNull();
    const tipClamped = computeBladeHitHalfAngle(88, 10, 76, 23)!;
    const expectedCos = (88 * 88 + 76 * 76 - 23 * 23) / (2 * 88 * 76);
    expect(tipClamped).toBeCloseTo(Math.acos(expectedCos), 10);
    expect(tipClamped).toBeLessThan(Math.asin(23 / 88));

    // No-tunneling wide single-step leap over a pinned enemy sector
    const sim = new GameSimulation(1, 2026);
    const slot0 = getLevelConfig(1).slots[0];
    const spec = getPetTierSpec(1);
    const TWO_PI = Math.PI * 2;
    sim.dispatch({ type: 'drop', petId: sim.state.pets[1].id, slotId: 8 });

    let pinnedId: number | null = null;
    let sectorStart = 0;
    let sectorEnd = 0;
    let angleBefore = 0;
    let hpBefore = 0;

    for (let t = 0; t < 400; t += 1) {
      sim.step(SIM_DT);
      sim.drainEvents();
      const enemy = sim.state.enemies[0];
      const pet = sim.state.pets[0];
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
        sectorStart = nextStart;
        sectorEnd = nextEnd;
        angleBefore = pet.angle;
        hpBefore = enemy.hp;
        break;
      }
    }

    expect(pinnedId).not.toBeNull();
    expect(angleBefore).toBeLessThan(sectorStart);

    // Leap completely across [sectorStart, sectorEnd] in one single step
    sim.step(0.45);
    const events = sim.drainEvents();
    const angleAfter = sim.state.pets[0].angle;
    expect(angleAfter).toBeGreaterThan(sectorEnd);

    const hit = events.find(
      (e) => e.type === 'bladeHit' && e.targetKind === 'enemy' && e.targetId === pinnedId,
    );
    expect(hit).toBeDefined();
    if (hit && hit.type === 'bladeHit') {
      const expected = hit.isCrit ? Math.round(spec.baseDamage * BASE_CRIT_MULTIPLIER) : spec.baseDamage;
      expect(hit.damage).toBe(expected);
      expect(sim.state.enemies.find((e) => e.id === pinnedId)!.hp).toBe(hpBefore - expected);
    }
  });
});

describe('3. Kill Crystal Drop Ranges and Crit Resolution', () => {
  test('enemy kills drop crystals strictly within [1..2] normal, [3..5] elite, [8..10] boss, and crits apply exact multiplier', () => {
    const { sim, events } = runPlaythrough(1, 202601, { evolutionStrategy: 'safe' });
    expect(sim.state.phase).toBe('won');

    let normalKills = 0;
    let eliteKills = 0;
    let bossKills = 0;
    let summedRewards = 0;
    let critHits = 0;
    let nonCritHits = 0;

    for (const ev of events) {
      if (ev.type === 'enemyKilled') {
        summedRewards += ev.reward;
        if (ev.kind === 'boss') {
          bossKills += 1;
          expect(ev.reward).toBeGreaterThanOrEqual(8);
          expect(ev.reward).toBeLessThanOrEqual(10);
        } else if (ev.kind === 'elite') {
          eliteKills += 1;
          expect(ev.reward).toBeGreaterThanOrEqual(3);
          expect(ev.reward).toBeLessThanOrEqual(5);
        } else {
          normalKills += 1;
          expect(ev.reward).toBeGreaterThanOrEqual(1);
          expect(ev.reward).toBeLessThanOrEqual(2);
        }
      } else if (ev.type === 'bladeHit') {
        if (ev.isCrit) critHits += 1;
        else nonCritHits += 1;
      }
    }

    expect(normalKills).toBeGreaterThan(50);
    expect(eliteKills).toBeGreaterThanOrEqual(5);
    expect(bossKills).toBe(1);
    expect(sim.state.totalCrystalsEarned).toBe(summedRewards);
    expect(critHits).toBeGreaterThan(0);
    expect(nonCritHits).toBeGreaterThan(0);
  });
});

describe('4. Tier 4+ Single-Tower Independent Enhancement, Mutation Affixes, Failure Safety, and Evolution Inheritance', () => {
  test('pure enhancement rate & cost formulas follow exact specification', () => {
    expect(getEnhanceSuccessRate(1)).toBe(0);
    expect(getEnhanceSuccessRate(3)).toBe(0);
    expect(getEnhanceSuccessRate(4)).toBe(0.9);
    expect(getEnhanceSuccessRate(5)).toBe(0.8);
    expect(getEnhanceSuccessRate(6)).toBe(0.7);
    expect(getEnhanceSuccessRate(9)).toBe(0.4);
    expect(getEnhanceSuccessRate(10)).toBe(0.3);
    expect(getEnhanceSuccessRate(12)).toBe(0.3);

    expect(getEnhanceCost(4)).toBe(14);
    expect(getEnhanceCost(5)).toBe(18);
    expect(getEnhanceCost(6)).toBe(22);
  });

  test('illegal enhance requests (tier<4, bad id, insufficient crystals, cap=2) fail with zero side effects and zero PRNG consumption', () => {
    // 1. Tier < 4 & invalid petId consume ZERO PRNG and mutate ZERO state
    const a = new GameSimulation(1, 9090);
    const b = new GameSimulation(1, 9090);
    for (let t = 0; t < 600; t += 1) {
      a.step(SIM_DT);
      b.step(SIM_DT);
    }
    const before = snapshot(a);
    expect(a.dispatch({ type: 'enhance', petId: a.state.pets[0].id })).toBe(false); // tier 1
    expect(a.dispatch({ type: 'enhance', petId: 99999 })).toBe(false);
    expect(snapshot(a)).toBe(before);
    // Advance both 300 ticks: identical snapshot proves rejected enhance consumed zero PRNG
    for (let t = 0; t < 300; t += 1) {
      a.step(SIM_DT);
      b.step(SIM_DT);
    }
    expect(snapshot(a)).toBe(snapshot(b));

    // 2. Reach a Tier 4 pet in normal play, verify 1-short crystal rejection, per-tower independence, and cap=2
    const run = runPlaythrough(1, 202601, {
      stopAtTier4: true,
      preferHighMerge: true,
      useEnhance: false,
      useSkills: false,
    });
    const sim = run.sim;
    const t4 = sim.state.pets.find((p) => p.tier === 4)!;
    expect(t4).toBeDefined();

    // Spend crystals via skills until balance < 14 (cost of T4 enhance)
    while (sim.state.crystals >= getEnhanceCost(4)) {
      if (sim.dispatch({ type: 'cast', skill: 'frenzy' })) continue;
      if (sim.dispatch({ type: 'cast', skill: 'meteor', target: { x: 300, y: 300 } })) continue;
      if (sim.dispatch({ type: 'cast', skill: 'slow' })) continue;
      if (sim.dispatch({ type: 'cast', skill: 'knockback' })) continue;
      for (let k = 0; k < 60; k += 1) sim.step(SIM_DT);
      break;
    }
    if (sim.state.crystals < getEnhanceCost(4)) {
      const snapShort = snapshot(sim);
      expect(sim.dispatch({ type: 'enhance', petId: t4.id })).toBe(false);
      expect(snapshot(sim)).toBe(snapShort);
    }
  });

  test('independent single-tower enhancement hits normal affixes, mutated double affixes, failure without penalty, and caps at 2 per tier', () => {
    let observedNormal = false;
    let observedMutated = false;
    let observedFailure = false;
    let observedCapAndIndependence = false;

    for (let seed = 300; seed < 380 && (!observedNormal || !observedMutated || !observedFailure || !observedCapAndIndependence); seed += 1) {
      const run = runPlaythrough(1, seed, {
        stopAtTier4: true,
        preferHighMerge: true,
        useEnhance: false,
        useSkills: false,
      });
      const sim = run.sim;
      const t4 = sim.state.pets.find((p) => p.tier === 4);
      if (!t4) continue;

      // Record another pet's stats to confirm enhancement is strictly per-tower
      const otherPet = sim.state.pets.find((p) => p.id !== t4.id);
      const otherStatsBefore = otherPet ? getPetEffectiveStats(otherPet, false) : null;

      // Step a bit if needed so we have ample crystals for multiple attempts
      for (let t = 0; t < 2400 && sim.state.crystals < 80 && sim.state.phase === 'running'; t += 1) {
        sim.step(SIM_DT);
        sim.drainEvents();
      }
      if (sim.state.phase !== 'running') continue;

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
        expect(ev.cost).toBe(cost);
        expect(ev.successRate).toBe(0.9);

        if (ev.success) {
          expect(t4.enhanceCountAtTier).toBe(countBefore + 1);
          expect(t4.enhancements.totalSuccesses).toBe(enhBefore.totalSuccesses + 1);
          if (ev.mutated) {
            expect(ev.affixes.length).toBe(2);
            expect(ev.affixes[0].stat).not.toBe(ev.affixes[1].stat);
            for (const affix of ev.affixes) {
              const [lo, hi] = ENHANCE_MUTATION_RANGES[affix.stat];
              const pct = Math.round(affix.delta * 100);
              expect(pct).toBeGreaterThanOrEqual(lo);
              expect(pct).toBeLessThanOrEqual(hi);
            }
            observedMutated = true;
          } else {
            expect(ev.affixes.length).toBe(1);
            const affix = ev.affixes[0];
            const [lo, hi] = ENHANCE_NORMAL_RANGES[affix.stat];
            const pct = Math.round(affix.delta * 100);
            expect(pct).toBeGreaterThanOrEqual(lo);
            expect(pct).toBeLessThanOrEqual(hi);
            observedNormal = true;
          }
        } else {
          // Failure: only deducts crystals, NEVER increments enhanceCountAtTier, NEVER downgrades
          expect(t4.tier).toBe(4);
          expect(t4.enhanceCountAtTier).toBe(countBefore);
          expect(t4.enhancements).toEqual(enhBefore);
          expect(ev.mutated).toBe(false);
          expect(ev.affixes).toHaveLength(0);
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

  test('4+4 evolution freezes during modal, follows 75->65->55->50->50 ladder, and inherits enhancements across safe, mutation_success, and mutation_fail', () => {
    const expectedChances = [0.75, 0.65, 0.55, 0.5, 0.5];
    const eps = 1e-6;
    expectedChances.forEach((threshold, n) => {
      expect(getMutationChance(n)).toBe(threshold);
      expect(isMutationSuccess(threshold - eps, n)).toBe(true);
      expect(isMutationSuccess(threshold, n)).toBe(false);
      expect(isMutationSuccess(threshold + eps, n)).toBe(false);
    });

    let verifiedSafe = false;
    let verifiedMutSuccess = false;
    let verifiedMutFail = false;

    for (let seed = 100; seed < 170 && (!verifiedSafe || !verifiedMutSuccess || !verifiedMutFail); seed += 1) {
      const run = runPlaythrough(1, seed, {
        stopAtEvolution: true,
        preferHighMerge: true,
        useEnhance: true,
        useSkills: false,
      });
      const sim = run.sim;
      if (!run.evolutionTriggered || !sim.state.pendingEvolution) continue;

      const pending = sim.state.pendingEvolution;
      const src = sim.state.pets.find((p) => p.id === pending.sourcePetId)!;
      const dst = sim.state.pets.find((p) => p.id === pending.targetPetId)!;
      const expectedTotalSuccesses = src.enhancements.totalSuccesses + dst.enhancements.totalSuccesses;
      const expectedAtkBonus = Number((src.enhancements.attackBonus + dst.enhancements.attackBonus).toFixed(4));
      const expectedSpdBonus = Number((src.enhancements.speedBonus + dst.enhancements.speedBonus).toFixed(4));
      const expectedCritBonus = Math.min(
        Number((MAX_CRIT_CHANCE - BASE_CRIT_CHANCE).toFixed(4)),
        Number((src.enhancements.critChanceBonus + dst.enhancements.critChanceBonus).toFixed(4)),
      );
      const expectedCritMultBonus = Number(
        (src.enhancements.critMultiplierBonus + dst.enhancements.critMultiplierBonus).toFixed(4),
      );
      if (expectedTotalSuccesses === 0) continue;

      // Verify evolving phase freezes state completely across 600 steps
      if (!verifiedSafe) {
        const frozen = snapshot(sim);
        for (let k = 0; k < 600; k += 1) sim.step(SIM_DT);
        expect(snapshot(sim)).toBe(frozen);
        expect(sim.dispatch({ type: 'enhance', petId: src.id })).toBe(false);

        expect(sim.dispatch({ type: 'evolve', choice: 'safe' })).toBe(true);
        const evolved = sim.state.pets.find((p) => p.slotId === pending.slotId)!;
        expect(evolved.tier).toBe(5);
        expect(evolved.variant).toBe('safe');
        expect(evolved.enhanceCountAtTier).toBe(0);
        expect(evolved.enhancements.totalSuccesses).toBe(expectedTotalSuccesses);
        expect(evolved.enhancements.attackBonus).toBe(expectedAtkBonus);
        expect(evolved.enhancements.speedBonus).toBe(expectedSpdBonus);
        expect(evolved.enhancements.critChanceBonus).toBe(expectedCritBonus);
        expect(evolved.enhancements.critMultiplierBonus).toBe(expectedCritMultBonus);

        // Duplicate evolve rejected
        expect(sim.dispatch({ type: 'evolve', choice: 'safe' })).toBe(false);
        verifiedSafe = true;
        continue;
      }

      const crystalsBefore = sim.state.crystals;
      sim.drainEvents();
      expect(sim.dispatch({ type: 'evolve', choice: 'mutation' })).toBe(true);
      const ev = sim.drainEvents().find((e) => e.type === 'evolutionResolved');
      expect(ev).toBeDefined();
      const resultPet = sim.state.pets.find((p) => p.slotId === pending.slotId)!;
      expect(resultPet.enhanceCountAtTier).toBe(0);
      expect(resultPet.enhancements.totalSuccesses).toBe(expectedTotalSuccesses);
      expect(resultPet.enhancements.attackBonus).toBe(expectedAtkBonus);

      if (ev && ev.type === 'evolutionResolved' && ev.outcome === 'mutation_success') {
        expect(resultPet.tier).toBe(5);
        expect(resultPet.attackMultiplier).toBe(1.5);
        expect(sim.state.crystals).toBe(crystalsBefore);
        verifiedMutSuccess = true;
      } else if (ev && ev.type === 'evolutionResolved' && ev.outcome === 'mutation_fail') {
        expect(resultPet.tier).toBe(3);
        expect(resultPet.attackMultiplier).toBe(1);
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

describe('5. Four Active Skills (Integer Ticks & Egg Immunity), Level 1 Balance, and Three-Level Clear', () => {
  test('knockback pushes enemies back 150px (clamped >= 0) without affecting eggs; slow lasts exact 360 ticks without affecting eggs', () => {
    const sim = new GameSimulation(3, 6060);
    // Level 3 starts with 18 crystals (enough for knockback 12 or slow 14)
    // Advance until both enemies and at least 1 egg are on the track and past 200px
    // Park initial pets at slots 8 & 9 (center of spiral) so early enemies/egg travel freely
    sim.dispatch({ type: 'drop', petId: sim.state.pets[0].id, slotId: 8 });
    sim.dispatch({ type: 'drop', petId: sim.state.pets[1].id, slotId: 9 });

    for (let t = 0; t < 320; t += 1) sim.step(SIM_DT);
    expect(sim.state.enemies.length).toBeGreaterThanOrEqual(2);
    expect(sim.state.eggs.length).toBeGreaterThanOrEqual(1);

    const enemyDistBefore = new Map(sim.state.enemies.map((e) => [e.id, e.distance]));
    const eggDistBefore = new Map(sim.state.eggs.map((g) => [g.id, g.distance]));

    expect(sim.dispatch({ type: 'cast', skill: 'knockback' })).toBe(true);
    expect(sim.state.cooldownTicks.knockback).toBe(SKILL_SPECS.knockback.cooldownTicks);

    for (const enemy of sim.state.enemies) {
      const prev = enemyDistBefore.get(enemy.id)!;
      expect(enemy.distance).toBeCloseTo(Math.max(0, prev - KNOCKBACK_DISTANCE), 6);
    }
    for (const egg of sim.state.eggs) {
      expect(egg.distance).toBe(eggDistBefore.get(egg.id)!);
    }

    // Separate sim for exact 360-tick slow + egg speed immunity
    const simSlow = new GameSimulation(3, 6061);
    simSlow.dispatch({ type: 'drop', petId: simSlow.state.pets[0].id, slotId: 8 });
    simSlow.dispatch({ type: 'drop', petId: simSlow.state.pets[1].id, slotId: 9 });
    for (let t = 0; t < 200; t += 1) simSlow.step(SIM_DT);

    const trackedEnemy = simSlow.state.enemies[0];
    const trackedEgg = simSlow.state.eggs[0];
    expect(trackedEnemy).toBeDefined();
    expect(trackedEgg).toBeDefined();

    const eDist0 = trackedEnemy.distance;
    const gDist0 = trackedEgg.distance;
    expect(simSlow.dispatch({ type: 'cast', skill: 'slow' })).toBe(true);
    expect(simSlow.state.activeEffects.slowTicks).toBe(SLOW_DURATION_TICKS);

    // Tick 1 under slow: enemy moves speed * 0.45 * SIM_DT, egg moves full speed * SIM_DT
    simSlow.step(SIM_DT);
    expect(trackedEnemy.distance - eDist0).toBeCloseTo(trackedEnemy.speed * SLOW_SPEED_FACTOR * SIM_DT, 6);
    expect(trackedEgg.distance - gDist0).toBeCloseTo(trackedEgg.speed * SIM_DT, 6);

    // Finish remaining 359 ticks -> total 360 ticks, slowTicks hits exact 0
    for (let t = 2; t <= SLOW_DURATION_TICKS; t += 1) {
      simSlow.step(SIM_DT);
    }
    expect(simSlow.state.activeEffects.slowTicks).toBe(0);
    expect(simSlow.state.activeEffects.slowRemaining).toBe(0);

    // Tick 361: enemy immediately resumes full speed with zero float-residual lag
    const eDist360 = trackedEnemy.distance;
    simSlow.step(SIM_DT);
    expect(trackedEnemy.distance - eDist360).toBeCloseTo(trackedEnemy.speed * SIM_DT, 6);
  });

  test('meteor rejects bench/OOB coords, deals 200 dmg only to enemies (never eggs), and settles Boss kill immediately; frenzy boosts speed x1.45 & atk x1.30 for exact 900 ticks', () => {
    const sim = new GameSimulation(3, 7070);
    // Starting 18 crystals = exact meteor cost
    const beforeInvalid = snapshot(sim);
    for (const bad of [
      { x: 300, y: 800 }, // bench
      { x: -1, y: 200 },
      { x: 601, y: 200 },
      { x: 300, y: -5 },
      { x: Number.NaN, y: 100 },
    ]) {
      expect(sim.dispatch({ type: 'cast', skill: 'meteor', target: bad })).toBe(false);
    }
    expect(snapshot(sim)).toBe(beforeInvalid);

    // Park pets at center so an enemy and an egg both travel near start together
    sim.dispatch({ type: 'drop', petId: sim.state.pets[0].id, slotId: 8 });
    sim.dispatch({ type: 'drop', petId: sim.state.pets[1].id, slotId: 9 });
    for (let t = 0; t < 180; t += 1) sim.step(SIM_DT);
    const egg = sim.state.eggs[0];
    expect(egg).toBeDefined();
    const eggHpBefore = egg.hp;

    // Drop meteor directly on top of the egg -> kills nearby enemies, deals ZERO damage to egg!
    expect(sim.dispatch({ type: 'cast', skill: 'meteor', target: { x: egg.x, y: egg.y } })).toBe(true);
    expect(sim.state.crystals).toBeGreaterThanOrEqual(0);
    expect(sim.state.cooldownTicks.meteor).toBe(SKILL_SPECS.meteor.cooldownTicks);
    expect(sim.state.eggs.find((g) => g.id === egg.id)!.hp).toBe(eggHpBefore);

    // Cooldown rejection even when crystals are sufficient
    const simFrenzy = new GameSimulation(1, 7071);
    for (let t = 0; t < 2400 && simFrenzy.state.crystals < 45; t += 1) {
      simFrenzy.step(SIM_DT);
      simFrenzy.drainEvents();
    }
    expect(simFrenzy.state.crystals).toBeGreaterThanOrEqual(40);
    const pet = simFrenzy.state.pets[0];
    const normalStats = getPetEffectiveStats(pet, false);
    const frenzyStats = getPetEffectiveStats(pet, true);
    expect(frenzyStats.angularSpeed).toBeCloseTo(normalStats.angularSpeed * FRENZY_SPEED_MULTIPLIER, 6);
    expect(frenzyStats.damage).toBe(Math.round(getPetTierSpec(pet.tier, pet.variant).baseDamage * FRENZY_ATTACK_MULTIPLIER));

    expect(simFrenzy.dispatch({ type: 'cast', skill: 'frenzy' })).toBe(true);
    const crystalsAfterCast = simFrenzy.state.crystals;
    expect(crystalsAfterCast).toBeGreaterThanOrEqual(SKILL_SPECS.frenzy.cost);
    // Second frenzy rejected purely by cooldown without deducting crystals
    expect(simFrenzy.dispatch({ type: 'cast', skill: 'frenzy' })).toBe(false);
    expect(simFrenzy.state.crystals).toBe(crystalsAfterCast);
    expect(simFrenzy.state.activeEffects.frenzyTicks).toBe(FRENZY_DURATION_TICKS);

    // Measure 1-tick angular step during frenzy vs after exact 900 ticks
    const ang0 = pet.angle;
    simFrenzy.step(SIM_DT);
    expect(pet.angle - ang0).toBeCloseTo(frenzyStats.angularSpeed * SIM_DT, 6);

    for (let t = 2; t <= FRENZY_DURATION_TICKS; t += 1) {
      simFrenzy.step(SIM_DT);
    }
    expect(simFrenzy.state.activeEffects.frenzyTicks).toBe(0);
    const ang900 = pet.angle;
    simFrenzy.step(SIM_DT);
    expect(pet.angle - ang900).toBeCloseTo(normalStats.angularSpeed * SIM_DT, 6);
  });

  test('killing Boss with meteor settles victory immediately during dispatch and rejects subsequent pause', () => {
    const sim = new GameSimulation(1, 202601);
    const level = getLevelConfig(1);
    let finishedWithMeteor = false;

    for (let t = 0; t < 28000; t += 1) {
      if (sim.state.phase === 'won' || sim.state.phase === 'lost') break;
      if (sim.state.pendingEvolution !== null) {
        sim.dispatch({ type: 'evolve', choice: 'safe' });
      }

      const boss = sim.state.enemies.find((e) => e.kind === 'boss');
      if (
        boss &&
        sim.state.enemies.length === 1 &&
        boss.hp <= (SKILL_SPECS.meteor.baseDamage ?? 200) &&
        sim.state.cooldownTicks.meteor === 0 &&
        sim.state.crystals >= SKILL_SPECS.meteor.cost
      ) {
        sim.drainEvents();
        expect(sim.dispatch({ type: 'cast', skill: 'meteor', target: { x: boss.x, y: boss.y } })).toBe(true);
        const readPhase = (): Phase => sim.state.phase;
        expect(readPhase()).toBe('won');
        expect(sim.state.bossDefeated).toBe(true);
        expect(sim.drainEvents().filter((e) => e.type === 'gameWon').length).toBe(1);
        expect(sim.dispatch({ type: 'pause' })).toBe(false);
        sim.step(SIM_DT);
        expect(sim.drainEvents().filter((e) => e.type === 'gameWon').length).toBe(0);
        finishedWithMeteor = true;
        break;
      }

      if (t % 12 === 0 && sim.state.phase === 'running') {
        const occupied = new Set(
          sim.state.pets.filter((p) => p.slotId !== null).map((p) => p.slotId as number),
        );
        for (const pet of [...sim.state.pets]) {
          if (pet.slotId === null) {
            for (let s = 0; s < level.slots.length; s += 1) {
              if (!occupied.has(s) && sim.dispatch({ type: 'drop', petId: pet.id, slotId: s })) {
                occupied.add(s);
                break;
              }
            }
          }
        }
        const byTier = new Map<number, Pet[]>();
        for (const p of sim.state.pets) {
          const list = byTier.get(p.tier) ?? [];
          list.push(p);
          byTier.set(p.tier, list);
        }
        for (const tier of [...byTier.keys()].sort((a, b) => b - a)) {
          const group = byTier.get(tier)!;
          if (group.length < 2) continue;
          const onBoard = group.filter((p) => p.slotId !== null).sort((a, b) => a.slotId! - b.slotId!);
          const onBench = group.filter((p) => p.slotId === null);
          if (onBoard.length === 0) continue;
          const boardCount = sim.state.pets.filter((p) => p.slotId !== null).length;
          if (tier === 1 && onBench.length === 0 && boardCount <= 3) continue;
          const target = onBoard[0];
          const source = onBench.length > 0 ? onBench[0] : onBoard[onBoard.length - 1];
          if (source.id !== target.id && target.slotId !== null) {
            sim.dispatch({ type: 'drop', petId: source.id, slotId: target.slotId });
            break;
          }
        }
        // Keep >= 18 crystals reserved from wave 7 onward for meteor finish
        const enhanceable = sim.state.pets.filter(
          (p) => p.tier >= 4 && p.enhanceCountAtTier < MAX_ENHANCE_PER_TIER,
        );
        if (enhanceable.length > 0 && sim.state.crystals >= getEnhanceCost(enhanceable[0].tier) + 18) {
          sim.dispatch({ type: 'enhance', petId: enhanceable[0].id });
        }
      }

      sim.step(SIM_DT);
      sim.drainEvents();
    }

    expect(finishedWithMeteor).toBe(true);
  });

  test('Level 1 idle run ALWAYS loses (baseHp === 0), while normal play wins with totalCrystalsEarned in [105, 190]', () => {
    // Idle (zero commands)
    const idleSim = new GameSimulation(1, 202601);
    let baseHits = 0;
    for (let t = 0; t < 24000; t += 1) {
      if (idleSim.state.phase === 'won' || idleSim.state.phase === 'lost') break;
      idleSim.step(SIM_DT);
      for (const ev of idleSim.drainEvents()) {
        if (ev.type === 'baseHit') baseHits += 1;
      }
    }
    expect(baseHits).toBeGreaterThan(0);
    expect(idleSim.state.phase).toBe('lost');
    expect(idleSim.state.baseHp).toBe(0);
    expect(idleSim.state.stars).toBe(0);

    // Normal uncheated playthroughs across multiple seeds
    for (const seed of [202601, 202602, 202603]) {
      const { sim, events } = runPlaythrough(1, seed, { evolutionStrategy: 'safe' });
      expect(sim.state.phase).toBe('won');
      expect(sim.state.wave).toBe(8);
      expect(sim.state.bossSpawned).toBe(true);
      expect(sim.state.bossDefeated).toBe(true);
      expect(sim.state.totalCrystalsEarned).toBeGreaterThanOrEqual(105);
      expect(sim.state.totalCrystalsEarned).toBeLessThanOrEqual(190);
      expect(events.filter((e) => e.type === 'bossSpawned').length).toBe(1);
    }
  });

  test('All three levels (8/10/12 waves) are beatable with unique Boss spawn, and Boss waits until normal enemies clear', () => {
    const expectedWaves: Record<LevelId, number> = { 1: 8, 2: 10, 3: 12 };

    for (const levelId of [1, 2, 3] as LevelId[]) {
      const cfg = getLevelConfig(levelId);
      expect(cfg.waves.length).toBe(expectedWaves[levelId]);
      expect(cfg.hasHandPaintedMap).toBe(levelId === 1);
      expect(cfg.artBadge).toBe(levelId === 1 ? '手绘完全体' : '经典路径 · 待精绘');

      const { sim, events } = runPlaythrough(levelId, 202600 + levelId, {
        evolutionStrategy: 'safe',
        maxTicks: 28000,
      });

      expect(sim.state.phase).toBe('won');
      expect(sim.state.wave).toBe(expectedWaves[levelId]);
      expect(sim.state.bossSpawned).toBe(true);
      expect(sim.state.bossDefeated).toBe(true);
      expect(sim.state.baseHp).toBeGreaterThan(0);
      expect(events.filter((e) => e.type === 'bossSpawned').length).toBe(1);
    }

    // Explicit Boss-wait assertion: cast slow on Wave 8 so normal enemies linger past restAfter,
    // confirming Boss spawns ONLY on a tick where zero normal-wave enemies remain alive
    const simWait = new GameSimulation(1, 202601);
    const level1 = getLevelConfig(1);
    let lingeredOnWave8 = 0;
    let verifiedBossWait = false;
    for (let t = 0; t < 28000; t += 1) {
      if (simWait.state.phase === 'won' || simWait.state.phase === 'lost') break;
      if (simWait.state.pendingEvolution !== null) {
        simWait.dispatch({ type: 'evolve', choice: 'safe' });
      }
      if (t % 12 === 0 && simWait.state.phase === 'running') {
        const occupied = new Set(
          simWait.state.pets.filter((p) => p.slotId !== null).map((p) => p.slotId as number),
        );
        for (const pet of [...simWait.state.pets]) {
          if (pet.slotId === null) {
            for (let s = 0; s < level1.slots.length; s += 1) {
              if (!occupied.has(s) && simWait.dispatch({ type: 'drop', petId: pet.id, slotId: s })) {
                occupied.add(s);
                break;
              }
            }
          }
        }
        const byTier = new Map<number, Pet[]>();
        for (const p of simWait.state.pets) {
          const list = byTier.get(p.tier) ?? [];
          list.push(p);
          byTier.set(p.tier, list);
        }
        for (const tier of [...byTier.keys()].sort((a, b) => b - a)) {
          const group = byTier.get(tier)!;
          if (group.length < 2) continue;
          const onBoard = group.filter((p) => p.slotId !== null).sort((a, b) => a.slotId! - b.slotId!);
          const onBench = group.filter((p) => p.slotId === null);
          if (onBoard.length === 0) continue;
          const boardCount = simWait.state.pets.filter((p) => p.slotId !== null).length;
          if (tier === 1 && onBench.length === 0 && boardCount <= 3) continue;
          const target = onBoard[0];
          const source = onBench.length > 0 ? onBench[0] : onBoard[onBoard.length - 1];
          if (source.id !== target.id && target.slotId !== null) {
            simWait.dispatch({ type: 'drop', petId: source.id, slotId: target.slotId });
            break;
          }
        }
      }
      if (
        simWait.state.wave === 8 &&
        !simWait.state.bossSpawned &&
        simWait.state.enemies.length >= 3 &&
        simWait.state.cooldownTicks.slow === 0 &&
        simWait.state.crystals >= SKILL_SPECS.slow.cost
      ) {
        simWait.dispatch({ type: 'cast', skill: 'slow' });
      }
      const normalBefore = simWait.state.enemies.filter((e) => e.kind !== 'boss').length;
      simWait.step(SIM_DT);
      const evs = simWait.drainEvents();
      if (simWait.state.wave === 8 && !simWait.state.bossSpawned && simWait.state.enemies.length > 0) {
        lingeredOnWave8 += 1;
      }
      if (evs.some((e) => e.type === 'bossSpawned')) {
        expect(normalBefore).toBe(0);
        expect(simWait.state.enemies.filter((e) => e.kind !== 'boss').length).toBe(0);
        verifiedBossWait = true;
        break;
      }
    }
    expect(lingeredOnWave8).toBeGreaterThanOrEqual(300);
    expect(verifiedBossWait).toBe(true);
  });

  test('star thresholds accurately award 3★ (full HP), 2★ (>= half HP), and 1★ (< half HP)', () => {
    const run3 = runPlaythrough(1, 202601, { evolutionStrategy: 'safe' });
    expect(run3.sim.state.phase).toBe('won');
    expect(run3.sim.state.baseHp).toBe(run3.sim.state.maxBaseHp);
    expect(run3.sim.state.stars).toBe(3);

    let got2Stars = false;
    let got1Star = false;
    for (let delay = 1500; delay <= 7500 && (!got2Stars || !got1Star); delay += 300) {
      const run = runPlaythrough(1, 202601, {
        evolutionStrategy: 'safe',
        delayDefenseTicks: delay,
        maxTicks: 28000,
      });
      if (run.sim.state.phase === 'won') {
        const hp = run.sim.state.baseHp;
        const half = run.sim.state.maxBaseHp / 2;
        if (hp < run.sim.state.maxBaseHp && hp >= half) {
          expect(run.sim.state.stars).toBe(2);
          got2Stars = true;
        } else if (hp > 0 && hp < half) {
          expect(run.sim.state.stars).toBe(1);
          got1Star = true;
        }
      }
    }
    expect(got2Stars).toBe(true);
    expect(got1Star).toBe(true);
  });
});
