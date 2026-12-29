import type {
  AttackEvent,
  AttackPreview,
  GameState,
  HistorySnapshot,
  LevelDef,
  MonsterKind,
  RoomEntity,
  RoomState,
  TowerState,
} from './types';

export function hasMonster(entities: readonly RoomEntity[]): boolean {
  return entities.some((e) => e.type === 'monster');
}

export function createGameState(level: LevelDef): GameState {
  const towers: TowerState[] = level.towers.map((t, towerIndex) => ({
    id: t.id,
    name: t.name,
    theme: t.theme,
    lockedUntilPrevCleared: Boolean(t.lockedUntilPrevCleared),
    rooms: t.rooms.map((r, floorIndex) => ({
      id: r.id,
      towerIndex,
      floorIndex,
      entities: r.entities.map((e) => ({ ...e })),
      cleared: false,
    })),
  }));

  return {
    level,
    heroPower: level.startPower,
    heroShields: level.startShields ?? 0,
    heroWeaponBonus: 0,
    heroLocation: null,
    towers,
    status: 'playing',
    defeatRoomId: null,
    score: 0,
    moves: 0,
    undosUsed: 0,
    hintsUsed: 0,
    history: [],
  };
}

export function findRoom(state: GameState, roomId: string): RoomState | null {
  for (const tower of state.towers) {
    for (const room of tower.rooms) {
      if (room.id === roomId) return room;
    }
  }
  return null;
}

export function isTowerClearedOfMonsters(tower: TowerState): boolean {
  return tower.rooms.every((r) => r.cleared || !hasMonster(r.entities));
}

export function isTowerUnlocked(state: GameState, towerIndex: number): boolean {
  const tower = state.towers[towerIndex];
  if (!tower) return false;
  if (!tower.lockedUntilPrevCleared) return true;
  for (let i = 0; i < towerIndex; i++) {
    if (!isTowerClearedOfMonsters(state.towers[i])) {
      return false;
    }
  }
  return true;
}

export function isRoomReachable(state: GameState, roomId: string): boolean {
  if (state.status !== 'playing') return false;
  const room = findRoom(state, roomId);
  if (!room || room.cleared) return false;
  return isTowerUnlocked(state, room.towerIndex);
}

export function areAllMonstersCleared(state: GameState): boolean {
  return state.towers.every((t) => isTowerClearedOfMonsters(t));
}

interface ResolutionResult {
  survived: boolean;
  power: number;
  shields: number;
  weaponBonusDelta: number;
  scoreDelta: number;
  shieldUsed: boolean;
  slainMonsters: MonsterKind[];
  pickedSword: boolean;
  pickedShield: boolean;
  triggeredTrap: boolean;
  triggeredMultiplier: boolean;
  neededPower?: number;
}

export function resolveEntities(
  startPower: number,
  startShields: number,
  entities: readonly RoomEntity[]
): ResolutionResult {
  let power = startPower;
  let shields = startShields;
  let weaponBonusDelta = 0;
  let scoreDelta = 0;
  let shieldUsed = false;
  const slainMonsters: MonsterKind[] = [];
  let pickedSword = false;
  let pickedShield = false;
  let triggeredTrap = false;
  let triggeredMultiplier = false;

  for (const entity of entities) {
    switch (entity.type) {
      case 'monster': {
        if (power > entity.value) {
          power += entity.value;
          scoreDelta += entity.value;
          slainMonsters.push(entity.kind);
        } else if (power === entity.value && shields > 0) {
          shields -= 1;
          shieldUsed = true;
          power += entity.value;
          scoreDelta += entity.value;
          slainMonsters.push(entity.kind);
        } else {
          return {
            survived: false,
            power,
            shields,
            weaponBonusDelta,
            scoreDelta,
            shieldUsed,
            slainMonsters,
            pickedSword,
            pickedShield,
            triggeredTrap,
            triggeredMultiplier,
            neededPower: shields > 0 ? entity.value : entity.value + 1,
          };
        }
        break;
      }
      case 'add': {
        power += entity.value;
        scoreDelta += entity.value;
        break;
      }
      case 'mul': {
        power = Math.floor(power * entity.value);
        scoreDelta += Math.floor(power * 0.25);
        triggeredMultiplier = true;
        break;
      }
      case 'sub': {
        triggeredTrap = true;
        if (shields > 0) {
          shields -= 1;
          shieldUsed = true;
        } else if (power - entity.value <= 0) {
          return {
            survived: false,
            power: 0,
            shields,
            weaponBonusDelta,
            scoreDelta,
            shieldUsed,
            slainMonsters,
            pickedSword,
            pickedShield,
            triggeredTrap,
            triggeredMultiplier,
            neededPower: entity.value + 1,
          };
        } else {
          power -= entity.value;
        }
        break;
      }
      case 'div': {
        triggeredTrap = true;
        if (shields > 0) {
          shields -= 1;
          shieldUsed = true;
        } else {
          power = Math.max(1, Math.floor(power / Math.max(1, entity.value)));
        }
        break;
      }
      case 'sword': {
        power += entity.value;
        weaponBonusDelta += 1;
        scoreDelta += entity.value * 2;
        pickedSword = true;
        break;
      }
      case 'shield': {
        power += entity.value;
        shields += 1;
        scoreDelta += 100 + entity.value;
        pickedShield = true;
        break;
      }
      case 'chest': {
        if (entity.multiplier) {
          power = Math.floor(power * entity.value);
          scoreDelta += 500;
          triggeredMultiplier = true;
        } else {
          power += entity.value;
          scoreDelta += entity.value * 2;
        }
        break;
      }
    }
  }

  return {
    survived: true,
    power,
    shields,
    weaponBonusDelta,
    scoreDelta,
    shieldUsed,
    slainMonsters,
    pickedSword,
    pickedShield,
    triggeredTrap,
    triggeredMultiplier,
  };
}

export function previewAttack(state: GameState, roomId: string): AttackPreview {
  const room = findRoom(state, roomId);
  if (!room || !isRoomReachable(state, roomId)) {
    return {
      reachable: false,
      outcome: 'defeat',
      powerBefore: state.heroPower,
      powerAfter: state.heroPower,
      shieldsBefore: state.heroShields,
      shieldsAfter: state.heroShields,
      shieldUsed: false,
    };
  }

  const res = resolveEntities(state.heroPower, state.heroShields, room.entities);
  if (!res.survived) {
    return {
      reachable: true,
      outcome: 'defeat',
      powerBefore: state.heroPower,
      powerAfter: res.power,
      shieldsBefore: state.heroShields,
      shieldsAfter: res.shields,
      shieldUsed: res.shieldUsed,
      neededPower: res.neededPower,
    };
  }

  // Check if clearing this room clears all remaining monsters
  const willWin = state.towers.every((t) =>
    t.rooms.every((r) => r.id === room.id || r.cleared || !hasMonster(r.entities))
  );

  return {
    reachable: true,
    outcome: willWin ? 'victory' : 'survive',
    powerBefore: state.heroPower,
    powerAfter: res.power,
    shieldsBefore: state.heroShields,
    shieldsAfter: res.shields,
    shieldUsed: res.shieldUsed,
  };
}

function captureSnapshot(state: GameState): HistorySnapshot {
  const clearedIds: string[] = [];
  for (const t of state.towers) {
    for (const r of t.rooms) {
      if (r.cleared) clearedIds.push(r.id);
    }
  }
  return {
    heroPower: state.heroPower,
    heroShields: state.heroShields,
    heroWeaponBonus: state.heroWeaponBonus,
    heroLocation: state.heroLocation ? { ...state.heroLocation } : null,
    score: state.score,
    moves: state.moves,
    clearedIds,
    status: state.status,
    defeatRoomId: state.defeatRoomId,
  };
}

export function attackRoom(state: GameState, roomId: string): AttackEvent | null {
  if (!isRoomReachable(state, roomId)) return null;
  const room = findRoom(state, roomId)!;

  state.history.push(captureSnapshot(state));

  const powerBefore = state.heroPower;
  const shieldsBefore = state.heroShields;
  const towerClearedBefore = isTowerClearedOfMonsters(state.towers[room.towerIndex]);
  const res = resolveEntities(state.heroPower, state.heroShields, room.entities);

  state.moves += 1;

  if (!res.survived) {
    state.status = 'defeat';
    state.defeatRoomId = room.id;
    return {
      roomId: room.id,
      towerIndex: room.towerIndex,
      floorIndex: room.floorIndex,
      outcome: 'defeat',
      powerBefore,
      powerAfter: res.power,
      shieldsBefore,
      shieldsAfter: res.shields,
      shieldUsed: res.shieldUsed,
      slainMonsters: res.slainMonsters,
      pickedSword: res.pickedSword,
      pickedShield: res.pickedShield,
      triggeredTrap: res.triggeredTrap,
      triggeredMultiplier: res.triggeredMultiplier,
      towerConquered: false,
    };
  }

  room.cleared = true;
  state.heroPower = res.power;
  state.heroShields = res.shields;
  state.heroWeaponBonus += res.weaponBonusDelta;
  state.score += res.scoreDelta;
  state.heroLocation = { towerIndex: room.towerIndex, floorIndex: room.floorIndex };

  const towerClearedAfter = isTowerClearedOfMonsters(state.towers[room.towerIndex]);
  const won = areAllMonstersCleared(state);
  if (won) {
    state.status = 'victory';
    state.score += state.heroPower;
  }

  return {
    roomId: room.id,
    towerIndex: room.towerIndex,
    floorIndex: room.floorIndex,
    outcome: won ? 'victory' : 'survive',
    powerBefore,
    powerAfter: state.heroPower,
    shieldsBefore,
    shieldsAfter: state.heroShields,
    shieldUsed: res.shieldUsed,
    slainMonsters: res.slainMonsters,
    pickedSword: res.pickedSword,
    pickedShield: res.pickedShield,
    triggeredTrap: res.triggeredTrap,
    triggeredMultiplier: res.triggeredMultiplier,
    towerConquered: !towerClearedBefore && towerClearedAfter,
  };
}

export function undoLastMove(state: GameState): boolean {
  const snap = state.history.pop();
  if (!snap) return false;

  const clearedSet = new Set(snap.clearedIds);
  for (const t of state.towers) {
    for (const r of t.rooms) {
      r.cleared = clearedSet.has(r.id);
    }
  }

  state.heroPower = snap.heroPower;
  state.heroShields = snap.heroShields;
  state.heroWeaponBonus = snap.heroWeaponBonus;
  state.heroLocation = snap.heroLocation ? { ...snap.heroLocation } : null;
  state.score = snap.score;
  state.moves = snap.moves;
  state.status = snap.status;
  state.defeatRoomId = snap.defeatRoomId;
  state.undosUsed += 1;
  return true;
}

export function calculateStars(state: GameState): number {
  if (state.status !== 'victory') return 0;
  const assists = state.undosUsed + state.hintsUsed;
  if (assists === 0) return 3;
  if (assists <= 2) return 2;
  return 1;
}

export function getHeroTier(power: number, weaponBonus: number): number {
  const effective = power + weaponBonus * 40;
  if (effective >= 2000) return 3;
  if (effective >= 300) return 2;
  if (effective >= 50) return 1;
  return 0;
}

interface FlatRoom {
  id: string;
  bit: number;
  towerIndex: number;
  entities: RoomEntity[];
  hasMonster: boolean;
}

/**
 * Exact DFS solver with (clearedMask, shields) -> maxPower dominance pruning.
 * Returns an ordered list of room IDs to reach victory from the given state, or null if unsolvable.
 */
export function solveFromState(state: GameState, maxStates = 60000): string[] | null {
  if (state.status === 'victory') return [];
  if (state.status === 'defeat') return null;

  const flatRooms: FlatRoom[] = [];
  const towerMonsterMasks: number[] = [];
  const towerLocked: boolean[] = [];
  let allMonstersMask = 0;
  let initialClearedMask = 0;

  for (let ti = 0; ti < state.towers.length; ti++) {
    const tower = state.towers[ti];
    towerLocked.push(tower.lockedUntilPrevCleared);
    let tMask = 0;
    for (const room of tower.rooms) {
      const bit = 1 << flatRooms.length;
      const monster = hasMonster(room.entities);
      if (monster) {
        tMask |= bit;
        allMonstersMask |= bit;
      }
      if (room.cleared) {
        initialClearedMask |= bit;
      }
      flatRooms.push({
        id: room.id,
        bit,
        towerIndex: ti,
        entities: room.entities,
        hasMonster: monster,
      });
    }
    towerMonsterMasks.push(tMask);
  }

  if ((initialClearedMask & allMonstersMask) === allMonstersMask) {
    return [];
  }

  // Dominance table: key = `${mask}|${shields}` -> best power seen
  const bestPower = new Map<string, number>();
  let visited = 0;

  function isTowerOpen(mask: number, ti: number): boolean {
    if (!towerLocked[ti]) return true;
    for (let prev = 0; prev < ti; prev++) {
      if ((mask & towerMonsterMasks[prev]) !== towerMonsterMasks[prev]) {
        return false;
      }
    }
    return true;
  }

  function dfs(mask: number, power: number, shields: number, path: string[]): string[] | null {
    if ((mask & allMonstersMask) === allMonstersMask) {
      return path;
    }
    if (visited >= maxStates) return null;
    visited += 1;

    const key = `${mask}|${shields}`;
    const prevBest = bestPower.get(key);
    if (prevBest !== undefined && prevBest >= power) {
      return null;
    }
    bestPower.set(key, power);

    // Gather valid next moves and sort by resulting power descending (heuristic speeds up DFS dramatically)
    const candidates: Array<{
      room: FlatRoom;
      nextPower: number;
      nextShields: number;
      nextMask: number;
      winsImmediately: boolean;
    }> = [];

    for (let i = 0; i < flatRooms.length; i++) {
      const room = flatRooms[i];
      if ((mask & room.bit) !== 0) continue;
      if (!isTowerOpen(mask, room.towerIndex)) continue;

      const res = resolveEntities(power, shields, room.entities);
      if (!res.survived) continue;

      const nextMask = mask | room.bit;
      const winsImmediately = (nextMask & allMonstersMask) === allMonstersMask;
      candidates.push({
        room,
        nextPower: res.power,
        nextShields: res.shields,
        nextMask,
        winsImmediately,
      });
    }

    // Immediate victory first; otherwise prefer higher power gain + shield gain
    candidates.sort((a, b) => {
      if (a.winsImmediately !== b.winsImmediately) return a.winsImmediately ? -1 : 1;
      const scoreA = a.nextPower + a.nextShields * 25;
      const scoreB = b.nextPower + b.nextShields * 25;
      return scoreB - scoreA;
    });

    for (const c of candidates) {
      path.push(c.room.id);
      const found = dfs(c.nextMask, c.nextPower, c.nextShields, path);
      if (found) return found;
      path.pop();
    }

    return null;
  }

  return dfs(initialClearedMask, state.heroPower, state.heroShields, []);
}

export function solveLevel(level: LevelDef, maxStates = 60000): string[] | null {
  return solveFromState(createGameState(level), maxStates);
}

export function getHintRoomId(state: GameState): string | null {
  const sol = solveFromState(state);
  if (!sol || sol.length === 0) return null;
  return sol[0];
}
