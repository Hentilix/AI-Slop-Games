import { describe, expect, test } from 'bun:test';
import {
  DEFENSE_LINE_Z,
  INITIAL_DEFENSE_HP,
  LEFT_LANE_CENTER_X,
  MAX_BULLETS,
  MAX_VISUAL_SQUAD_UNITS,
  PLAYER_Z,
  REINFORCEMENT_TILE_PITCH,
  RIGHT_CRATE_SLOT_X,
  SIM_DT,
} from '../src/config/constants';
import { getOverdriveMeta, MAX_WEAPON_RANK, MAX_WEAPON_TIER, WEAPONS } from '../src/config/weapons';
import { CAMPAIGN_WAVES, TOTAL_CAMPAIGN_WAVES } from '../src/config/waves';
import { GameSimulation } from '../src/sim/simulation';

function stepSeconds(sim: GameSimulation, seconds: number): void {
  const ticks = Math.round(seconds / SIM_DT);
  for (let i = 0; i < ticks; i++) {
    sim.step(SIM_DT);
  }
}

describe('Three-Lane Defense Simulation', () => {
  test('left-lane +1 tiles are tightly packed continuously and queue cleanly behind blockers', () => {
    const sim = new GameSimulation(42);
    sim.startGame();
    // Conveyor starts pre-populated with a dense train
    expect(sim.state.reinforcementTiles.length).toBeGreaterThanOrEqual(18);

    // Run for 3 seconds and verify every pair of adjacent tiles stays tightly spaced
    stepSeconds(sim, 3.0);
    const sorted = [...sim.state.reinforcementTiles].sort((a, b) => b.z - a.z);
    expect(sorted.length).toBeGreaterThanOrEqual(24);
    for (let i = 1; i < sorted.length; i++) {
      const gap = sorted[i - 1].z - sorted[i].z;
      expect(gap).toBeCloseTo(REINFORCEMENT_TILE_PITCH, 2);
    }

    // Activate blocker and confirm tiles queue nose-to-tail without collapsing onto the same Z
    sim.state.leftBlocker = {
      active: true,
      x: LEFT_LANE_CENTER_X,
      z: 5.4,
      hp: 500,
      maxHp: 500,
      hitFlash: 0,
      shake: 0,
      rewardCount: 4,
      rewardValue: 2,
    };
    stepSeconds(sim, 2.0);
    const queued = sim.state.reinforcementTiles
      .filter((t) => t.heldByBlocker)
      .sort((a, b) => b.z - a.z);
    expect(queued.length).toBeGreaterThanOrEqual(5);
    for (let i = 1; i < queued.length; i++) {
      expect(queued[i - 1].z - queued[i].z).toBeCloseTo(REINFORCEMENT_TILE_PITCH, 2);
    }
  });

  test('starts cleanly and catches left-lane +1 tiles directly on contact', () => {
    const sim = new GameSimulation(42);
    sim.startGame();
    expect(sim.state.phase).toBe('playing');
    expect(sim.state.squadCount).toBe(1);

    // Move squad into left lane to catch incoming tightly-packed +1 train
    sim.setTargetX(LEFT_LANE_CENTER_X);
    stepSeconds(sim, 3.0);

    expect(sim.state.squadCount).toBeGreaterThanOrEqual(6);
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

  test('right-lane two-choice crates focus-lock chosen slot without damaging sibling and spawn a new pair', () => {
    const sim = new GameSimulation(7);
    sim.startGame();
    expect(sim.state.weaponTier).toBe(0);
    expect(sim.state.crates.length).toBe(2);
    // Opening pair is Rank 1 Twin Rapid (slot 0) vs Shotgun (slot 1)
    expect(sim.state.crates[0].targetTier).toBe(1);
    expect(sim.state.crates[1].targetTier).toBe(2);

    const siblingInitialHp = sim.state.crates[0].hp;

    // Aim specifically at slot 1 (Shotgun)
    sim.debugAddSquad(7);
    sim.setTargetX(RIGHT_CRATE_SLOT_X[1]);
    stepSeconds(sim, 0.5);

    // Slot 1 takes damage while sibling slot 0 stays completely untouched
    expect(sim.state.activeCrateSlot).toBe(1);
    expect(sim.state.crates[1].hp).toBeLessThan(sim.state.crates[1].maxHp);
    expect(sim.state.crates[0].hp).toBe(siblingInitialHp);

    // Finish breaking slot 1 -> unlocks Shotgun (tier 2) and spawns a fresh pair
    stepSeconds(sim, 3.0);
    expect(sim.state.weaponTier).toBe(2);
    expect(sim.state.weaponRank).toBe(1);
    expect(sim.state.stats.cratesBroken).toBeGreaterThanOrEqual(1);
    expect(sim.state.crates.length).toBe(2);
  });

  test('stat and heal choice crates apply permanent buffs, repair defense HP, and push back mobs', () => {
    const sim = new GameSimulation(31);
    sim.startGame();
    sim.debugAddSquad(10);
    sim.state.defenseHp = 5;
    sim.state.enemies.push({
      id: 7777,
      kind: 'mob',
      x: 0,
      z: 2.0,
      radius: 0.32,
      hp: 500,
      maxHp: 500,
      speed: 0.1,
      hitFlash: 0,
      wobblePhase: 0,
    });

    // Inject a Stat Damage crate in slot 0 and a Heal crate in slot 1
    sim.state.crates = [
      {
        slotIndex: 0,
        x: RIGHT_CRATE_SLOT_X[0],
        z: 4.5,
        dropY: 0,
        hp: 15,
        maxHp: 15,
        rewardKind: 'stat',
        targetTier: 0,
        isOverdrive: false,
        overdriveLevel: 0,
        statKind: 'damage',
        statAmount: 0.3,
        tag: '强化',
        title: '火力 +30%',
        subtitle: '全队永久伤害 +30%',
        accentColor: 0xf59e0b,
        visualKind: 'stat_damage',
        hitFlash: 0,
        shake: 0,
      },
      {
        slotIndex: 1,
        x: RIGHT_CRATE_SLOT_X[1],
        z: 4.5,
        dropY: 0,
        hp: 15,
        maxHp: 15,
        rewardKind: 'heal',
        targetTier: 0,
        isOverdrive: false,
        overdriveLevel: 0,
        healAmount: 4,
        tag: '维修',
        title: '防线 +4HP',
        subtitle: '回复防线 +4 HP 并击退怪潮',
        accentColor: 0x22c55e,
        visualKind: 'heal_wall',
        hitFlash: 0,
        shake: 0,
      },
    ];

    // Choose Heal crate (slot 1)
    sim.setTargetX(RIGHT_CRATE_SLOT_X[1]);
    stepSeconds(sim, 0.8);
    expect(sim.state.defenseHp).toBe(9);
    const pushedMob = sim.state.enemies.find((e) => e.id === 7777);
    expect(pushedMob).toBeDefined();
    expect(pushedMob!.z).toBeLessThan(0);

    // Now test Stat Damage crate in slot 0
    sim.state.crates[0] = {
      slotIndex: 0,
      x: RIGHT_CRATE_SLOT_X[0],
      z: 4.5,
      dropY: 0,
      hp: 15,
      maxHp: 15,
      rewardKind: 'stat',
      targetTier: 0,
      isOverdrive: false,
      overdriveLevel: 0,
      statKind: 'pierce',
      statAmount: 1,
      tag: '强化',
      title: '穿透 +1',
      subtitle: '子弹穿透 +1 · 伤害 +12%',
      accentColor: 0x22d3ee,
      visualKind: 'stat_pierce',
      hitFlash: 0,
      shake: 0,
    };
    const prevDmg = sim.state.damageMultiplier;
    sim.setTargetX(RIGHT_CRATE_SLOT_X[0]);
    stepSeconds(sim, 0.8);
    expect(sim.state.bonusPierce).toBe(1);
    expect(sim.state.damageMultiplier).toBeGreaterThan(prevDmg);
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

  test('breaking max-tier crate transitions to repeatable evolving Overdrive choice crates', () => {
    const sim = new GameSimulation(88);
    sim.startGame();
    sim.state.weaponTier = MAX_WEAPON_TIER;
    sim.state.weaponRank = MAX_WEAPON_RANK;
    sim.state.crates[0] = {
      slotIndex: 0,
      x: RIGHT_CRATE_SLOT_X[0],
      z: 4.5,
      dropY: 0,
      hp: 10,
      maxHp: 10,
      rewardKind: 'weapon',
      targetTier: MAX_WEAPON_TIER,
      isOverdrive: true,
      overdriveLevel: 1,
      overdriveVariant: 'blast',
      tag: '超载·爆破',
      title: getOverdriveMeta(1).name,
      subtitle: '伤害+32% · 爆炸范围↑',
      accentColor: getOverdriveMeta(1).color,
      visualKind: 'overdrive',
      hitFlash: 0,
      shake: 0,
    };
    sim.debugAddSquad(5);
    sim.setTargetX(RIGHT_CRATE_SLOT_X[0]);

    stepSeconds(sim, 1.0);

    expect(sim.state.overdriveLevel).toBeGreaterThanOrEqual(1);
    expect(sim.state.damageMultiplier).toBeGreaterThan(1.0);
    expect(sim.state.crates.length).toBe(2);
    expect(getOverdriveMeta(1).name).not.toBe(getOverdriveMeta(2).name);
  });

  test('volley consolidation caps late-game bullet count while preserving full squad DPS', () => {
    const sim = new GameSimulation(99);
    sim.startGame();
    sim.state.weaponTier = 5; // Gatling (highest fireRate)
    sim.debugAddSquad(119); // squadCount = 120
    sim.setTargetX(0);

    let peakBullets = 0;
    for (let i = 0; i < 180; i++) {
      sim.step(SIM_DT);
      if (sim.state.bullets.length > peakBullets) {
        peakBullets = sim.state.bullets.length;
      }
    }

    // Active bullets stay well below lag thresholds even at 120 soldiers on Gatling
    expect(peakBullets).toBeLessThan(150);
    expect(peakBullets).toBeLessThan(MAX_BULLETS);

    // Verify per-volley damage equals exact weapon.damage * squadCount
    const singleShotSim = new GameSimulation(101);
    singleShotSim.startGame();
    singleShotSim.state.weaponTier = 3; // Railgun (1 pellet, no splash)
    singleShotSim.debugAddSquad(79); // squadCount = 80
    singleShotSim.state.fireCooldown = 0;
    singleShotSim.step(SIM_DT);
    const totalVolleyDmg = singleShotSim.state.bullets.reduce((acc, b) => acc + b.damage, 0);
    expect(totalVolleyDmg).toBeCloseTo(WEAPONS[3].damage * 80, 4);
  });

  test('waves deliver dense horde counts, high-HP elites, and +1->+2->+3->+4 left progression', () => {
    expect(WEAPONS.length).toBe(10);
    expect(CAMPAIGN_WAVES[0].mobCount).toBeGreaterThanOrEqual(50);
    expect(CAMPAIGN_WAVES[2].eliteHp).toBeGreaterThanOrEqual(1200);
    expect(CAMPAIGN_WAVES[9].eliteHp).toBeGreaterThanOrEqual(80000);

    const tileValues = new Set(CAMPAIGN_WAVES.map((w) => w.leftTileValue));
    expect(tileValues.has(1)).toBe(true);
    expect(tileValues.has(2)).toBe(true);
    expect(tileValues.has(3)).toBe(true);
    expect(tileValues.has(4)).toBe(true);

    // Late-game normal mobs scale dramatically in HP & armor tier so they stay threatening (not 1-hit fodder)
    expect(CAMPAIGN_WAVES[9].mobHp).toBeGreaterThanOrEqual(5000);
    expect(CAMPAIGN_WAVES[9].mobTier).toBe(3);
    expect(CAMPAIGN_WAVES[9].heavyMobRatio).toBeGreaterThan(0.2);

    const sim = new GameSimulation(4242);
    sim.startGame();
    sim.state.wave = 8;
    stepSeconds(sim, 3.0);
    const mobs = sim.state.enemies.filter((e) => e.kind === 'mob');
    expect(mobs.some((m) => m.isHeavy)).toBe(true);
    expect(mobs.some((m) => !m.isHeavy)).toBe(true);
    const heavy = mobs.find((m) => m.isHeavy)!;
    const regular = mobs.find((m) => !m.isHeavy)!;
    expect(heavy.maxHp).toBeGreaterThan(regular.maxHp * 2.2);
    expect(heavy.radius).toBeGreaterThan(regular.radius);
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

  test('multiplier gates mode splits bullets visually on x2/x3 traversal and never double-triggers a gate', () => {
    const sim = new GameSimulation(505, 'gates');
    sim.startGame('gates');
    expect(sim.state.mode).toBe('gates');
    expect(sim.state.multiplierGates.length).toBeGreaterThanOrEqual(1);

    // Place a deterministic x3 gate directly ahead of player and a single bullet about to cross it
    sim.state.enemies.length = 0;
    sim.state.bullets.length = 0;
    sim.state.fireCooldown = 10; // Pause auto-fire to isolate exact bullet math
    sim.state.multiplierGates = [
      {
        id: 9001,
        x: 0,
        z: -4.0,
        halfW: 1.05,
        multiplier: 3,
        vx: 0,
        minX: -1.5,
        maxX: 1.0,
        pulseTimer: 0,
        remainingTime: 10,
        maxTime: 10,
        triggersCount: 0,
      },
    ];
    sim.state.bullets.push({
      id: 5001,
      x: 0,
      z: -3.7,
      vx: 0,
      vz: -40,
      damage: 10,
      pierceLeft: 1,
      hitIds: [],
      explosionRadius: 0,
      splashFactor: 0,
      knockback: 0,
      color: 0x38bdf8,
      length: 0.8,
      radius: 0.14,
      fromGold: false,
      passedGateIds: [],
      amplifiedMult: 1,
    });

    // Step across the gate
    sim.step(SIM_DT);
    expect(sim.state.bullets.length).toBe(3);
    expect(sim.state.multiplierGates[0].triggersCount).toBe(1);
    const totalDmg = sim.state.bullets.reduce((acc, b) => acc + b.damage, 0);
    expect(totalDmg).toBeCloseTo(30, 5);
    expect(sim.state.bullets.every((b) => b.amplifiedMult === 3)).toBe(true);

    // Step several more frames — gate must NOT re-trigger on the already-split bullets
    for (let i = 0; i < 4; i++) sim.step(SIM_DT);
    expect(sim.state.bullets.length).toBe(3);
    expect(sim.state.multiplierGates[0].triggersCount).toBe(1);
  });

  test('chained dual gates (x2 -> x3) consolidate losslessly into x6 super-beams without bullet explosion', () => {
    const sim = new GameSimulation(606, 'gates');
    sim.startGame('gates');
    sim.state.enemies.length = 0;
    sim.state.bullets.length = 0;
    sim.state.fireCooldown = 10;
    sim.state.multiplierGates = [
      {
        id: 9101,
        x: 0,
        z: -4.0,
        halfW: 1.5,
        multiplier: 2,
        vx: 0,
        minX: -1.5,
        maxX: 1.0,
        pulseTimer: 0,
        remainingTime: 10,
        maxTime: 10,
        triggersCount: 0,
      },
      {
        id: 9102,
        x: 0,
        z: -5.4,
        halfW: 1.8,
        multiplier: 3,
        vx: 0,
        minX: -1.5,
        maxX: 1.0,
        pulseTimer: 0,
        remainingTime: 10,
        maxTime: 10,
        triggersCount: 0,
      },
    ];
    sim.state.bullets.push({
      id: 6001,
      x: 0,
      z: -3.7,
      vx: 0,
      vz: -40,
      damage: 10,
      pierceLeft: 1,
      hitIds: [],
      explosionRadius: 0,
      splashFactor: 0,
      knockback: 0,
      color: 0x38bdf8,
      length: 0.8,
      radius: 0.14,
      fromGold: false,
      passedGateIds: [],
      amplifiedMult: 1,
    });

    // Traverse both gates
    for (let i = 0; i < 6; i++) sim.step(SIM_DT);

    // First gate splits 1->2 bullets (10 dmg each), second gate consolidates each x3 -> 2 bullets (30 dmg each = 60 total)
    expect(sim.state.bullets.length).toBe(2);
    const totalDmg = sim.state.bullets.reduce((acc, b) => acc + b.damage, 0);
    expect(totalDmg).toBeCloseTo(60, 5);
    expect(sim.state.bullets.every((b) => b.amplifiedMult === 6)).toBe(true);
  });

  test('pause freezes simulation state completely and kill streak tracks & decays cleanly', () => {
    const sim = new GameSimulation(707);
    sim.startGame();
    stepSeconds(sim, 0.5);

    const snapTime = sim.state.stats.elapsedTime;
    const snapEnemies = sim.state.enemies.length;
    expect(sim.togglePause()).toBe(true);
    stepSeconds(sim, 1.0);
    expect(sim.state.stats.elapsedTime).toBe(snapTime);
    expect(sim.state.enemies.length).toBe(snapEnemies);

    expect(sim.togglePause()).toBe(false);
    stepSeconds(sim, 0.2);
    expect(sim.state.stats.elapsedTime).toBeGreaterThan(snapTime);

    // Spawn 35 weak mobs right ahead of squad and verify 30-kill streak milestone triggers
    sim.state.weaponTier = 5;
    sim.debugAddSquad(20);
    sim.setTargetX(0);
    for (let i = 0; i < 35; i++) {
      sim.state.enemies.push({
        id: 20000 + i,
        kind: 'mob',
        x: ((i % 7) - 3) * 0.45,
        z: -2 - Math.floor(i / 7) * 0.8,
        radius: 0.32,
        hp: 1,
        maxHp: 1,
        speed: 1,
        hitFlash: 0,
        wobblePhase: 0,
      });
    }
    stepSeconds(sim, 1.5);
    expect(sim.state.stats.bestStreak).toBeGreaterThanOrEqual(30);
  });

  test('stress test: 500+ dense mobs + Gatling + dual multiplier gates stay bounded and fast', () => {
    const sim = new GameSimulation(808, 'gates');
    sim.startGame('gates');
    sim.state.wave = 10;
    sim.state.weaponTier = 5; // Gatling
    sim.debugAddSquad(99); // 100 soldiers
    sim.setTargetX(-0.3);

    // Seed 520 mobs directly in center lane
    for (let i = 0; i < 520; i++) {
      sim.state.enemies.push({
        id: 50000 + i,
        kind: 'mob',
        x: -2.2 + ((i * 37) % 100) * 0.038,
        z: -36 + (i / 520) * 28,
        radius: 0.32,
        hp: 8000,
        maxHp: 8000,
        speed: 0.8,
        hitFlash: 0,
        wobblePhase: i * 0.1,
      });
    }

    const t0 = performance.now();
    let maxBulletsSeen = 0;
    for (let i = 0; i < 300; i++) {
      sim.step(SIM_DT);
      if (sim.state.bullets.length > maxBulletsSeen) {
        maxBulletsSeen = sim.state.bullets.length;
      }
    }
    const elapsedMs = performance.now() - t0;

    expect(maxBulletsSeen).toBeLessThanOrEqual(MAX_BULLETS);
    // 300 ticks (5 full seconds of 60Hz mayhem) must complete well under 1000ms on CPU
    expect(elapsedMs).toBeLessThan(1000);
  });
});
