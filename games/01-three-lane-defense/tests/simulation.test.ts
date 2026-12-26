import { describe, expect, test } from 'bun:test';
import {
  DEFENSE_LINE_Z,
  INITIAL_DEFENSE_HP,
  LEFT_LANE_CENTER_X,
  MAX_VISUAL_SQUAD_UNITS,
  PLAYER_Z,
  RIGHT_LANE_CENTER_X,
  SIM_DT,
} from '../src/config/constants';
import { MAX_WEAPON_TIER, WEAPONS } from '../src/config/weapons';
import { TOTAL_CAMPAIGN_WAVES } from '../src/config/waves';
import { GameSimulation } from '../src/sim/simulation';

function stepSeconds(sim: GameSimulation, seconds: number): void {
  const ticks = Math.round(seconds / SIM_DT);
  for (let i = 0; i < ticks; i++) {
    sim.step(SIM_DT);
  }
}

describe('Three-Lane Defense Simulation', () => {
  test('starts cleanly and catches left-lane +1 tiles directly on contact', () => {
    const sim = new GameSimulation(42);
    sim.startGame();
    expect(sim.state.phase).toBe('playing');
    expect(sim.state.squadCount).toBe(1);

    // Move squad into left lane to catch incoming starter +1 tiles
    sim.setTargetX(LEFT_LANE_CENTER_X);
    stepSeconds(sim, 3.0);

    expect(sim.state.squadCount).toBeGreaterThan(2);
    expect(sim.state.stats.peakSquad).toBe(sim.state.squadCount);
  });

  test('squad visual count stays capped at 24 while preserving exact total firepower via gold merges', () => {
    const sim = new GameSimulation(100);
    sim.startGame();

    for (const targetCount of [1, 12, 24, 25, 40, 116, 117, 118, 119, 120, 180]) {
      sim.state.squadCount = targetCount;
      sim.rebuildSquadSlots();
      expect(sim.state.squadSlots.length).toBeLessThanOrEqual(MAX_VISUAL_SQUAD_UNITS);
      const totalPower = sim.state.squadSlots.reduce((acc, s) => acc + s.powerWeight, 0);
      expect(totalPower).toBeCloseTo(targetCount, 5);
    }
  });

  test('shooting right-lane weapon crate down to 0 HP upgrades weapon tier and spawns next crate', () => {
    const sim = new GameSimulation(7);
    sim.startGame();
    expect(sim.state.weaponTier).toBe(0);
    expect(sim.state.crate.hp).toBe(WEAPONS[1].crateHp);

    // Boost squad slightly and park in right lane
    sim.debugAddSquad(4);
    sim.setTargetX(RIGHT_LANE_CENTER_X);
    stepSeconds(sim, 2.5);

    expect(sim.state.weaponTier).toBeGreaterThanOrEqual(1);
    expect(sim.state.stats.cratesBroken).toBeGreaterThanOrEqual(1);
    expect(sim.state.crate.targetTier).toBe(sim.state.weaponTier + 1);
  });

  test('normal mob crossing defense line deducts defense HP and sacrifices 1 squad member', () => {
    const sim = new GameSimulation(13);
    sim.startGame();
    sim.debugAddSquad(5); // squadCount = 6
    const beforeHp = sim.state.defenseHp;
    const beforeSquad = sim.state.squadCount;

    sim.state.enemies.push({
      id: 9999,
      kind: 'mob',
      x: 0,
      z: DEFENSE_LINE_Z - 0.05,
      radius: 0.34,
      hp: 10,
      maxHp: 10,
      speed: 5,
      hitFlash: 0,
      wobblePhase: 0,
    });

    sim.step(SIM_DT);

    expect(sim.state.defenseHp).toBe(beforeHp - 1);
    expect(sim.state.squadCount).toBe(beforeSquad - 1);
    expect(sim.state.phase).toBe('playing');
  });

  test('elite crossing defense line triggers instant total wipe (gameover)', () => {
    const sim = new GameSimulation(19);
    sim.startGame();
    sim.debugAddSquad(20);
    expect(sim.state.defenseHp).toBe(INITIAL_DEFENSE_HP);

    sim.state.enemies.push({
      id: 8888,
      kind: 'elite',
      x: 0,
      z: DEFENSE_LINE_Z - 0.1,
      radius: 1.05,
      hp: 500,
      maxHp: 500,
      speed: 3,
      hitFlash: 0,
      wobblePhase: 0,
    });

    sim.step(SIM_DT);

    expect(sim.state.phase).toBe('gameover');
    expect(sim.state.defenseHp).toBe(0);
    expect(sim.state.squadCount).toBe(0);
  });

  test('left-lane blocker stops tiles until broken and then releases bonus tiles', () => {
    const sim = new GameSimulation(21);
    sim.startGame();
    sim.debugAddSquad(8);
    sim.state.leftBlocker = {
      active: true,
      x: LEFT_LANE_CENTER_X,
      z: 5.4,
      hp: 15,
      maxHp: 15,
      hitFlash: 0,
      shake: 0,
      rewardCount: 4,
      rewardValue: 2,
    };
    const tilesBefore = sim.state.reinforcementTiles.length;

    // Shoot left lane to break blocker
    sim.setTargetX(LEFT_LANE_CENTER_X);
    stepSeconds(sim, 1.2);

    expect(sim.state.leftBlocker.active).toBe(false);
    // Either tiles increased or were already caught by the player!
    expect(sim.state.reinforcementTiles.length + sim.state.squadCount).toBeGreaterThan(
      tilesBefore + 9,
    );
  });

  test('clearing Wave 10 triggers victory and supports entering endless mode', () => {
    const sim = new GameSimulation(77);
    sim.startGame();
    sim.state.wave = TOTAL_CAMPAIGN_WAVES;
    sim.state.waveMobsSpawned = 999;
    sim.state.waveElitesSpawned = 99;
    sim.state.enemies.length = 0;

    sim.step(SIM_DT);
    expect(sim.state.phase).toBe('victory');

    sim.enterEndlessMode();
    expect(sim.state.phase).toBe('playing');
    expect(sim.state.endlessMode).toBe(true);
    expect(sim.state.wave).toBe(TOTAL_CAMPAIGN_WAVES + 1);
  });

  test('breaking max-tier crate transitions to repeatable Overdrive damage crates', () => {
    const sim = new GameSimulation(88);
    sim.startGame();
    sim.state.weaponTier = MAX_WEAPON_TIER;
    sim.state.crate = {
      x: RIGHT_LANE_CENTER_X,
      z: 4.5,
      dropY: 0,
      hp: 10,
      maxHp: 10,
      targetTier: MAX_WEAPON_TIER,
      isOverdrive: true,
      visualKind: 'gatling',
      hitFlash: 0,
      shake: 0,
    };
    sim.debugAddSquad(5);
    sim.setTargetX(RIGHT_LANE_CENTER_X);

    stepSeconds(sim, 1.0);

    expect(sim.state.overdriveLevel).toBeGreaterThanOrEqual(1);
    expect(sim.state.damageMultiplier).toBeGreaterThan(1.0);
    expect(sim.state.crate.isOverdrive).toBe(true);
    expect(sim.state.crate.hp).toBeGreaterThan(1000);
  });

  test('deterministic RNG produces identical states across two runs with same seed', () => {
    const a = new GameSimulation(123456);
    const b = new GameSimulation(123456);
    a.startGame();
    b.startGame();

    a.setTargetX(-3.8);
    b.setTargetX(-3.8);
    stepSeconds(a, 2.0);
    stepSeconds(b, 2.0);

    a.setTargetX(0);
    b.setTargetX(0);
    stepSeconds(a, 2.0);
    stepSeconds(b, 2.0);

    expect(a.state.squadCount).toBe(b.state.squadCount);
    expect(a.state.stats.kills).toBe(b.state.stats.kills);
    expect(a.state.enemies.length).toBe(b.state.enemies.length);
    if (a.state.enemies.length > 0) {
      expect(a.state.enemies[0].x).toBeCloseTo(b.state.enemies[0].x, 6);
      expect(a.state.enemies[0].z).toBeCloseTo(b.state.enemies[0].z, 6);
    }
    expect(PLAYER_Z).toBeGreaterThan(DEFENSE_LINE_Z);
  });
});
