import { describe, expect, test } from 'bun:test';
import {
  BASE_SUMMON_COST,
  BLADE_HALF_WIDTH,
  BLADE_INNER_RADIUS,
  getMutationChance,
  getPetTierSpec,
  isMutationSuccess,
  SIM_DT,
  SKILL_SPECS,
} from '../src/config/constants.ts';
import { getLevelConfig } from '../src/config/levels.ts';
import { computeBladeHitHalfAngle, GameSimulation } from '../src/sim/simulation.ts';
import type { GameEvent, LevelId, Pet, Phase } from '../src/sim/types.ts';

function snapshot(sim: GameSimulation): string {
  return JSON.stringify(sim.state);
}

/**
 * Helper bot that plays using ONLY public dispatch() commands (no cheats).
 * Places bench pets into empty chokepoints, merges same-tier pets, upgrades stats,
 * summons new pets, resolves evolutions, and uses skills when helpful.
 */
function runPlaythrough(
  levelId: LevelId,
  seed: number,
  options: {
    evolutionStrategy?: 'safe' | 'mutation';
    maxTicks?: number;
    stopAtEvolution?: boolean;
    delayDefenseTicks?: number;
    preferHighMerge?: boolean;
    useSkills?: boolean;
  } = {},
): { sim: GameSimulation; events: GameEvent[]; evolutionTriggered: boolean } {
  const sim = new GameSimulation(levelId, seed);
  const level = getLevelConfig(levelId);
  const allEvents: GameEvent[] = [];
  const maxTicks = options.maxTicks ?? 18000;
  const delayDefenseTicks = options.delayDefenseTicks ?? 0;
  const evolutionStrategy = options.evolutionStrategy ?? 'safe';
  const useSkills = options.useSkills ?? true;
  let evolutionTriggered = false;

  // If delaying defense (to test lower-star clears), park starter pet in last slot initially
  if (delayDefenseTicks > 0 && level.slots.length > 1) {
    sim.dispatch({ type: 'drop', petId: sim.state.pets[0].id, slotId: level.slots.length - 1 });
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

    if (t >= delayDefenseTicks && t % 15 === 0 && sim.state.phase === 'running') {
      // 1. Place any bench pets into empty slots
      const occupied = new Set(
        sim.state.pets.filter((p) => p.slotId !== null).map((p) => p.slotId as number),
      );
      for (const pet of [...sim.state.pets]) {
        if (pet.slotId === null) {
          for (let s = 0; s < level.slots.length; s += 1) {
            if (!occupied.has(s)) {
              if (sim.dispatch({ type: 'drop', petId: pet.id, slotId: s })) {
                occupied.add(s);
                break;
              }
            }
          }
        }
      }

      // 2. Merge same-tier pets (keep at least 2 board pets unless preferHighMerge is set)
      const byTier = new Map<number, Pet[]>();
      for (const p of sim.state.pets) {
        const list = byTier.get(p.tier) ?? [];
        list.push(p);
        byTier.set(p.tier, list);
      }

      // Prefer merging higher tiers first to trigger 4+4 quickly when possible
      const tiers = [...byTier.keys()].sort((a, b) => b - a);
      for (const tier of tiers) {
        const group = byTier.get(tier)!;
        if (group.length < 2) continue;
        // Pick target on board (lowest slotId) and source (bench first, else highest slotId)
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
              return { sim, events: allEvents, evolutionTriggered };
            }
            sim.dispatch({ type: 'evolve', choice: evolutionStrategy });
          }
          break;
        }
      }

      // 3. Summon or upgrade economy
      if (sim.state.phase === 'running') {
        const wantsSummon =
          options.preferHighMerge ||
          sim.state.pets.length < 7 ||
          sim.state.summonCost <= sim.state.attackUpgradeCost;
        if (wantsSummon && sim.state.crystals >= sim.state.summonCost) {
          sim.dispatch({ type: 'summon' });
        } else if (
          !options.preferHighMerge &&
          sim.state.upgrades.attack <= sim.state.upgrades.rotation &&
          sim.state.crystals >= sim.state.attackUpgradeCost &&
          sim.state.upgrades.attack < 6
        ) {
          sim.dispatch({ type: 'upgrade', stat: 'attack' });
        } else if (
          !options.preferHighMerge &&
          sim.state.crystals >= sim.state.rotationUpgradeCost &&
          sim.state.upgrades.rotation < 6
        ) {
          sim.dispatch({ type: 'upgrade', stat: 'rotation' });
        } else if (sim.state.crystals >= sim.state.summonCost) {
          sim.dispatch({ type: 'summon' });
        }
      }

      // 4. Cast meteor/freeze against Boss or dense waves
      if (useSkills && sim.state.phase === 'running') {
        const boss = sim.state.enemies.find((e) => e.kind === 'boss');
        if (boss && sim.state.cooldowns.meteor === 0 && sim.state.crystals >= SKILL_SPECS.meteor.cost) {
          sim.dispatch({ type: 'cast', skill: 'meteor', target: { x: boss.x, y: boss.y } });
        } else if (
          boss &&
          sim.state.cooldowns.freeze === 0 &&
          sim.state.crystals >= SKILL_SPECS.freeze.cost &&
          sim.state.activeEffects.freezeRemaining === 0
        ) {
          sim.dispatch({ type: 'cast', skill: 'freeze' });
        } else if (
          sim.state.enemies.length >= 6 &&
          sim.state.cooldowns.meteor === 0 &&
          sim.state.crystals >= SKILL_SPECS.meteor.cost + 35
        ) {
          const front = [...sim.state.enemies].sort((a, b) => b.distance - a.distance)[0];
          sim.dispatch({ type: 'cast', skill: 'meteor', target: { x: front.x, y: front.y } });
        }
      }
    }

    sim.step(SIM_DT);
    allEvents.push(...sim.drainEvents());
  }

  return { sim, events: allEvents, evolutionTriggered };
}

describe('Determinism, Pause, and Evolving Freeze', () => {
  test('same seed and tick inputs produce identical state', () => {
    const a = new GameSimulation(1, 424242);
    const b = new GameSimulation(1, 424242);

    for (let tick = 0; tick < 900; tick += 1) {
      if (tick === 60) {
        expect(a.dispatch({ type: 'summon' })).toBe(true);
        expect(b.dispatch({ type: 'summon' })).toBe(true);
      }
      if (tick === 180) {
        expect(a.dispatch({ type: 'upgrade', stat: 'attack' })).toBe(
          b.dispatch({ type: 'upgrade', stat: 'attack' }),
        );
      }
      if (tick === 360) {
        expect(a.dispatch({ type: 'cast', skill: 'beltStop' })).toBe(
          b.dispatch({ type: 'cast', skill: 'beltStop' }),
        );
      }
      a.step(SIM_DT);
      b.step(SIM_DT);
    }

    expect(snapshot(a)).toBe(snapshot(b));
  });

  test('pausing freezes combat, belts, cooldowns, and tick across 600 steps', () => {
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

    // Commands other than resume are rejected while paused
    expect(sim.dispatch({ type: 'summon' })).toBe(false);
    expect(snapshot(sim)).toBe(frozen);

    expect(sim.dispatch({ type: 'resume' })).toBe(true);
    expect(sim.state.phase).toBe('running');
    sim.step(SIM_DT);
    expect(sim.state.tick).toBeGreaterThan(240);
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

    // Subsequent valid step advances cleanly without NaN pollution
    sim.step(SIM_DT);
    expect(sim.state.tick).toBe(tickBefore + 1);
    expect(Number.isFinite(sim.state.elapsed)).toBe(true);
    expect(Number.isFinite(sim.state.pets[0].angle)).toBe(true);
  });
});

describe('Spinning Blade Swept-Sector Collision & Dual Track', () => {
  test('starting chokepoint pet hits both enemy track and conveyor belt', () => {
    const sim = new GameSimulation(1, 777);
    let hitEnemy = false;
    let hitResource = false;

    for (let t = 0; t < 1200; t += 1) {
      sim.step(SIM_DT);
      for (const ev of sim.drainEvents()) {
        if (ev.type === 'bladeHit' && ev.targetKind === 'enemy') hitEnemy = true;
        if (ev.type === 'bladeHit' && ev.targetKind === 'resource') hitResource = true;
      }
      if (hitEnemy && hitResource) break;
    }

    expect(hitEnemy).toBe(true);
    expect(hitResource).toBe(true);
  });

  test('blade deals zero damage before sector, hits once per full 360° rev (even after round-trip move/swap), and hits again on 2nd rev', () => {
    const sim = new GameSimulation(1, 2026);
    const slot0 = getLevelConfig(1).slots[0];

    // Wait until enemy #1 enters Slot 0's reach before the blade reaches its sector
    let enemyInRange = false;
    for (let t = 0; t < 400; t += 1) {
      sim.step(SIM_DT);
      const events = sim.drainEvents();
      const firstEnemy = sim.state.enemies[0];
      const pet = sim.state.pets[0];
      if (firstEnemy) {
        const dist = Math.hypot(firstEnemy.x - slot0.x, firstEnemy.y - slot0.y);
        const spec = getPetTierSpec(pet.tier, pet.variant);
        if (dist <= spec.orbitRadius + firstEnemy.radius && firstEnemy.hp === firstEnemy.maxHp) {
          const hitEvents = events.filter((e) => e.type === 'bladeHit' && e.targetKind === 'enemy');
          expect(hitEvents.length).toBe(0);
          enemyInRange = true;
          break;
        }
      }
    }
    expect(enemyInRange).toBe(true);

    const petId = sim.state.pets[0].id;
    const targetId = sim.state.enemies[0].id;
    const maxHp = sim.state.enemies[0].maxHp;

    // Step tick-by-tick until the first hit on targetId
    let firstHitAngle: number | null = null;
    for (let t = 0; t < 200; t += 1) {
      sim.step(SIM_DT);
      const events = sim.drainEvents();
      const hitsOnTarget = events.filter(
        (e) => e.type === 'bladeHit' && e.targetKind === 'enemy' && e.targetId === targetId,
      );
      if (hitsOnTarget.length > 0) {
        expect(hitsOnTarget.length).toBe(1);
        firstHitAngle = sim.state.pets[0].angle;
        break;
      }
    }
    expect(firstHitAngle).not.toBeNull();
    const hpAfterFirstHit = sim.state.enemies.find((e) => e.id === targetId)!.hp;
    expect(hpAfterFirstHit).toBe(maxHp - getPetTierSpec(1).baseDamage);

    // Regression: round-trip move out to Slot 1 and back to Slot 0 on the SAME revolution
    // must NOT reset bladeHitMemory or deal a second hit on the same revolution!
    expect(sim.dispatch({ type: 'drop', petId, slotId: 1 })).toBe(true);
    expect(sim.dispatch({ type: 'drop', petId, slotId: 0 })).toBe(true);

    // Step through a FULL 360° (2*PI) revolution, verifying 0 extra hits during the entire
    // first revolution (including right after round-trip move), and a 2nd hit only on revolution 2
    let hitsWithinFull360 = 0;
    let secondRevHitAngle: number | null = null;
    for (let t = 0; t < 260; t += 1) {
      sim.step(SIM_DT);
      const deltaAngle = sim.state.pets[0].angle - firstHitAngle!;
      const events = sim.drainEvents();
      const hits = events.filter(
        (e) => e.type === 'bladeHit' && e.targetKind === 'enemy' && e.targetId === targetId,
      );
      if (hits.length > 0) {
        if (deltaAngle < Math.PI * 2) {
          hitsWithinFull360 += hits.length;
        } else {
          secondRevHitAngle = sim.state.pets[0].angle;
          break;
        }
      }
      // On tick 2 right after round-trip move, explicitly assert target HP has not dropped again
      if (t === 2) {
        expect(sim.state.enemies.find((e) => e.id === targetId)?.hp).toBe(hpAfterFirstHit);
      }
    }

    expect(hitsWithinFull360).toBe(0);
    expect(secondRevHitAngle).not.toBeNull();
    // Because enemy walks co-rotationally along y=95 above Slot 0, revolution 2 catches it just past 2*PI
    expect(secondRevHitAngle! - firstHitAngle!).toBeGreaterThanOrEqual(Math.PI * 2);
    expect(secondRevHitAngle! - firstHitAngle!).toBeLessThanOrEqual(Math.PI * 3);
    // Second revolution hit killed the 24-HP grunt (16 + 16 >= 24)
    expect(sim.state.enemies.find((e) => e.id === targetId)).toBeUndefined();
  });

  test('swap-back exploit (different-tier swap) cannot bypass per-revolution deduplication', () => {
    const sim = new GameSimulation(1, 2026);
    // Summon 2 pets -> merge into a Tier-2 pet at Slot 1, leaving Tier-1 pet at Slot 0
    expect(sim.dispatch({ type: 'summon' })).toBe(true);
    expect(sim.dispatch({ type: 'summon' })).toBe(true);
    const [p0, p1, p2] = sim.state.pets;
    expect(sim.dispatch({ type: 'drop', petId: p2.id, slotId: p1.slotId! })).toBe(true);
    // Park Tier-2 pet at Slot 8 (far from upper lane) so only Tier-1 pet hits Enemy #1
    const tier2Id = p1.id;
    expect(sim.dispatch({ type: 'drop', petId: tier2Id, slotId: 8 })).toBe(true);

    // Step until Tier-1 pet at Slot 0 hits Enemy #1
    let hitEnemyId: number | null = null;
    for (let t = 0; t < 400; t += 1) {
      sim.step(SIM_DT);
      const ev = sim.drainEvents().find((e) => e.type === 'bladeHit' && e.targetKind === 'enemy');
      if (ev && ev.type === 'bladeHit') {
        hitEnemyId = ev.targetId;
        break;
      }
    }
    expect(hitEnemyId).not.toBeNull();
    const hpAfterHit = sim.state.enemies.find((e) => e.id === hitEnemyId)!.hp;

    // Swap Tier-1 (Slot 0) with Tier-2 (Slot 8) and swap right back
    expect(sim.dispatch({ type: 'drop', petId: p0.id, slotId: 8 })).toBe(true);
    expect(sim.dispatch({ type: 'drop', petId: p0.id, slotId: 0 })).toBe(true);

    // Step 10 ticks (~32° rotation) -> must NOT hit the same enemy again in this revolution
    for (let t = 0; t < 10; t += 1) {
      sim.step(SIM_DT);
      const repeatHits = sim
        .drainEvents()
        .filter((e) => e.type === 'bladeHit' && e.targetKind === 'enemy' && e.targetId === hitEnemyId);
      expect(repeatHits.length).toBe(0);
    }
    expect(sim.state.enemies.find((e) => e.id === hitEnemyId)!.hp).toBe(hpAfterHit);
  });

  test('low-tier merge preserves blade 0 hit memory so blade 0 cannot double-hit within the same revolution (GameSimulation(1, 1) tick 176 -> 177)', () => {
    const sim = new GameSimulation(1, 1);
    expect(sim.dispatch({ type: 'summon' })).toBe(true); // spawns pet #2 at Slot 1

    // Step until tick 176 (where blade 0 of pet #1 has just hit enemy #1 down to 8 HP)
    for (let tick = 1; tick <= 176; tick += 1) {
      sim.step(SIM_DT);
      sim.drainEvents();
    }
    const enemy1BeforeMerge = sim.state.enemies.find((e) => e.id === 1);
    expect(enemy1BeforeMerge).toBeDefined();
    expect(enemy1BeforeMerge!.hp).toBe(8);

    // Merge pet #2 onto Slot 0 (pet #1 becomes Tier 2 while retaining its current angle)
    expect(sim.dispatch({ type: 'drop', petId: 2, slotId: 0 })).toBe(true);
    sim.drainEvents();

    // Advance 1 step (tick 177, +0.062 rad): blade 0 MUST NOT hit enemy #1 again in the same revolution
    sim.step(SIM_DT);
    const tick177HitsOnEnemy1 = sim
      .drainEvents()
      .filter((e) => e.type === 'bladeHit' && e.targetKind === 'enemy' && e.targetId === 1);
    expect(tick177HitsOnEnemy1.length).toBe(0);
    expect(sim.state.enemies.find((e) => e.id === 1)!.hp).toBe(8);
  });

  test('cross-slot move (GameSimulation(2, 1) pet 1 -> slot 2 at tick 900) enforces full 2*PI cumulative blade rotation before hitting crystal #4 again', () => {
    const sim = new GameSimulation(2, 1);
    const level = getLevelConfig(2);
    const outerR = getPetTierSpec(1).orbitRadius;
    const pet1HitAngles: number[] = [];
    const pet1HitTicks: number[] = [];

    for (let tick = 1; tick <= 1200; tick += 1) {
      // Keep any egg-hatched pets parked at Slot 8 so Crystal #4 reaches Pet #1 at full HP
      for (const p of sim.state.pets) {
        if (p.id !== 1 && p.slotId !== null && p.slotId !== 8) {
          sim.dispatch({ type: 'drop', petId: p.id, slotId: 8 });
        }
      }
      sim.step(SIM_DT);
      const pet1 = sim.state.pets.find((p) => p.id === 1)!;
      const pet1Pos = level.slots[pet1.slotId!];
      for (const ev of sim.drainEvents()) {
        if (ev.type === 'bladeHit' && ev.targetKind === 'resource' && ev.targetId === 4) {
          const distToPet1 = Math.hypot(ev.x - pet1Pos.x, ev.y - pet1Pos.y);
          if (distToPet1 <= outerR + 19 + BLADE_HALF_WIDTH + 1e-6) {
            pet1HitAngles.push(pet1.angle);
            pet1HitTicks.push(tick);
          }
        }
      }
      if (tick === 900) {
        expect(sim.dispatch({ type: 'drop', petId: 1, slotId: 2 })).toBe(true);
      }
    }

    // Crystal #4 is hit by pet #1 before tick 900, and after moving to slot 2 ONLY after >= 2*PI rotation
    expect(pet1HitAngles.length).toBeGreaterThanOrEqual(2);
    expect(pet1HitTicks[0]).toBeLessThan(900);
    for (let i = 1; i < pet1HitAngles.length; i += 1) {
      expect(pet1HitAngles[i] - pet1HitAngles[i - 1]).toBeGreaterThanOrEqual(Math.PI * 2 - 1e-9);
    }
  });

  test('finite blade sweep respects exact [innerR, outerR] endpoint distance constraint (GameSimulation(2, 1) tick 1512 shield #16)', () => {
    // Verify closed-form boundary cases directly
    expect(computeBladeHitHalfAngle(100, 10, 76, 23)).toBeNull(); // 100 > 76 + 23 = 99
    expect(computeBladeHitHalfAngle(2, 30, 76, 23)).toBeNull(); // 2 + 23 = 25 < 30
    // Outer tip clamped case: d = 88, outerR = 76, R = 23 -> rTan = sqrt(88^2-23^2) = 84.94 > 76
    const tipClamped = computeBladeHitHalfAngle(88, 10, 76, 23)!;
    const expectedTipCos = (88 * 88 + 76 * 76 - 23 * 23) / (2 * 88 * 76);
    expect(tipClamped).toBeCloseTo(Math.acos(expectedTipCos), 10);
    expect(tipClamped).toBeLessThan(Math.asin(23 / 88));

    // Exact minimum distance from finite segment [innerR, outerR] at angle phi to point (d, 0)
    function distPointToSweptSegment(
      ox: number,
      oy: number,
      a0: number,
      a1: number,
      innerR: number,
      outerR: number,
      tx: number,
      ty: number,
    ): number {
      const dx = tx - ox;
      const dy = ty - oy;
      const d = Math.hypot(dx, dy);
      const targetAngle = Math.atan2(dy, dx);
      // Sample exact boundary angles (a0, a1, and targetAngle + 2pi*k if inside [a0, a1])
      const candidates = [a0, a1];
      const TWO_PI = Math.PI * 2;
      const kMin = Math.ceil((a0 - targetAngle) / TWO_PI);
      const kMax = Math.floor((a1 - targetAngle) / TWO_PI);
      for (let k = kMin; k <= kMax; k += 1) {
        candidates.push(targetAngle + k * TWO_PI);
      }
      let best = Infinity;
      for (const ang of candidates) {
        const ux = Math.cos(ang);
        const uy = Math.sin(ang);
        const proj = Math.max(innerR, Math.min(outerR, dx * ux + dy * uy));
        const px = ox + proj * ux;
        const py = oy + proj * uy;
        best = Math.min(best, Math.hypot(tx - px, ty - py));
      }
      // Also check radial distance when d is directly aligned
      if (kMin <= kMax) {
        const clampedR = Math.max(innerR, Math.min(outerR, d));
        best = Math.min(best, Math.abs(d - clampedR));
      }
      return best;
    }

    // Repro: new GameSimulation(2, 1) with no input for 1800 ticks (covering tick 1512 & shield #16)
    const sim = new GameSimulation(2, 1);
    const level = getLevelConfig(2);
    let verifiedHits = 0;

    for (let tick = 1; tick <= 1800; tick += 1) {
      const prevAngles = new Map(sim.state.pets.map((p) => [p.id, p.angle]));
      const radiusByEnemyId = new Map(sim.state.enemies.map((e) => [e.id, e.radius]));
      const radiusByResId = new Map(sim.state.resources.map((r) => [r.id, r.radius]));

      sim.step(SIM_DT);

      for (const ev of sim.drainEvents()) {
        if (ev.type === 'bladeHit') {
          const targetRadius =
            ev.targetKind === 'enemy'
              ? (radiusByEnemyId.get(ev.targetId) ?? 18)
              : (radiusByResId.get(ev.targetId) ?? 17);

          // Every bladeHit MUST come from a deployed pet whose finite swept segment [innerR, outerR]
          // passes within targetRadius + BLADE_HALF_WIDTH of the target center
          let minDistAcrossPets = Infinity;
          for (const pet of sim.state.pets) {
            if (pet.slotId === null) continue;
            const prevAngle = prevAngles.get(pet.id);
            if (prevAngle === undefined) continue;
            const pos = level.slots[pet.slotId];
            const spec = getPetTierSpec(pet.tier, pet.variant);
            for (let b = 0; b < spec.bladeCount; b += 1) {
              const offset = (b * Math.PI * 2) / spec.bladeCount;
              const d = distPointToSweptSegment(
                pos.x,
                pos.y,
                prevAngle + offset,
                pet.angle + offset,
                BLADE_INNER_RADIUS,
                spec.orbitRadius,
                ev.x,
                ev.y,
              );
              minDistAcrossPets = Math.min(minDistAcrossPets, d);
            }
          }

          expect(minDistAcrossPets).toBeLessThanOrEqual(targetRadius + BLADE_HALF_WIDTH + 1e-6);
          if (tick === 1512 && ev.targetKind === 'enemy' && ev.targetId === 16) {
            throw new Error(`Unexpected ghost hit on shield #16 at tick 1512 (minDist=${minDistAcrossPets})`);
          }
          verifiedHits += 1;
        }
      }
    }

    expect(verifiedHits).toBeGreaterThan(0);
  });

  test('high angular speed single-step leap across a pinned target sector still deals exact damage (no tunneling)', () => {
    const sim = new GameSimulation(1, 2026);
    const slot0 = getLevelConfig(1).slots[0];
    const spec = getPetTierSpec(1);
    const TWO_PI = Math.PI * 2;

    // Advance until enemy #1 is inside Slot 0's reach, undamaged, and blade is strictly BEFORE its angular sector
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
      const halfAngle = Math.min(Math.PI * 0.35, Math.asin(Math.min(1, (enemy.radius + BLADE_HALF_WIDTH) / dist)));
      // Normalize blade angle relative to targetAngle into [-2pi, 0] to check if strictly before sector
      const kNext = Math.ceil((pet.angle - (targetAngle - halfAngle)) / TWO_PI);
      const nextStart = targetAngle - halfAngle + kNext * TWO_PI;
      const nextEnd = targetAngle + halfAngle + kNext * TWO_PI;
      const gapToStart = nextStart - pet.angle;
      if (gapToStart > 0.12 && gapToStart < 0.6) {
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

    // Execute ONE single wide-sweep step that jumps completely from before sectorStart to after sectorEnd
    const leapDt = 0.45; // deltaAngle = 3.4 * 0.45 = 1.53 rad > sector width (~0.5 rad)
    sim.step(leapDt);
    const events = sim.drainEvents();
    const angleAfter = sim.state.pets[0].angle;

    expect(angleAfter).toBeGreaterThan(sectorEnd);
    expect(angleAfter - angleBefore).toBeGreaterThan(sectorEnd - sectorStart);

    const pinnedHit = events.find(
      (e) => e.type === 'bladeHit' && e.targetKind === 'enemy' && e.targetId === pinnedId,
    );
    expect(pinnedHit).toBeDefined();
    if (pinnedHit && pinnedHit.type === 'bladeHit') {
      expect(pinnedHit.damage).toBe(spec.baseDamage);
    }
    const pinnedAfter = sim.state.enemies.find((e) => e.id === pinnedId)!;
    expect(pinnedAfter.hp).toBe(hpBefore - spec.baseDamage);
  });

  test('same-frame resource break vs spike arrival settles ONLY break, while untouched arrival settles ONLY spike destruction', () => {
    const level = getLevelConfig(1);
    const beltPts = level.belts[0];
    let beltLen = 0;
    for (let i = 1; i < beltPts.length; i += 1) {
      beltLen += Math.hypot(beltPts[i].x - beltPts[i - 1].x, beltPts[i].y - beltPts[i - 1].y);
    }

    // Branch A: Construct the exact critical tick where Egg #1 (24 HP) crosses beltLen AND gets 1-shot by a Tier-2 pet (24 dmg) at Slot 5
    const simBreak = new GameSimulation(1, 5150);
    // Move starter pet to Slot 8 (far from belt so Egg #1 travels untouched)
    expect(simBreak.dispatch({ type: 'drop', petId: simBreak.state.pets[0].id, slotId: 8 })).toBe(true);

    // Advance until Egg #1 spawns and is 12 ticks away from arriving at beltLen (860)
    const tier2Spec = getPetTierSpec(2);
    const spikeAngle = Math.atan2(400 - 345, 510 - 445); // angle from Slot 5 (445,345) to spike (510,400) ≈ 0.702 rad
    const ticksForBladeToReachSpike = Math.round(spikeAngle / (tier2Spec.baseAngularSpeed * SIM_DT));

    let eggId: number | null = null;
    let tier2PetId: number | null = null;
    let criticalTickReached = false;

    for (let t = 0; t < 2000; t += 1) {
      const egg = simBreak.state.resources[0];
      if (egg && eggId === null) {
        expect(egg.kind).toBe('egg');
        expect(egg.hp).toBe(24);
        eggId = egg.id;
      }

      if (egg && egg.id === eggId) {
        const ticksToArrival = (beltLen - egg.distance) / (egg.speed * SIM_DT);

        // Summon & merge a fresh Tier-2 pet right before arrival so its blade (starting at angle=0) sweeps spikeAngle on the exact arrival tick!
        if (tier2PetId === null && ticksToArrival <= ticksForBladeToReachSpike + 1) {
          expect(simBreak.dispatch({ type: 'summon' })).toBe(true); // pet A at Slot 0 (angle=0)
          expect(simBreak.dispatch({ type: 'summon' })).toBe(true); // pet B at Slot 1 (angle=0)
          const petA = simBreak.state.pets[simBreak.state.pets.length - 2];
          const petB = simBreak.state.pets[simBreak.state.pets.length - 1];
          // Merge B onto A -> A becomes Tier-2 (24 dmg, angle=0), park on Slot 7 temporarily (out of reach of belt end)
          expect(simBreak.dispatch({ type: 'drop', petId: petB.id, slotId: petA.slotId! })).toBe(true);
          expect(simBreak.dispatch({ type: 'drop', petId: petA.id, slotId: 7 })).toBe(true);
          tier2PetId = petA.id;
        }

        // Exact critical tick: egg.distance < beltLen AND egg.distance + egg.speed * SIM_DT >= beltLen
        if (tier2PetId !== null && egg.distance < beltLen && egg.distance + egg.speed * SIM_DT >= beltLen) {
          // Move Tier-2 pet onto Slot 5 (445, 345) right before the arrival tick
          expect(simBreak.dispatch({ type: 'drop', petId: tier2PetId, slotId: 5 })).toBe(true);
          const petsBefore = simBreak.state.pets.length;
          simBreak.drainEvents();

          // Single critical tick: egg BOTH reaches beltLen AND gets hit for 24 dmg (broken!)
          simBreak.step(SIM_DT);
          const criticalEvents = simBreak.drainEvents();

          const hatched = criticalEvents.filter((e) => e.type === 'eggHatched' && e.resourceId === eggId);
          const destroyed = criticalEvents.filter((e) => e.type === 'resourceDestroyed' && e.resourceId === eggId);
          expect(hatched.length).toBe(1);
          expect(destroyed.length).toBe(0);
          expect(simBreak.state.pets.length).toBe(petsBefore + 1);
          criticalTickReached = true;
          break;
        }
      }

      simBreak.step(SIM_DT);
      simBreak.drainEvents();
    }
    expect(criticalTickReached).toBe(true);

    // Branch B: Untouched resource arrives at spikes -> settles ONLY resourceDestroyed with zero reward
    const simShred = new GameSimulation(1, 5150);
    expect(simShred.dispatch({ type: 'drop', petId: simShred.state.pets[0].id, slotId: 8 })).toBe(true);
    let shreddedObserved = false;
    let firstResId: number | null = null;

    for (let t = 0; t < 2000; t += 1) {
      if (firstResId === null && simShred.state.resources.length > 0) {
        firstResId = simShred.state.resources[0].id;
      }
      const petsBefore = simShred.state.pets.length;
      const crystalsBefore = simShred.state.crystals;
      simShred.step(SIM_DT);
      const events = simShred.drainEvents();
      const destroyed = events.filter((e) => e.type === 'resourceDestroyed' && e.resourceId === firstResId);
      if (destroyed.length > 0) {
        expect(destroyed.length).toBe(1);
        expect(events.some((e) => (e.type === 'eggHatched' || e.type === 'crystalBroken') && e.resourceId === firstResId)).toBe(false);
        expect(simShred.state.pets.length).toBe(petsBefore);
        expect(simShred.state.crystals).toBe(crystalsBefore);
        shreddedObserved = true;
        break;
      }
    }
    expect(shreddedObserved).toBe(true);
  });
});

describe('Drag, Swap, Bench Overflow, Merge, and High-Tier Evolution', () => {
  test('full-board egg hatch goes to bench, bench placement, diff-tier swap, invalid drop, same-tier merge', () => {
    const sim = new GameSimulation(1, 9001);
    const level = getLevelConfig(1);

    // Invalid drops do not mutate state
    const beforeInvalid = snapshot(sim);
    expect(sim.dispatch({ type: 'drop', petId: 9999, slotId: 1 })).toBe(false);
    expect(sim.dispatch({ type: 'drop', petId: sim.state.pets[0].id, slotId: -1 })).toBe(false);
    expect(sim.dispatch({ type: 'drop', petId: sim.state.pets[0].id, slotId: 99 })).toBe(false);
    expect(sim.dispatch({ type: 'drop', petId: sim.state.pets[0].id, slotId: 0 })).toBe(false);
    expect(snapshot(sim)).toBe(beforeInvalid);

    // Fill all 9 board slots ONLY (stop summoning once board is full)
    for (let t = 0; t < 4000 && sim.state.pets.length < level.slots.length; t += 1) {
      if (sim.state.crystals >= sim.state.summonCost) {
        sim.dispatch({ type: 'summon' });
      }
      sim.step(SIM_DT);
      sim.drainEvents();
    }
    expect(sim.state.pets.length).toBe(level.slots.length);
    expect(sim.state.pets.every((p) => p.slotId !== null)).toBe(true);

    // With board full and NO further summon calls, verify eggHatched puts the new pet onto bench (slotId === null)
    let hatchedBenchPetId: number | null = null;
    for (let t = 0; t < 3000; t += 1) {
      sim.step(SIM_DT);
      for (const ev of sim.drainEvents()) {
        if (ev.type === 'eggHatched') {
          expect(ev.slotId).toBeNull();
          hatchedBenchPetId = ev.petId;
          break;
        }
      }
      if (hatchedBenchPetId !== null) break;
    }
    expect(hatchedBenchPetId).not.toBeNull();
    const hatchedPet = sim.state.pets.find((p) => p.id === hatchedBenchPetId)!;
    expect(hatchedPet.slotId).toBeNull();
    const totalPetsBeforeMerge = sim.state.pets.length;
    expect(totalPetsBeforeMerge).toBe(level.slots.length + 1);

    // Same-tier merge: merge two tier-1 pets on board -> tier 2, pet count drops by 1
    const tier1Board = sim.state.pets.filter((p) => p.tier === 1 && p.slotId !== null);
    expect(tier1Board.length).toBeGreaterThanOrEqual(2);
    const [srcMerge, dstMerge] = tier1Board;
    const vacatedSlot = srcMerge.slotId!;
    const mergedSlot = dstMerge.slotId!;

    expect(sim.dispatch({ type: 'drop', petId: srcMerge.id, slotId: mergedSlot })).toBe(true);
    expect(sim.state.pets.length).toBe(totalPetsBeforeMerge - 1);
    const upgradedPet = sim.state.pets.find((p) => p.id === dstMerge.id)!;
    expect(upgradedPet.tier).toBe(2);
    expect(upgradedPet.slotId).toBe(mergedSlot);

    // Bench placement of the exact egg-hatched pet into the newly vacated slot
    expect(sim.dispatch({ type: 'drop', petId: hatchedBenchPetId!, slotId: vacatedSlot })).toBe(true);
    expect(sim.state.pets.find((p) => p.id === hatchedBenchPetId)!.slotId).toBe(vacatedSlot);

    // Different-tier swap: swap tier-2 upgradedPet with tier-1 hatchedPet
    const petCountBeforeSwap = sim.state.pets.length;
    expect(sim.dispatch({ type: 'drop', petId: upgradedPet.id, slotId: vacatedSlot })).toBe(true);
    expect(sim.state.pets.length).toBe(petCountBeforeSwap);
    expect(sim.state.pets.find((p) => p.id === upgradedPet.id)!.slotId).toBe(vacatedSlot);
    expect(sim.state.pets.find((p) => p.id === hatchedBenchPetId)!.slotId).toBe(mergedSlot);
  });

  test('first 4+4 evolution consumes exactly 16 base pets in normal Level 1 play, freezes during modal, and enforces exact probability boundaries & outcomes', () => {
    // Direct test of the exact probability function & threshold boundaries (threshold - eps / === threshold / threshold + eps)
    const expectedChances = [0.75, 0.65, 0.55, 0.5, 0.5];
    const eps = 1e-6;
    expectedChances.forEach((threshold, n) => {
      expect(getMutationChance(n)).toBe(threshold);
      expect(isMutationSuccess(threshold - eps, n)).toBe(true);
      expect(isMutationSuccess(threshold, n)).toBe(false);
      expect(isMutationSuccess(threshold + eps, n)).toBe(false);
    });

    // Normal Level 1 replay tracking exact base-pet lineage weights (tier-1 = 1, merge sums weights)
    const sim = new GameSimulation(1, 202612);
    const level = getLevelConfig(1);
    const lineageWeights = new Map<number, number>([[sim.state.pets[0].id, 1]]);

    for (let t = 0; t < 14000; t += 1) {
      if (sim.state.pendingEvolution !== null || sim.state.phase === 'won' || sim.state.phase === 'lost') {
        break;
      }

      if (t % 15 === 0 && sim.state.phase === 'running') {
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
        const tiers = [...byTier.keys()].sort((a, b) => b - a);
        for (const tier of tiers) {
          const group = byTier.get(tier)!;
          if (group.length < 2) continue;
          const onBoard = group.filter((p) => p.slotId !== null).sort((a, b) => a.slotId! - b.slotId!);
          const onBench = group.filter((p) => p.slotId === null);
          if (onBoard.length === 0) continue;
          const target = onBoard[0];
          const source = onBench.length > 0 ? onBench[0] : onBoard[onBoard.length - 1];
          if (source.id !== target.id && target.slotId !== null) {
            const srcWeight = lineageWeights.get(source.id)!;
            const dstWeight = lineageWeights.get(target.id)!;
            sim.dispatch({ type: 'drop', petId: source.id, slotId: target.slotId });
            if (sim.state.pendingEvolution !== null) {
              break;
            }
            lineageWeights.set(target.id, srcWeight + dstWeight);
            lineageWeights.delete(source.id);
            break;
          }
        }

        if (sim.state.phase === 'running' && sim.state.crystals >= sim.state.summonCost) {
          sim.dispatch({ type: 'summon' });
        }
      }

      sim.step(SIM_DT);
      for (const ev of sim.drainEvents()) {
        if (ev.type === 'petSummoned' || ev.type === 'eggHatched') {
          lineageWeights.set(ev.petId, 1);
        }
      }
    }

    expect(sim.state.phase).toBe('evolving');
    expect(sim.state.pendingEvolution).not.toBeNull();
    const pending = sim.state.pendingEvolution!;
    expect(pending.tier).toBe(4);
    expect(pending.mutationChance).toBe(0.75);
    // Exact accounting: each T4 material is composed of exactly 8 tier-1 pets -> 8 + 8 = 16
    expect(lineageWeights.get(pending.sourcePetId)).toBe(8);
    expect(lineageWeights.get(pending.targetPetId)).toBe(8);
    expect(lineageWeights.get(pending.sourcePetId)! + lineageWeights.get(pending.targetPetId)!).toBe(16);

    // Stepping 600 ticks while in evolving phase keeps state completely frozen
    const evolvingFrozen = snapshot(sim);
    for (let i = 0; i < 600; i += 1) {
      sim.step(SIM_DT);
    }
    expect(snapshot(sim)).toBe(evolvingFrozen);

    // Safe evolution always produces tier 5 with attackMultiplier === 1 and resolves only once
    const petCountBefore = sim.state.pets.length;
    const evoSlot = pending.slotId;
    expect(sim.dispatch({ type: 'evolve', choice: 'safe' })).toBe(true);
    expect(sim.state.phase).toBe('running');
    expect(sim.state.pendingEvolution).toBeNull();
    expect(sim.state.evolutionCount).toBe(1);
    expect(sim.state.pets.length).toBe(petCountBefore - 1);
    const safePet = sim.state.pets.find((p) => p.slotId === evoSlot)!;
    expect(safePet.tier).toBe(5);
    expect(safePet.attackMultiplier).toBe(1);

    // Duplicate evolve click is rejected without changing state
    const afterSafe = snapshot(sim);
    expect(sim.dispatch({ type: 'evolve', choice: 'safe' })).toBe(false);
    expect(sim.dispatch({ type: 'evolve', choice: 'mutation' })).toBe(false);
    expect(snapshot(sim)).toBe(afterSafe);

    // Verify mutation success (tier 5, 1.5x attack) AND mutation failure (tier 3 + BASE_SUMMON_COST refund)
    let observedSuccess = false;
    let observedFailure = false;
    for (let seed = 100; seed < 140 && (!observedSuccess || !observedFailure); seed += 1) {
      const run = runPlaythrough(1, seed, {
        stopAtEvolution: true,
        preferHighMerge: true,
        maxTicks: 14000,
      });
      if (!run.evolutionTriggered || !run.sim.state.pendingEvolution) continue;
      const crystalsBefore = run.sim.state.crystals;
      const slotId = run.sim.state.pendingEvolution.slotId;
      expect(run.sim.dispatch({ type: 'evolve', choice: 'mutation' })).toBe(true);
      const ev = run.sim.drainEvents().find((e) => e.type === 'evolutionResolved');
      expect(ev).toBeDefined();
      const resultPet = run.sim.state.pets.find((p) => p.slotId === slotId)!;

      if (ev && ev.type === 'evolutionResolved' && ev.outcome === 'mutation_success') {
        expect(resultPet.tier).toBe(5);
        expect(resultPet.attackMultiplier).toBe(1.5);
        expect(run.sim.state.crystals).toBe(crystalsBefore);
        observedSuccess = true;
      } else if (ev && ev.type === 'evolutionResolved' && ev.outcome === 'mutation_fail') {
        expect(resultPet.tier).toBe(3);
        expect(resultPet.attackMultiplier).toBe(1);
        expect(run.sim.state.crystals).toBe(crystalsBefore + BASE_SUMMON_COST);
        observedFailure = true;
      }
    }
    expect(observedSuccess).toBe(true);
    expect(observedFailure).toBe(true);

    // New game resets evolutionCount to 0 (mutationChance back to 0.75)
    const fresh = new GameSimulation(1, 202612);
    expect(fresh.state.evolutionCount).toBe(0);
    expect(getMutationChance(fresh.state.evolutionCount)).toBe(0.75);
  });

  test('consecutive 5 evolutions in real simulation follow exact 75% -> 65% -> 55% -> 50% -> 50% ladder', () => {
    const sim = new GameSimulation(3, 777123);
    // Prioritize outer slots covering BOTH Belt 1 (0, 1, 6, 7) and Belt 2 (2, 3, 4, 5) to maximize egg/crystal harvest
    const beltPrioritySlots = [0, 2, 4, 6, 1, 3, 5, 7, 8, 9];
    const observedChances: number[] = [];

    for (let t = 0; t < 26000 && observedChances.length < 5; t += 1) {
      if (sim.state.phase === 'won' || sim.state.phase === 'lost') break;

      if (sim.state.pendingEvolution !== null) {
        observedChances.push(sim.state.pendingEvolution.mutationChance);
        // Alternate safe and mutation to verify BOTH increment evolutionCount
        const choice = observedChances.length % 2 === 1 ? 'safe' : 'mutation';
        expect(sim.dispatch({ type: 'evolve', choice })).toBe(true);
        expect(sim.state.evolutionCount).toBe(observedChances.length);
      }

      if (t % 8 === 0 && sim.state.phase === 'running') {
        const occupied = new Set(
          sim.state.pets.filter((p) => p.slotId !== null).map((p) => p.slotId as number),
        );
        for (const pet of [...sim.state.pets]) {
          if (pet.slotId === null) {
            for (const s of beltPrioritySlots) {
              if (!occupied.has(s) && sim.dispatch({ type: 'drop', petId: pet.id, slotId: s })) {
                occupied.add(s);
                break;
              }
            }
          }
        }
        // Keep at least 4 outer-belt harvesters on board, merge highest matching tiers first (including 4+4, 5+5)
        const byTier = new Map<number, Pet[]>();
        for (const p of sim.state.pets) {
          const list = byTier.get(p.tier) ?? [];
          list.push(p);
          byTier.set(p.tier, list);
        }
        const tiers = [...byTier.keys()].sort((a, b) => b - a);
        const boardCount = sim.state.pets.filter((p) => p.slotId !== null).length;
        for (const tier of tiers) {
          const group = byTier.get(tier)!;
          if (group.length < 2) continue;
          const onBoard = group.filter((p) => p.slotId !== null).sort((a, b) => a.slotId! - b.slotId!);
          const onBench = group.filter((p) => p.slotId === null);
          if (onBoard.length === 0) continue;
          if (tier === 1 && onBench.length === 0 && boardCount <= 4) continue;
          const target = onBoard[0];
          const source = onBench.length > 0 ? onBench[0] : onBoard[onBoard.length - 1];
          if (source.id !== target.id && target.slotId !== null) {
            sim.dispatch({ type: 'drop', petId: source.id, slotId: target.slotId });
            break;
          }
        }
        if (
          sim.state.phase === 'running' &&
          sim.state.upgrades.rotation < 2 &&
          sim.state.pets.length >= 4 &&
          sim.state.crystals >= sim.state.rotationUpgradeCost
        ) {
          sim.dispatch({ type: 'upgrade', stat: 'rotation' });
        } else if (sim.state.phase === 'running' && sim.state.crystals >= sim.state.summonCost) {
          sim.dispatch({ type: 'summon' });
        }
      }

      sim.step(SIM_DT);
      sim.drainEvents();
    }

    expect(observedChances).toEqual([0.75, 0.65, 0.55, 0.5, 0.5]);
  });
});

describe('Economy Exactness, Cooldowns, and Independent Track Skills', () => {
  test('exact crystal balance succeeds, 1-short fails without deducting, cooldown rejects even with ample crystals, and freeze/beltStop stay independent', () => {
    const sim = new GameSimulation(1, 3030);
    // Starting crystals on Level 1 = 45. Summon costs 15 -> 30 remaining.
    expect(sim.dispatch({ type: 'summon' })).toBe(true);
    expect(sim.state.crystals).toBe(30);

    // Freeze costs exactly 30 -> succeeds with exact balance, leaving 0
    expect(sim.dispatch({ type: 'cast', skill: 'freeze' })).toBe(true);
    expect(sim.state.crystals).toBe(0);
    expect(sim.state.cooldowns.freeze).toBe(SKILL_SPECS.freeze.cooldown);

    // Verify freeze stops enemies while conveyor belt continues moving & spawning!
    for (let t = 0; t < 120; t += 1) sim.step(SIM_DT);
    expect(sim.state.activeEffects.freezeRemaining).toBeGreaterThan(0);
    expect(sim.state.enemies.length).toBeGreaterThan(0);
    for (const enemy of sim.state.enemies) {
      expect(enemy.distance).toBe(0);
    }
    expect(sim.state.resources.length).toBeGreaterThan(0);
    expect(sim.state.resources[0].distance).toBeGreaterThan(0);

    // Step past freeze expiration (another 180 ticks = 3s -> total 5s > 4.5s) -> enemies resume moving
    for (let t = 0; t < 180; t += 1) sim.step(SIM_DT);
    expect(sim.state.activeEffects.freezeRemaining).toBe(0);
    expect(sim.state.enemies.some((e) => e.distance > 0)).toBe(true);

    // Independent cooldown rejection test with SUFFICIENT crystals (Level 3 starts with 65 crystals)
    const simCd = new GameSimulation(3, 3035);
    expect(simCd.state.crystals).toBe(65);
    expect(simCd.dispatch({ type: 'cast', skill: 'freeze' })).toBe(true);
    // 65 - 30 = 35 crystals left >= 30 cost! Second cast MUST be rejected purely by cooldown without deducting!
    expect(simCd.state.crystals).toBe(35);
    expect(simCd.state.crystals).toBeGreaterThanOrEqual(SKILL_SPECS.freeze.cost);
    expect(simCd.dispatch({ type: 'cast', skill: 'freeze' })).toBe(false);
    expect(simCd.state.crystals).toBe(35);
    expect(simCd.state.cooldowns.freeze).toBe(SKILL_SPECS.freeze.cooldown);

    // Check beltStop: cooldown rejection with sufficient crystals + freezes ONLY belt while enemies keep moving
    const simBelt = new GameSimulation(3, 4040);
    for (let t = 0; t < 120; t += 1) simBelt.step(SIM_DT);
    expect(simBelt.state.enemies.length).toBeGreaterThan(0);
    expect(simBelt.state.resources.length).toBeGreaterThan(0);
    const enemyDistBefore = simBelt.state.enemies[0].distance;
    const resDistBefore = simBelt.state.resources[0].distance;
    const resCountBefore = simBelt.state.resources.length;

    expect(simBelt.dispatch({ type: 'cast', skill: 'beltStop' })).toBe(true);
    const crystalsAfterBeltStop = simBelt.state.crystals;
    // Explicitly ensure balance is sufficient for a second beltStop (40 >= 25), proving rejection is strictly cooldown
    expect(crystalsAfterBeltStop).toBeGreaterThanOrEqual(SKILL_SPECS.beltStop.cost);
    expect(simBelt.dispatch({ type: 'cast', skill: 'beltStop' })).toBe(false);
    expect(simBelt.state.crystals).toBe(crystalsAfterBeltStop);

    // Advance 240 ticks (4.0s, within 5.0s beltStop; exceeds beltSpawnInterval!)
    for (let t = 0; t < 240; t += 1) simBelt.step(SIM_DT);
    expect(simBelt.state.activeEffects.beltStopRemaining).toBeGreaterThan(0);
    expect(simBelt.state.resources[0].distance).toBe(resDistBefore);
    expect(simBelt.state.resources.length).toBe(resCountBefore);
    const movedOrKilled =
      simBelt.state.kills > 0 || simBelt.state.enemies.some((e) => e.distance > enemyDistBefore);
    expect(movedOrKilled).toBe(true);

    // Exact 1-crystal-short boundary: Level 1 starting 45 - attack upgrade (25) = 20 -> +7 +7 = 34 (1 short of meteor 35)
    const simEdge = new GameSimulation(1, 5050);
    expect(simEdge.dispatch({ type: 'upgrade', stat: 'attack' })).toBe(true);
    let hit34 = false;
    for (let t = 0; t < 1800; t += 1) {
      simEdge.step(SIM_DT);
      if (simEdge.state.crystals === SKILL_SPECS.meteor.cost - 1) {
        hit34 = true;
        expect(simEdge.dispatch({ type: 'cast', skill: 'meteor' })).toBe(false);
        expect(simEdge.state.crystals).toBe(SKILL_SPECS.meteor.cost - 1);
        expect(simEdge.state.cooldowns.meteor).toBe(0);
        break;
      }
    }
    expect(hit34).toBe(true);
  });

  test('freeze ends on exact tick 270 and resumes on tick 271; beltStop ends on exact tick 300 and resumes movement & belt spawn on tick 301', () => {
    // Freeze: 4.5s = 270 ticks at SIM_DT = 1/60
    const simFreeze = new GameSimulation(3, 6060);
    // Park starter pet at Slot 8 (far from spiral entrance) so enemies survive cleanly
    expect(simFreeze.dispatch({ type: 'drop', petId: simFreeze.state.pets[0].id, slotId: 8 })).toBe(true);
    for (let t = 0; t < 120; t += 1) simFreeze.step(SIM_DT);
    expect(simFreeze.state.enemies.length).toBeGreaterThan(0);

    const targetEnemyId = simFreeze.state.enemies[0].id;
    const distBeforeFreeze = simFreeze.state.enemies[0].distance;
    expect(simFreeze.dispatch({ type: 'cast', skill: 'freeze' })).toBe(true);

    for (let t = 1; t <= 270; t += 1) {
      simFreeze.step(SIM_DT);
      const enemy = simFreeze.state.enemies.find((e) => e.id === targetEnemyId)!;
      expect(enemy.distance).toBe(distBeforeFreeze);
    }
    expect(simFreeze.state.activeEffects.freezeRemaining).toBe(0);

    // Tick 271: enemy MUST move immediately with zero 1-tick float-residual delay
    simFreeze.step(SIM_DT);
    expect(simFreeze.state.enemies.find((e) => e.id === targetEnemyId)!.distance).toBeGreaterThan(
      distBeforeFreeze,
    );

    // BeltStop: 5.0s = 300 ticks at SIM_DT = 1/60
    const simBelt = new GameSimulation(1, 6061);
    expect(simBelt.dispatch({ type: 'drop', petId: simBelt.state.pets[0].id, slotId: 8 })).toBe(true);
    for (let t = 0; t < 80; t += 1) simBelt.step(SIM_DT);
    expect(simBelt.state.resources.length).toBe(1);

    const resId = simBelt.state.resources[0].id;
    const resDistBefore = simBelt.state.resources[0].distance;
    expect(simBelt.dispatch({ type: 'cast', skill: 'beltStop' })).toBe(true);

    for (let t = 1; t <= 300; t += 1) {
      simBelt.step(SIM_DT);
      const res = simBelt.state.resources.find((r) => r.id === resId)!;
      expect(res.distance).toBe(resDistBefore);
      expect(simBelt.state.resources.length).toBe(1);
    }
    expect(simBelt.state.activeEffects.beltStopRemaining).toBe(0);

    // Tick 301: resource MUST move immediately and belt spawner MUST resume advancing
    simBelt.step(SIM_DT);
    expect(simBelt.state.resources.find((r) => r.id === resId)!.distance).toBeGreaterThan(resDistBefore);

    // Within one beltSpawnInterval (3.1s = 186 ticks) after tick 301, next belt item spawns
    let spawnedSecond = false;
    for (let t = 0; t < 186; t += 1) {
      simBelt.step(SIM_DT);
      if (simBelt.state.resources.length >= 2) {
        spawnedSecond = true;
        break;
      }
    }
    expect(spawnedSecond).toBe(true);
  });

  test('meteor rejects bench, out-of-bounds, and non-finite coordinates without deducting crystals or starting cooldown', () => {
    const sim = new GameSimulation(1, 7070);
    expect(sim.state.crystals).toBe(45);
    const before = snapshot(sim);

    const invalidTargets = [
      { x: 300, y: 788 }, // bench area
      { x: -180, y: 200 }, // left out of bounds
      { x: 640, y: 200 }, // right out of bounds
      { x: 300, y: -12 }, // top out of bounds
      { x: Number.NaN, y: 0 },
      { x: 300, y: Number.POSITIVE_INFINITY },
    ];

    for (const target of invalidTargets) {
      expect(sim.dispatch({ type: 'cast', skill: 'meteor', target })).toBe(false);
    }
    expect(snapshot(sim)).toBe(before);
    expect(sim.state.crystals).toBe(45);
    expect(sim.state.cooldowns.meteor).toBe(0);

    // Valid playfield coordinate succeeds
    expect(sim.dispatch({ type: 'cast', skill: 'meteor', target: { x: 300, y: 300 } })).toBe(true);
    expect(sim.state.crystals).toBe(45 - SKILL_SPECS.meteor.cost);
    expect(sim.state.cooldowns.meteor).toBe(SKILL_SPECS.meteor.cooldown);
  });
});

describe('All Three Levels, Boss Uniqueness, Defeat, and Star Thresholds', () => {
  test('Boss never spawns while any normal-wave enemy remains alive, and spawns once the last normal enemy is settled', () => {
    // Repro: Level 1 seed 202601 — park pets away during Wave 8 so normal enemies linger past restAfter,
    // verify Boss does NOT spawn while stragglers remain, then eliminate them and verify Boss spawns cleanly.
    const sim = new GameSimulation(1, 202601);
    const level = getLevelConfig(1);
    let sawWave8WithLingeringEnemies = false;
    let lingeredTicksAfterWave8 = 0;
    let bossSpawnObservedCleanly = false;

    for (let t = 0; t < 24000; t += 1) {
      if (sim.state.phase === 'won' || sim.state.phase === 'lost') break;

      if (sim.state.pendingEvolution !== null) {
        sim.dispatch({ type: 'evolve', choice: 'safe' });
      }

      // Build strong defense through waves 1..7, then briefly freeze/hold back on Wave 8 to ensure stragglers linger
      if (t % 15 === 0 && sim.state.phase === 'running' && sim.state.wave < 8) {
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
          if (onBench.length === 0 && tier === 1 && onBoard.length <= 3) continue;
          const target = onBoard[0];
          const source = onBench.length > 0 ? onBench[0] : onBoard[onBoard.length - 1];
          if (source.id !== target.id && target.slotId !== null) {
            sim.dispatch({ type: 'drop', petId: source.id, slotId: target.slotId });
            break;
          }
        }
        if (sim.state.phase === 'running' && sim.state.crystals >= sim.state.summonCost) {
          sim.dispatch({ type: 'summon' });
        }
      }

      // On Wave 8, cast freeze once enemies appear so normal enemies stay alive well past wave restAfter (4.5s)
      if (
        sim.state.wave === 8 &&
        !sim.state.bossSpawned &&
        sim.state.enemies.length >= 3 &&
        sim.state.cooldowns.freeze === 0 &&
        sim.state.crystals >= SKILL_SPECS.freeze.cost
      ) {
        sim.dispatch({ type: 'cast', skill: 'freeze' });
      }

      const normalEnemiesBeforeStep = sim.state.enemies.filter((e) => e.kind !== 'boss').length;
      sim.step(SIM_DT);
      const events = sim.drainEvents();

      if (sim.state.wave === 8 && !sim.state.bossSpawned && sim.state.enemies.length > 0) {
        lingeredTicksAfterWave8 += 1;
        if (lingeredTicksAfterWave8 >= 300) {
          sawWave8WithLingeringEnemies = true;
        }
      }

      if (events.some((e) => e.type === 'bossSpawned')) {
        // At the exact tick Boss spawns, ZERO normal-wave enemies may still be alive
        expect(normalEnemiesBeforeStep).toBe(0);
        const aliveNormal = sim.state.enemies.filter((e) => e.kind !== 'boss');
        expect(aliveNormal.length).toBe(0);
        expect(sim.state.enemies.some((e) => e.kind === 'boss')).toBe(true);
        bossSpawnObservedCleanly = true;
        break;
      }
    }

    expect(sawWave8WithLingeringEnemies).toBe(true);
    expect(bossSpawnObservedCleanly).toBe(true);
  });

  test('killing the Boss with meteor settles victory immediately during dispatch and rejects subsequent pause', () => {
    const sim = new GameSimulation(1, 202601);
    const level = getLevelConfig(1);
    let killedBossWithMeteor = false;

    for (let t = 0; t < 24000; t += 1) {
      if (sim.state.phase === 'won' || sim.state.phase === 'lost') break;

      if (sim.state.pendingEvolution !== null) {
        sim.dispatch({ type: 'evolve', choice: 'safe' });
      }

      // Check if Boss is the sole enemy and within 1-shot meteor range -> finish with meteor!
      const boss = sim.state.enemies.find((e) => e.kind === 'boss');
      const meteorDamage = Math.round((SKILL_SPECS.meteor.baseDamage ?? 110) * (1 + 0.22 * sim.state.upgrades.attack));
      if (
        boss &&
        sim.state.enemies.length === 1 &&
        boss.hp <= meteorDamage &&
        sim.state.cooldowns.meteor === 0 &&
        sim.state.crystals >= SKILL_SPECS.meteor.cost
      ) {
        sim.drainEvents();
        expect(sim.dispatch({ type: 'cast', skill: 'meteor', target: { x: boss.x, y: boss.y } })).toBe(true);

        // Victory MUST be settled IMMEDIATELY without waiting for another step()!
        const readPhase = (): Phase => sim.state.phase;
        expect(readPhase()).toBe('won');
        expect(sim.state.bossDefeated).toBe(true);
        expect(sim.state.enemies.length).toBe(0);
        expect(sim.state.stars).toBeGreaterThanOrEqual(1);
        const winEvents = sim.drainEvents().filter((e) => e.type === 'gameWon');
        expect(winEvents.length).toBe(1);

        // Subsequent pause command MUST be rejected, and extra step() emits no duplicate gameWon
        expect(sim.dispatch({ type: 'pause' })).toBe(false);
        expect(readPhase()).toBe('won');
        sim.step(SIM_DT);
        expect(sim.drainEvents().filter((e) => e.type === 'gameWon').length).toBe(0);

        killedBossWithMeteor = true;
        break;
      }

      // Normal defense (keeping >= 35 crystals in reserve once Boss spawns so meteor is ready)
      if (t % 15 === 0 && sim.state.phase === 'running') {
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
          if (onBench.length === 0 && tier === 1 && onBoard.length <= 3) continue;
          const target = onBoard[0];
          const source = onBench.length > 0 ? onBench[0] : onBoard[onBoard.length - 1];
          if (source.id !== target.id && target.slotId !== null) {
            sim.dispatch({ type: 'drop', petId: source.id, slotId: target.slotId });
            break;
          }
        }
        const reserve = sim.state.wave >= 7 ? SKILL_SPECS.meteor.cost : 0;
        if (sim.state.phase === 'running' && sim.state.crystals >= sim.state.summonCost + reserve) {
          sim.dispatch({ type: 'summon' });
        } else if (
          sim.state.phase === 'running' &&
          sim.state.upgrades.attack < 4 &&
          sim.state.crystals >= sim.state.attackUpgradeCost + reserve
        ) {
          sim.dispatch({ type: 'upgrade', stat: 'attack' });
        }
      }

      sim.step(SIM_DT);
      sim.drainEvents();
    }

    expect(killedBossWithMeteor).toBe(true);
  });
  test('Level 1, 2, and 3 have 8/10/12 waves, unique Boss spawn, and are beatable via real commands', () => {
    const expectedWaves: Record<LevelId, number> = { 1: 8, 2: 10, 3: 12 };

    for (const levelId of [1, 2, 3] as LevelId[]) {
      const cfg = getLevelConfig(levelId);
      expect(cfg.waves.length).toBe(expectedWaves[levelId]);

      const { sim, events } = runPlaythrough(levelId, 202600 + levelId, {
        evolutionStrategy: 'safe',
        maxTicks: 24000,
      });

      expect(sim.state.phase).toBe('won');
      expect(sim.state.wave).toBe(expectedWaves[levelId]);
      expect(sim.state.bossSpawned).toBe(true);
      expect(sim.state.bossDefeated).toBe(true);
      expect(sim.state.baseHp).toBeGreaterThan(0);
      expect(sim.state.stars).toBeGreaterThanOrEqual(1);

      const bossSpawns = events.filter((e) => e.type === 'bossSpawned');
      expect(bossSpawns.length).toBe(1);
    }
  });

  test('leaking enemies deducts base HP and causes defeat at 0 HP', () => {
    const sim = new GameSimulation(1, 8080);
    // Park initial pet in slot 8 (near base) and never summon/upgrade -> eventually overwhelmed and defeated
    sim.dispatch({ type: 'drop', petId: sim.state.pets[0].id, slotId: 8 });

    let baseHitCount = 0;
    for (let t = 0; t < 16000; t += 1) {
      sim.step(SIM_DT);
      for (const ev of sim.drainEvents()) {
        if (ev.type === 'baseHit') baseHitCount += 1;
      }
      if (sim.state.phase === 'lost') break;
    }

    expect(baseHitCount).toBeGreaterThan(0);
    expect(sim.state.phase).toBe('lost');
    expect(sim.state.baseHp).toBe(0);
    expect(sim.state.stars).toBe(0);
  });

  test('star thresholds accurately reflect full HP (3★), >= half HP (2★), and < half HP (1★)', () => {
    // 3 stars: strong immediate defense -> full HP
    const run3 = runPlaythrough(1, 202601, { evolutionStrategy: 'safe', maxTicks: 20000 });
    expect(run3.sim.state.phase).toBe('won');
    expect(run3.sim.state.baseHp).toBe(run3.sim.state.maxBaseHp);
    expect(run3.sim.state.stars).toBe(3);

    // Search deterministic delay ticks to observe genuine 2-star (10..19 HP) and 1-star (1..9 HP) wins
    let got2Stars = false;
    let got1Star = false;
    for (let delay = 1800; delay <= 6000 && (!got2Stars || !got1Star); delay += 300) {
      const run = runPlaythrough(1, 202601, {
        evolutionStrategy: 'safe',
        delayDefenseTicks: delay,
        maxTicks: 22000,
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
