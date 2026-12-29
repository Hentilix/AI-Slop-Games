import { describe, expect, test } from 'bun:test';
import { LEVELS } from './levels.ts';
import {
  createSim,
  FIXED_DT,
  getCounts,
  getHintPinId,
  pullPin,
  stepSim,
} from './sim.ts';

function runSteps(sim: ReturnType<typeof createSim>, seconds: number): void {
  const frames = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < frames; i++) {
    stepSim(sim, FIXED_DT);
  }
}

describe('Dungeon Pin Pull — Core Physics Mechanics', () => {
  test('pin pull transitions closed -> pulling -> removed smoothly', () => {
    const sim = createSim(1);
    const p1 = sim.pins.find((p) => p.id === 'p1')!;
    expect(p1.state).toBe('closed');
    expect(pullPin(sim, 'p1')).toBe(true);
    expect(p1.state).toBe('pulling');
    expect(pullPin(sim, 'p1')).toBe(false); // cannot pull twice

    runSteps(sim, 0.4);
    expect(p1.state).toBe('removed');
    expect(p1.pullProgress).toBe(1);
  });

  test('wrong pin in Level 1 drops lava onto hero and causes defeat', () => {
    const sim = createSim(1);
    expect(pullPin(sim, 'p2')).toBe(true);
    runSteps(sim, 3.0);
    expect(sim.status).toBe('defeat');
    expect(sim.failReason).toBe('hero_burned');
    expect(sim.hero.alive).toBe(false);
  });

  test('lava + water converts all lava into safe obsidian with steam FX', () => {
    const sim = createSim(2);
    const before = getCounts(sim);
    expect(before.lava).toBeGreaterThan(0);
    expect(before.water).toBeGreaterThan(0);
    expect(before.obsidian).toBe(0);

    pullPin(sim, 'p1');
    runSteps(sim, 2.2);

    const after = getCounts(sim);
    expect(after.lava).toBe(0);
    expect(after.obsidian).toBeGreaterThanOrEqual(before.lava);
    expect(sim.status).toBe('playing');
  });

  test('dropping gold into uncooled lava in Level 2 melts gold -> defeat', () => {
    const sim = createSim(2);
    pullPin(sim, 'p3');
    runSteps(sim, 2.5);
    expect(sim.status).toBe('defeat');
    expect(sim.failReason).toBe('gold_melted');
  });

  test('lava kills goblin in Level 3 while keeping hero safe', () => {
    const sim = createSim(3);
    expect(getCounts(sim).aliveGoblins).toBe(1);
    pullPin(sim, 'p1');
    runSteps(sim, 2.5);
    expect(getCounts(sim).aliveGoblins).toBe(0);
    expect(sim.hero.alive).toBe(true);
    expect(sim.status).toBe('playing');
  });

  test('rolling boulder crushes goblin in Level 4; pulling bridge early crushes hero', () => {
    // Correct boulder crush
    const simOk = createSim(4);
    pullPin(simOk, 'p1');
    runSteps(simOk, 2.8);
    expect(getCounts(simOk).aliveGoblins).toBe(0);
    expect(simOk.hero.alive).toBe(true);

    // Wrong sequence: pull bridge first -> boulder crushes hero
    const simBad = createSim(4);
    pullPin(simBad, 'p2');
    runSteps(simBad, 0.4);
    pullPin(simBad, 'p1');
    runSteps(simBad, 2.8);
    expect(simBad.status).toBe('defeat');
    expect(simBad.failReason).toBe('hero_crushed');
    expect(simBad.hero.alive).toBe(false);
  });

  test('hint system returns the next unpulled pin in solution order', () => {
    const sim = createSim(6);
    expect(getHintPinId(sim)).toBe('p1');
    pullPin(sim, 'p1');
    expect(getHintPinId(sim)).toBe('p2');
    pullPin(sim, 'p2');
    expect(getHintPinId(sim)).toBe('p3');
  });
});

describe('Dungeon Pin Pull — End-to-End Solution Verification (All 8 Levels)', () => {
  for (const level of LEVELS) {
    test(`Level ${level.id} (${level.subtitle}) reaches victory deterministically`, () => {
      const sim = createSim(level.id);
      // Let particles settle slightly at start
      runSteps(sim, 0.35);
      expect(sim.status).toBe('playing');

      for (const pinId of level.solution) {
        const pulled = pullPin(sim, pinId);
        expect(pulled).toBe(true);
        // Wait enough time for liquids/boulders/reactions to complete before next pin
        runSteps(sim, 2.2);
        if (sim.status === 'victory') break;
        expect(sim.status).toBe('playing');
      }

      if (sim.status === 'playing') {
        runSteps(sim, 3.0);
      }

      expect(sim.status).toBe('victory');
      expect(sim.hero.alive).toBe(true);
      expect(getCounts(sim).aliveGoblins).toBe(0);
      expect(sim.goldCollected).toBeGreaterThanOrEqual(sim.requiredGold);
    });
  }
});
