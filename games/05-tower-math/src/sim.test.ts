import { describe, expect, test } from 'bun:test';
import { CAMPAIGN_LEVELS, generateEndlessLevel } from './levels';
import {
  attackRoom,
  calculateStars,
  createGameState,
  getHintRoomId,
  previewAttack,
  solveFromState,
  solveLevel,
  undoLastMove,
} from './sim';
import type { LevelDef } from './types';

function makeTestLevel(rooms: LevelDef['towers'][number]['rooms'], startPower = 10, startShields = 0): LevelDef {
  return {
    id: 'test-lvl',
    index: 0,
    name: 'Test',
    subtitle: 'Test',
    startPower,
    startShields,
    towers: [{ id: 't1', name: 'T1', theme: 'stone', rooms }],
  };
}

describe('Tower Math core combat & math modifiers', () => {
  test('hero slays weaker monster and absorbs full power', () => {
    const lvl = makeTestLevel([
      { id: 'r1', entities: [{ type: 'monster', kind: 'goblin', value: 7 }] },
      { id: 'r2', entities: [{ type: 'monster', kind: 'orc', value: 16 }] },
    ]);
    const state = createGameState(lvl);

    const ev1 = attackRoom(state, 'r1');
    expect(ev1?.outcome).toBe('survive');
    expect(state.heroPower).toBe(17);

    const ev2 = attackRoom(state, 'r2');
    expect(ev2?.outcome).toBe('victory');
    expect(state.heroPower).toBe(33);
    expect(state.status).toBe('victory');
    expect(calculateStars(state)).toBe(3);
  });

  test('hero is defeated when attacking equal or stronger monster without shield', () => {
    const lvl = makeTestLevel([{ id: 'r1', entities: [{ type: 'monster', kind: 'orc', value: 10 }] }], 10, 0);
    const state = createGameState(lvl);
    const prev = previewAttack(state, 'r1');
    expect(prev.outcome).toBe('defeat');
    expect(prev.neededPower).toBe(11);

    const ev = attackRoom(state, 'r1');
    expect(ev?.outcome).toBe('defeat');
    expect(state.status).toBe('defeat');
  });

  test('shield enables tie victory (>=) and blocks traps', () => {
    const lvl = makeTestLevel(
      [
        { id: 'r-shield', entities: [{ type: 'shield', value: 5 }] },
        { id: 'r-tie', entities: [{ type: 'monster', kind: 'skeleton', value: 15 }] },
        { id: 'r-shield2', entities: [{ type: 'shield', value: 0 }] },
        { id: 'r-trap', entities: [{ type: 'div', value: 2 }, { type: 'monster', kind: 'orc', value: 25 }] },
      ],
      10
    );
    const state = createGameState(lvl);

    attackRoom(state, 'r-shield');
    expect(state.heroPower).toBe(15);
    expect(state.heroShields).toBe(1);

    const evTie = attackRoom(state, 'r-tie');
    expect(evTie?.outcome).toBe('survive');
    expect(evTie?.shieldUsed).toBe(true);
    expect(state.heroPower).toBe(30);
    expect(state.heroShields).toBe(0);

    attackRoom(state, 'r-shield2');
    expect(state.heroShields).toBe(1);

    // Without shield, div 2 would drop 30 -> 15 and lose to 25; with shield, div 2 is blocked!
    const evTrap = attackRoom(state, 'r-trap');
    expect(evTrap?.outcome).toBe('victory');
    expect(evTrap?.shieldUsed).toBe(true);
    expect(state.heroPower).toBe(55);
  });

  test('all math modifiers (+, -, ×, ÷, sword, chest) compute accurately', () => {
    const lvl = makeTestLevel(
      [
        { id: 'r-add', entities: [{ type: 'add', value: 10 }] }, // 20 -> 30
        { id: 'r-mul', entities: [{ type: 'mul', value: 3 }] }, // 30 -> 90
        { id: 'r-sub', entities: [{ type: 'sub', value: 15 }] }, // 90 -> 75
        { id: 'r-div', entities: [{ type: 'div', value: 2 }] }, // 75 -> 37
        { id: 'r-sword', entities: [{ type: 'sword', value: 13 }] }, // 37 -> 50
        { id: 'r-chest', entities: [{ type: 'chest', value: 2, multiplier: true }] }, // 50 -> 100
        { id: 'r-boss', entities: [{ type: 'monster', kind: 'knight', value: 99 }] }, // 100 -> 199
      ],
      20
    );
    const state = createGameState(lvl);

    attackRoom(state, 'r-add');
    expect(state.heroPower).toBe(30);
    attackRoom(state, 'r-mul');
    expect(state.heroPower).toBe(90);
    attackRoom(state, 'r-sub');
    expect(state.heroPower).toBe(75);
    attackRoom(state, 'r-div');
    expect(state.heroPower).toBe(37);
    attackRoom(state, 'r-sword');
    expect(state.heroPower).toBe(50);
    expect(state.heroWeaponBonus).toBe(1);
    attackRoom(state, 'r-chest');
    expect(state.heroPower).toBe(100);
    const end = attackRoom(state, 'r-boss');
    expect(end?.outcome).toBe('victory');
    expect(state.heroPower).toBe(199);
  });

  test('undo restores exact hero power, shields, rooms, and playing status after defeat', () => {
    const lvl = makeTestLevel([
      { id: 'r-good', entities: [{ type: 'monster', kind: 'goblin', value: 8 }] },
      { id: 'r-fatal', entities: [{ type: 'monster', kind: 'dragon', value: 999 }] },
    ]);
    const state = createGameState(lvl);

    attackRoom(state, 'r-good');
    expect(state.heroPower).toBe(18);
    expect(state.moves).toBe(1);

    attackRoom(state, 'r-fatal');
    expect(state.status).toBe('defeat');
    expect(state.moves).toBe(2);

    const undone = undoLastMove(state);
    expect(undone).toBe(true);
    expect(state.status).toBe('playing');
    expect(state.heroPower).toBe(18);
    expect(state.moves).toBe(1);
    expect(state.undosUsed).toBe(1);
    expect(state.towers[0].rooms[0].cleared).toBe(true);
    expect(state.towers[0].rooms[1].cleared).toBe(false);
  });
});

describe('Campaign levels solvability & end-to-end playthrough', () => {
  test('all 8 campaign levels are 100% solvable and clear cleanly to victory', () => {
    expect(CAMPAIGN_LEVELS.length).toBe(8);

    for (const level of CAMPAIGN_LEVELS) {
      const solution = solveLevel(level);
      expect(solution).not.toBeNull();
      expect(solution!.length).toBeGreaterThan(0);

      const state = createGameState(level);
      for (const roomId of solution!) {
        const hint = getHintRoomId(state);
        expect(hint).not.toBeNull();
        const ev = attackRoom(state, roomId);
        expect(ev).not.toBeNull();
        expect(ev!.outcome).not.toBe('defeat');
      }

      expect(state.status).toBe('victory');
      if (level.index === 8) {
        expect(state.heroPower).toBeGreaterThan(10000);
      }
    }
  });
});

describe('Procedural Endless Mode solvability', () => {
  test('10 generated endless levels across different stages & seeds are all verified solvable', () => {
    for (let stage = 1; stage <= 10; stage++) {
      const level = generateEndlessLevel(stage, 2026 + stage * 17);
      const solution = solveLevel(level);
      expect(solution).not.toBeNull();
      expect(solution!.length).toBeGreaterThan(0);

      const state = createGameState(level);
      for (const roomId of solution!) {
        const ev = attackRoom(state, roomId);
        expect(ev).not.toBeNull();
        expect(ev!.outcome).not.toBe('defeat');
      }
      expect(state.status).toBe('victory');
      expect(solveFromState(state)).toEqual([]);
    }
  });
});
