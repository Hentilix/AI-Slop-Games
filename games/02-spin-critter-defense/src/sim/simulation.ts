import {
  ATTACK_UPGRADE_BONUS,
  BASE_SUMMON_COST,
  BLADE_HALF_WIDTH,
  BLADE_INNER_RADIUS,
  CRYSTAL_LARGE_CHANCE,
  CRYSTAL_LARGE_HP,
  CRYSTAL_LARGE_VALUE,
  CRYSTAL_SMALL_HP,
  CRYSTAL_SMALL_VALUE,
  EGG_BASE_HP,
  EGG_SPAWN_CHANCE,
  getMutationChance,
  getPetTierSpec,
  getSummonCost,
  getUpgradeCost,
  HIT_FLASH_DURATION,
  isMutationSuccess,
  MAP_HEIGHT,
  MUTATION_ATTACK_MULTIPLIER,
  ROTATION_UPGRADE_BONUS,
  SIM_DT,
  SKILL_SPECS,
  VIEWBOX_WIDTH,
} from '../config/constants.ts';
import { getLevelConfig } from '../config/levels.ts';
import { SeededRng } from './rng.ts';
import type {
  Command,
  Enemy,
  EnemySpec,
  GameEvent,
  GameState,
  LevelConfig,
  LevelId,
  Pet,
  Point,
  ResourceItem,
} from './types.ts';

const TWO_PI = Math.PI * 2;
const ANGLE_EPS = 1e-9;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Exact closed-form half-angle for a finite blade segment [innerR, outerR]
 * with capsule hit radius `hitRadius = targetRadius + BLADE_HALF_WIDTH`
 * at distance `dist` from the pet center. Returns null when unreachable.
 */
export function computeBladeHitHalfAngle(
  dist: number,
  innerR: number,
  outerR: number,
  hitRadius: number,
): number | null {
  if (dist > outerR + hitRadius || dist + hitRadius < innerR) {
    return null;
  }
  if (dist <= hitRadius) {
    if (innerR <= hitRadius - dist) {
      return Math.PI;
    }
    const cosInner = (dist * dist + innerR * innerR - hitRadius * hitRadius) / (2 * dist * innerR);
    return Math.acos(clamp(cosInner, -1, 1));
  }
  const rTan = Math.sqrt(dist * dist - hitRadius * hitRadius);
  if (rTan > outerR) {
    const cosOuter = (dist * dist + outerR * outerR - hitRadius * hitRadius) / (2 * dist * outerR);
    return Math.acos(clamp(cosOuter, -1, 1));
  }
  if (rTan < innerR) {
    const cosInner = (dist * dist + innerR * innerR - hitRadius * hitRadius) / (2 * dist * innerR);
    return Math.acos(clamp(cosInner, -1, 1));
  }
  return Math.asin(clamp(hitRadius / dist, -1, 1));
}

interface PolylineData {
  points: Point[];
  cumulative: number[];
  totalLength: number;
}

interface ScheduledSpawn {
  timeRemaining: number;
  spec: EnemySpec;
  remaining: number;
  interval: number;
}

function buildPolyline(points: Point[]): PolylineData {
  const cumulative: number[] = [0];
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const dx = points[i].x - points[i - 1].x;
    const dy = points[i].y - points[i - 1].y;
    total += Math.hypot(dx, dy);
    cumulative.push(total);
  }
  return { points, cumulative, totalLength: total };
}

export function samplePolyline(poly: PolylineData, distance: number): Point {
  if (distance <= 0) {
    return { x: poly.points[0].x, y: poly.points[0].y };
  }
  if (distance >= poly.totalLength) {
    const last = poly.points[poly.points.length - 1];
    return { x: last.x, y: last.y };
  }
  for (let i = 1; i < poly.cumulative.length; i += 1) {
    const endDist = poly.cumulative[i];
    if (distance <= endDist) {
      const startDist = poly.cumulative[i - 1];
      const segLen = endDist - startDist;
      const t = segLen > 0 ? (distance - startDist) / segLen : 0;
      const a = poly.points[i - 1];
      const b = poly.points[i];
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      };
    }
  }
  const last = poly.points[poly.points.length - 1];
  return { x: last.x, y: last.y };
}

export class GameSimulation {
  private readonly level: LevelConfig;
  private readonly rng: SeededRng;
  private readonly enemyPoly: PolylineData;
  private readonly beltPolys: PolylineData[];
  private readonly _state: GameState;
  private events: GameEvent[] = [];

  private nextPetId = 1;
  private nextEnemyId = 1;
  private nextResourceId = 1;

  // Per-pet blade crossing memory: key = `${bladeIndex}:${targetKind}:${targetId}` -> last unwrapped crossing angle
  private readonly bladeHitMemory = new Map<number, Map<string, number>>();

  // Wave spawner internal state
  private activeWaveIndex = 0;
  private waveSpawners: ScheduledSpawn[] = [];
  private waveRestTimer = 0;
  private waitingForNextWave = false;
  private allWavesCompletedSpawning = false;

  // Integer-tick timers for zero floating-point drift on fixed SIM_DT steps
  private readonly cooldownTicks = { meteor: 0, freeze: 0, beltStop: 0 };
  private freezeTicks = 0;
  private beltStopTicks = 0;

  // Belt spawner internal state
  private beltSpawnTimer = 1.1;
  private nextBeltCursor = 0;
  private beltItemsSpawned = 0;

  constructor(levelId: LevelId, seed: number) {
    this.level = getLevelConfig(levelId);
    this.rng = new SeededRng(seed);
    this.enemyPoly = buildPolyline(this.level.enemyPath);
    this.beltPolys = this.level.belts.map((belt) => buildPolyline(belt));

    const initialPet: Pet = {
      id: this.nextPetId++,
      tier: 1,
      slotId: this.level.initialSlotIndex,
      angle: 0,
      attackMultiplier: 1,
      variant: 'normal',
    };
    this.bladeHitMemory.set(initialPet.id, new Map());

    this._state = {
      phase: 'running',
      tick: 0,
      elapsed: 0,
      levelId,
      wave: 1,
      totalWaves: this.level.waves.length,
      bossSpawned: false,
      bossDefeated: false,
      baseHp: this.level.baseMaxHp,
      maxBaseHp: this.level.baseMaxHp,
      crystals: this.level.startingCrystals,
      pets: [initialPet],
      enemies: [],
      resources: [],
      upgrades: { attack: 0, rotation: 0 },
      cooldowns: { meteor: 0, freeze: 0, beltStop: 0 },
      activeEffects: { freezeRemaining: 0, beltStopRemaining: 0 },
      evolutionCount: 0,
      pendingEvolution: null,
      stars: 0,
      summonCount: 0,
      summonCost: getSummonCost(0),
      attackUpgradeCost: getUpgradeCost(0),
      rotationUpgradeCost: getUpgradeCost(0),
      kills: 0,
      eggsHatched: 0,
      crystalsBroken: 0,
    };

    this.startWave(0);
  }

  public get state(): Readonly<GameState> {
    return this._state;
  }

  public drainEvents(): GameEvent[] {
    if (this.events.length === 0) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  public dispatch(command: Command): boolean {
    switch (command.type) {
      case 'pause':
        if (this._state.phase !== 'running') return false;
        this._state.phase = 'paused';
        return true;

      case 'resume':
        if (this._state.phase !== 'paused') return false;
        this._state.phase = 'running';
        return true;

      case 'drop':
        return this.handleDrop(command.petId, command.slotId);

      case 'evolve':
        return this.handleEvolve(command.choice);

      case 'summon':
        return this.handleSummon();

      case 'upgrade':
        return this.handleUpgrade(command.stat);

      case 'cast':
        return this.handleCast(command.skill, command.target);
    }
  }

  public step(dt: number): void {
    if (this._state.phase !== 'running' || !Number.isFinite(dt) || dt <= 0) {
      return;
    }

    this._state.tick += 1;
    this._state.elapsed += dt;

    const enemiesFrozen = this.freezeTicks > 0;
    const beltsStopped = this.beltStopTicks > 0;

    // 1. Decay cooldowns & active status effects using exact tick steps (no 1e-14 float residual)
    const tickDelta = Math.abs(dt - SIM_DT) <= 1e-9 ? 1 : dt / SIM_DT;
    this.cooldownTicks.meteor = this.decayTicks(this.cooldownTicks.meteor, tickDelta);
    this.cooldownTicks.freeze = this.decayTicks(this.cooldownTicks.freeze, tickDelta);
    this.cooldownTicks.beltStop = this.decayTicks(this.cooldownTicks.beltStop, tickDelta);
    this.freezeTicks = this.decayTicks(this.freezeTicks, tickDelta);
    this.beltStopTicks = this.decayTicks(this.beltStopTicks, tickDelta);

    this._state.cooldowns.meteor = this.cooldownTicks.meteor * SIM_DT;
    this._state.cooldowns.freeze = this.cooldownTicks.freeze * SIM_DT;
    this._state.cooldowns.beltStop = this.cooldownTicks.beltStop * SIM_DT;
    this._state.activeEffects.freezeRemaining = this.freezeTicks * SIM_DT;
    this._state.activeEffects.beltStopRemaining = this.beltStopTicks * SIM_DT;

    // 2. Spawn enemies (unaffected by beltStop)
    this.stepEnemySpawning(dt);

    // 3. Spawn belt resources (frozen during beltStop)
    if (!beltsStopped) {
      this.stepBeltSpawning(dt);
    }

    // 4. Advance positions along paths (do not settle end-of-path before blade hits)
    for (const enemy of this._state.enemies) {
      if (enemy.hitFlash > 0) {
        enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
      }
      if (!enemiesFrozen) {
        enemy.distance += enemy.speed * dt;
        const pos = samplePolyline(this.enemyPoly, enemy.distance);
        enemy.x = pos.x;
        enemy.y = pos.y;
      }
    }

    for (const res of this._state.resources) {
      if (res.hitFlash > 0) {
        res.hitFlash = Math.max(0, res.hitFlash - dt);
      }
      if (!beltsStopped) {
        res.distance += res.speed * dt;
        const pos = samplePolyline(this.beltPolys[res.beltIndex], res.distance);
        res.x = pos.x;
        res.y = pos.y;
      }
    }

    // 5. Rotate deployed pets and resolve swept-sector blade hits on enemies & resources
    this.stepBladeCombat(dt);

    // 6. Remove dead enemies and broken resources before end-of-path settlement
    if (this._state.enemies.some((e) => e.hp <= 0)) {
      this._state.enemies = this._state.enemies.filter((e) => e.hp > 0);
    }
    if (this._state.resources.some((r) => r.hp <= 0)) {
      this._state.resources = this._state.resources.filter((r) => r.hp > 0);
    }

    // 7. Settle survivors reaching path end (enemies hit base; resources shredded by spikes)
    this.settlePathArrivals();

    // 8. Check terminal win/loss states
    if (this._state.baseHp <= 0) {
      this._state.baseHp = 0;
      this._state.phase = 'lost';
      this._state.stars = 0;
      this.events.push({ type: 'gameLost' });
      return;
    }

    this.checkVictory();
  }

  private checkVictory(): boolean {
    if (
      this._state.phase === 'running' &&
      this.allWavesCompletedSpawning &&
      this._state.bossSpawned &&
      this._state.enemies.length === 0 &&
      this._state.baseHp > 0
    ) {
      this._state.phase = 'won';
      this._state.stars = this.computeStars();
      this.events.push({
        type: 'gameWon',
        stars: this._state.stars,
        baseHp: this._state.baseHp,
        maxBaseHp: this._state.maxBaseHp,
      });
      return true;
    }
    return false;
  }

  private decayTicks(current: number, delta: number): number {
    const next = current - delta;
    return next <= 1e-9 ? 0 : next;
  }

  private computeStars(): number {
    if (this._state.baseHp >= this._state.maxBaseHp) return 3;
    if (this._state.baseHp >= this._state.maxBaseHp / 2) return 2;
    return 1;
  }

  private startWave(index: number): void {
    this.activeWaveIndex = index;
    const wave = this.level.waves[index];
    this._state.wave = wave.index;
    this.waveSpawners = wave.groups.map((g) => ({
      timeRemaining: g.delay,
      spec: g.spec,
      remaining: g.count,
      interval: g.interval,
    }));
    this.waitingForNextWave = false;
    this.waveRestTimer = wave.restAfter;
    this.events.push({
      type: 'waveStarted',
      wave: wave.index,
      totalWaves: this.level.waves.length,
    });
  }

  private spawnBoss(): void {
    this.spawnEnemy(this.level.boss);
    this._state.bossSpawned = true;
    const start = this.level.enemyPath[0];
    this.events.push({
      type: 'bossSpawned',
      name: this.level.boss.name,
      x: start.x,
      y: start.y,
    });
  }

  private stepEnemySpawning(dt: number): void {
    if (this.allWavesCompletedSpawning) {
      // Boss spawns ONLY after all normal-wave enemies have been settled
      if (!this._state.bossSpawned && this._state.enemies.length === 0) {
        this.spawnBoss();
      }
      return;
    }

    if (this.waitingForNextWave) {
      this.waveRestTimer -= dt;
      if (this.waveRestTimer <= 0 || this._state.enemies.length === 0) {
        const nextIdx = this.activeWaveIndex + 1;
        if (nextIdx < this.level.waves.length) {
          this.startWave(nextIdx);
        } else {
          this.allWavesCompletedSpawning = true;
          if (this._state.enemies.length === 0) {
            this.spawnBoss();
          }
        }
      }
      return;
    }

    let anyRemaining = false;
    for (const spawner of this.waveSpawners) {
      if (spawner.remaining <= 0) continue;
      spawner.timeRemaining -= dt;
      while (spawner.remaining > 0 && spawner.timeRemaining <= 0) {
        this.spawnEnemy(spawner.spec);
        spawner.remaining -= 1;
        spawner.timeRemaining += spawner.interval;
      }
      if (spawner.remaining > 0) {
        anyRemaining = true;
      }
    }

    if (!anyRemaining) {
      this.waitingForNextWave = true;
    }
  }

  private spawnEnemy(spec: EnemySpec): void {
    const start = this.level.enemyPath[0];
    this._state.enemies.push({
      id: this.nextEnemyId++,
      kind: spec.kind,
      name: spec.name,
      x: start.x,
      y: start.y,
      distance: 0,
      hp: spec.maxHp,
      maxHp: spec.maxHp,
      speed: spec.speed,
      radius: spec.radius,
      baseDamage: spec.baseDamage,
      crystalReward: spec.crystalReward,
      armor: spec.armor,
      hitFlash: 0,
    });
  }

  private stepBeltSpawning(dt: number): void {
    this.beltSpawnTimer -= dt;
    while (this.beltSpawnTimer <= 0) {
      this.spawnResource();
      this.beltSpawnTimer += this.level.beltSpawnInterval;
    }
  }

  private spawnResource(): void {
    const beltIndex = this.nextBeltCursor % this.level.belts.length;
    this.nextBeltCursor += 1;
    this.beltItemsSpawned += 1;

    const start = this.level.belts[beltIndex][0];
    // First belt item is always an egg to teach hatching & merging immediately
    const isEgg = this.beltItemsSpawned === 1 ? true : this.rng.next() < EGG_SPAWN_CHANCE;
    const waveScale = 1 + (this._state.wave - 1) * 0.08;

    if (isEgg) {
      const hp = Math.round(EGG_BASE_HP * (1 + (this._state.levelId - 1) * 0.15));
      this._state.resources.push({
        id: this.nextResourceId++,
        kind: 'egg',
        beltIndex,
        x: start.x,
        y: start.y,
        distance: 0,
        hp,
        maxHp: hp,
        speed: this.level.beltSpeed,
        radius: 17,
        crystalValue: 0,
        hitFlash: 0,
      });
    } else {
      const isLarge = this.rng.next() < CRYSTAL_LARGE_CHANCE;
      const baseHp = isLarge ? CRYSTAL_LARGE_HP : CRYSTAL_SMALL_HP;
      const baseVal = isLarge ? CRYSTAL_LARGE_VALUE : CRYSTAL_SMALL_VALUE;
      const hp = Math.round(baseHp * waveScale);
      const crystalValue = Math.round(baseVal * (1 + (this._state.wave - 1) * 0.04));
      this._state.resources.push({
        id: this.nextResourceId++,
        kind: 'crystal',
        beltIndex,
        x: start.x,
        y: start.y,
        distance: 0,
        hp,
        maxHp: hp,
        speed: this.level.beltSpeed,
        radius: isLarge ? 19 : 16,
        crystalValue,
        hitFlash: 0,
      });
    }
  }

  private stepBladeCombat(dt: number): void {
    const attackScale = 1 + ATTACK_UPGRADE_BONUS * this._state.upgrades.attack;
    const rotationScale = 1 + ROTATION_UPGRADE_BONUS * this._state.upgrades.rotation;

    // Snapshot pets array because hatching an egg during combat appends a new pet
    const deployedPets = this._state.pets.filter((p) => p.slotId !== null);

    for (const pet of deployedPets) {
      const slotId = pet.slotId;
      if (slotId === null) continue;
      const slotPos = this.level.slots[slotId];
      const spec = getPetTierSpec(pet.tier, pet.variant);
      const prevAngle = pet.angle;
      const deltaAngle = spec.baseAngularSpeed * rotationScale * dt;
      const newAngle = prevAngle + deltaAngle;
      pet.angle = newAngle;

      const rawDamage = Math.round(spec.baseDamage * pet.attackMultiplier * attackScale);
      let memory = this.bladeHitMemory.get(pet.id);
      if (!memory) {
        memory = new Map();
        this.bladeHitMemory.set(pet.id, memory);
      }

      for (let b = 0; b < spec.bladeCount; b += 1) {
        const bladeOffset = (b * TWO_PI) / spec.bladeCount;
        const a0 = prevAngle + bladeOffset;
        const a1 = newAngle + bladeOffset;

        // Shared swept-sector hit logic for enemies
        for (const enemy of this._state.enemies) {
          if (enemy.hp <= 0) continue;
          const hits = this.countSweptBladeHits(
            slotPos,
            spec.orbitRadius,
            a0,
            a1,
            enemy.x,
            enemy.y,
            enemy.radius,
            `${b}:e:${enemy.id}`,
            memory,
          );
          if (hits > 0) {
            const effectiveDamage = Math.max(2, rawDamage - enemy.armor) * hits;
            this.damageEnemy(enemy, effectiveDamage, pet.tier);
          }
        }

        // Shared swept-sector hit logic for belt resources
        for (const res of this._state.resources) {
          if (res.hp <= 0) continue;
          const hits = this.countSweptBladeHits(
            slotPos,
            spec.orbitRadius,
            a0,
            a1,
            res.x,
            res.y,
            res.radius,
            `${b}:r:${res.id}`,
            memory,
          );
          if (hits > 0) {
            const effectiveDamage = rawDamage * hits;
            this.damageResource(res, effectiveDamage, pet.tier);
          }
        }
      }
    }
  }

  /**
   * Computes how many distinct revolution crossings occur when a blade sweeps
   * monotonically from unwrapped angle a0 to a1 across a target circle.
   * Deduplicates strictly by the blade's own cumulative rotation angle (>= 2*PI),
   * so moving or swapping slots can never hit the same target twice within one revolution.
   */
  private countSweptBladeHits(
    origin: Point,
    orbitRadius: number,
    a0: number,
    a1: number,
    tx: number,
    ty: number,
    targetRadius: number,
    memoryKey: string,
    memory: Map<string, number>,
  ): number {
    const dx = tx - origin.x;
    const dy = ty - origin.y;
    const dist = Math.hypot(dx, dy);
    const hitRadius = targetRadius + BLADE_HALF_WIDTH;

    const halfAngle = computeBladeHitHalfAngle(dist, BLADE_INNER_RADIUS, orbitRadius, hitRadius);
    if (halfAngle === null) return 0;

    const targetAngle = Math.atan2(dy, dx);

    const kMin = Math.ceil((a0 - targetAngle - halfAngle) / TWO_PI);
    const kMax = Math.floor((a1 - targetAngle + halfAngle) / TWO_PI);
    if (kMin > kMax) return 0;

    let hitCount = 0;
    let lastHitAngle = memory.get(memoryKey);

    for (let k = kMin; k <= kMax; k += 1) {
      const sectorStart = targetAngle - halfAngle + k * TWO_PI;
      const sectorEnd = targetAngle + halfAngle + k * TWO_PI;
      const overlapStart = Math.max(a0, sectorStart);
      const overlapEnd = Math.min(a1, sectorEnd);
      if (overlapEnd < overlapStart) continue;

      if (lastHitAngle === undefined) {
        hitCount += 1;
        lastHitAngle = overlapStart;
      } else if (overlapEnd - lastHitAngle >= TWO_PI - ANGLE_EPS) {
        hitCount += 1;
        lastHitAngle = Math.min(overlapEnd, Math.max(overlapStart, lastHitAngle + TWO_PI));
      }
    }

    if (hitCount > 0 && lastHitAngle !== undefined) {
      memory.set(memoryKey, lastHitAngle);
    }

    return hitCount;
  }

  private damageEnemy(enemy: Enemy, damage: number, petTier: number): void {
    if (enemy.hp <= 0) return;
    enemy.hp -= damage;
    enemy.hitFlash = HIT_FLASH_DURATION;
    this.events.push({
      type: 'bladeHit',
      targetKind: 'enemy',
      targetId: enemy.id,
      x: enemy.x,
      y: enemy.y,
      damage,
      petTier,
    });
    if (enemy.hp <= 0) {
      enemy.hp = 0;
      this._state.crystals += enemy.crystalReward;
      this._state.kills += 1;
      if (enemy.kind === 'boss') {
        this._state.bossDefeated = true;
      }
      this.events.push({
        type: 'enemyKilled',
        enemyId: enemy.id,
        kind: enemy.kind,
        x: enemy.x,
        y: enemy.y,
        reward: enemy.crystalReward,
      });
    }
  }

  private damageResource(res: ResourceItem, damage: number, petTier: number): void {
    if (res.hp <= 0) return;
    res.hp -= damage;
    res.hitFlash = HIT_FLASH_DURATION;
    this.events.push({
      type: 'bladeHit',
      targetKind: 'resource',
      targetId: res.id,
      x: res.x,
      y: res.y,
      damage,
      petTier,
    });
    if (res.hp <= 0) {
      res.hp = 0;
      if (res.kind === 'egg') {
        const slotId = this.findFirstEmptySlot();
        const pet = this.createPet(1, slotId, 1, 'normal');
        this._state.eggsHatched += 1;
        this.events.push({
          type: 'eggHatched',
          resourceId: res.id,
          petId: pet.id,
          slotId,
          x: res.x,
          y: res.y,
        });
      } else {
        this._state.crystals += res.crystalValue;
        this._state.crystalsBroken += 1;
        this.events.push({
          type: 'crystalBroken',
          resourceId: res.id,
          amount: res.crystalValue,
          x: res.x,
          y: res.y,
        });
      }
    }
  }

  private settlePathArrivals(): void {
    const survivingEnemies: Enemy[] = [];
    for (const enemy of this._state.enemies) {
      if (enemy.distance >= this.enemyPoly.totalLength) {
        this._state.baseHp = Math.max(0, this._state.baseHp - enemy.baseDamage);
        this.events.push({
          type: 'baseHit',
          enemyId: enemy.id,
          kind: enemy.kind,
          damage: enemy.baseDamage,
          x: enemy.x,
          y: enemy.y,
        });
      } else {
        survivingEnemies.push(enemy);
      }
    }
    this._state.enemies = survivingEnemies;

    const survivingResources: ResourceItem[] = [];
    for (const res of this._state.resources) {
      const beltLen = this.beltPolys[res.beltIndex].totalLength;
      if (res.distance >= beltLen) {
        this.events.push({
          type: 'resourceDestroyed',
          resourceId: res.id,
          kind: res.kind,
          x: res.x,
          y: res.y,
        });
      } else {
        survivingResources.push(res);
      }
    }
    this._state.resources = survivingResources;
  }

  private findFirstEmptySlot(): number | null {
    const occupied = new Set<number>();
    for (const pet of this._state.pets) {
      if (pet.slotId !== null) {
        occupied.add(pet.slotId);
      }
    }
    for (let i = 0; i < this.level.slots.length; i += 1) {
      if (!occupied.has(i)) {
        return i;
      }
    }
    return null;
  }

  private createPet(tier: number, slotId: number | null, attackMultiplier: number, variant: Pet['variant']): Pet {
    const pet: Pet = {
      id: this.nextPetId++,
      tier,
      slotId,
      angle: 0,
      attackMultiplier,
      variant,
    };
    this._state.pets.push(pet);
    this.bladeHitMemory.set(pet.id, new Map());
    return pet;
  }

  private handleDrop(petId: number, slotId: number): boolean {
    if (this._state.phase !== 'running') return false;
    if (!Number.isInteger(slotId) || slotId < 0 || slotId >= this.level.slots.length) {
      return false;
    }

    const sourcePet = this._state.pets.find((p) => p.id === petId);
    if (!sourcePet) return false;
    if (sourcePet.slotId === slotId) return false;

    const targetPet = this._state.pets.find((p) => p.slotId === slotId);

    // Case 1: Empty slot -> move (preserve bladeHitMemory so round-trip moves cannot bypass per-revolution dedup)
    if (!targetPet) {
      sourcePet.slotId = slotId;
      this.events.push({ type: 'petMoved', petId: sourcePet.id, slotId });
      return true;
    }

    // Case 2: Different tier -> swap (preserve bladeHitMemory for both pets)
    if (targetPet.tier !== sourcePet.tier) {
      const prevSourceSlot = sourcePet.slotId;
      sourcePet.slotId = slotId;
      targetPet.slotId = prevSourceSlot;
      this.events.push({ type: 'petSwapped', petIdA: sourcePet.id, petIdB: targetPet.id });
      return true;
    }

    // Case 3: Same tier < 4 -> direct merge (preserve hit memory for matching-phase blades)
    if (sourcePet.tier < 4) {
      const prevBladeCount = getPetTierSpec(targetPet.tier, targetPet.variant).bladeCount;
      const nextTier = targetPet.tier + 1;
      const nextBladeCount = getPetTierSpec(nextTier, 'normal').bladeCount;
      this._state.pets = this._state.pets.filter((p) => p.id !== sourcePet.id);
      this.bladeHitMemory.delete(sourcePet.id);
      targetPet.tier = nextTier;
      targetPet.attackMultiplier = 1;
      targetPet.variant = 'normal';
      this.bladeHitMemory.set(
        targetPet.id,
        this.remapBladeHitMemory(this.bladeHitMemory.get(targetPet.id), prevBladeCount, nextBladeCount),
      );
      const pos = this.level.slots[slotId];
      this.events.push({
        type: 'petMerged',
        petId: targetPet.id,
        tier: nextTier,
        slotId,
        x: pos.x,
        y: pos.y,
      });
      return true;
    }

    // Case 4: Same tier >= 4 -> lock two materials and enter evolving phase
    const mutationChance = getMutationChance(this._state.evolutionCount);
    this._state.pendingEvolution = {
      sourcePetId: sourcePet.id,
      targetPetId: targetPet.id,
      slotId,
      tier: sourcePet.tier,
      mutationChance,
    };
    this._state.phase = 'evolving';
    this.events.push({
      type: 'evolutionPrompted',
      tier: sourcePet.tier,
      slotId,
      mutationChance,
    });
    return true;
  }

  private remapBladeHitMemory(
    oldMem: Map<string, number> | undefined,
    prevBladeCount: number,
    nextBladeCount: number,
  ): Map<string, number> {
    const nextMem = new Map<string, number>();
    if (!oldMem || oldMem.size === 0) return nextMem;

    const indexMap = new Map<number, number>();
    for (let ob = 0; ob < prevBladeCount; ob += 1) {
      const oldOffset = (ob * TWO_PI) / prevBladeCount;
      for (let nb = 0; nb < nextBladeCount; nb += 1) {
        const newOffset = (nb * TWO_PI) / nextBladeCount;
        if (Math.abs(newOffset - oldOffset) <= 1e-9) {
          indexMap.set(ob, nb);
          break;
        }
      }
    }

    for (const [key, lastHitAngle] of oldMem) {
      const colon = key.indexOf(':');
      if (colon === -1) continue;
      const ob = Number(key.slice(0, colon));
      const nb = indexMap.get(ob);
      if (nb !== undefined) {
        nextMem.set(`${nb}${key.slice(colon)}`, lastHitAngle);
      }
    }
    return nextMem;
  }

  private handleEvolve(choice: 'safe' | 'mutation'): boolean {
    if (this._state.phase !== 'evolving' || this._state.pendingEvolution === null) {
      return false;
    }

    const pending = this._state.pendingEvolution;
    const evolutionIndex = this._state.evolutionCount;

    // Clear lock first so evolution settles exactly once
    this._state.pendingEvolution = null;
    this._state.evolutionCount += 1;

    // Remove the two locked material pets
    this._state.pets = this._state.pets.filter(
      (p) => p.id !== pending.sourcePetId && p.id !== pending.targetPetId,
    );
    this.bladeHitMemory.delete(pending.sourcePetId);
    this.bladeHitMemory.delete(pending.targetPetId);

    const pos = this.level.slots[pending.slotId];

    if (choice === 'safe') {
      const evolved = this.createPet(pending.tier + 1, pending.slotId, 1, 'safe');
      this._state.phase = 'running';
      this.events.push({
        type: 'evolutionResolved',
        choice,
        outcome: 'safe',
        petId: evolved.id,
        tier: evolved.tier,
        slotId: pending.slotId,
        refund: 0,
        x: pos.x,
        y: pos.y,
      });
      return true;
    }

    const roll = this.rng.next();
    if (isMutationSuccess(roll, evolutionIndex)) {
      const evolved = this.createPet(
        pending.tier + 1,
        pending.slotId,
        MUTATION_ATTACK_MULTIPLIER,
        'mutation',
      );
      this._state.phase = 'running';
      this.events.push({
        type: 'evolutionResolved',
        choice,
        outcome: 'mutation_success',
        petId: evolved.id,
        tier: evolved.tier,
        slotId: pending.slotId,
        refund: 0,
        x: pos.x,
        y: pos.y,
      });
      return true;
    }

    // Mutation failed: produce tier - 1 pet + refund one base summon cost
    const downgradedTier = Math.max(1, pending.tier - 1);
    const downgraded = this.createPet(downgradedTier, pending.slotId, 1, 'normal');
    const refund = BASE_SUMMON_COST;
    this._state.crystals += refund;
    this._state.phase = 'running';
    this.events.push({
      type: 'evolutionResolved',
      choice,
      outcome: 'mutation_fail',
      petId: downgraded.id,
      tier: downgraded.tier,
      slotId: pending.slotId,
      refund,
      x: pos.x,
      y: pos.y,
    });
    return true;
  }

  private handleSummon(): boolean {
    if (this._state.phase !== 'running') return false;
    const cost = this._state.summonCost;
    if (this._state.crystals < cost) return false;

    this._state.crystals -= cost;
    this._state.summonCount += 1;
    this._state.summonCost = getSummonCost(this._state.summonCount);

    const slotId = this.findFirstEmptySlot();
    const pet = this.createPet(1, slotId, 1, 'normal');
    this.events.push({
      type: 'petSummoned',
      petId: pet.id,
      slotId,
      cost,
    });
    return true;
  }

  private handleUpgrade(stat: 'attack' | 'rotation'): boolean {
    if (this._state.phase !== 'running') return false;
    const currentLevel = this._state.upgrades[stat];
    const cost = getUpgradeCost(currentLevel);
    if (this._state.crystals < cost) return false;

    this._state.crystals -= cost;
    const nextLevel = currentLevel + 1;
    this._state.upgrades[stat] = nextLevel;
    if (stat === 'attack') {
      this._state.attackUpgradeCost = getUpgradeCost(nextLevel);
    } else {
      this._state.rotationUpgradeCost = getUpgradeCost(nextLevel);
    }
    this.events.push({ type: 'upgraded', stat, level: nextLevel, cost });
    return true;
  }

  private handleCast(skill: 'meteor' | 'freeze' | 'beltStop', target?: Point): boolean {
    if (this._state.phase !== 'running') return false;
    const spec = SKILL_SPECS[skill];
    if (this._state.cooldowns[skill] > 0) return false;
    if (this._state.crystals < spec.cost) return false;

    if (skill === 'meteor' && target !== undefined) {
      if (
        !Number.isFinite(target.x) ||
        !Number.isFinite(target.y) ||
        target.x < 0 ||
        target.x > VIEWBOX_WIDTH ||
        target.y < 0 ||
        target.y > MAP_HEIGHT
      ) {
        return false;
      }
    }

    this._state.crystals -= spec.cost;
    this.cooldownTicks[skill] = Math.round(spec.cooldown / SIM_DT);
    this._state.cooldowns[skill] = this.cooldownTicks[skill] * SIM_DT;

    if (skill === 'meteor') {
      const impactPoint = target ?? this.pickDefaultMeteorTarget();
      const radius = spec.radius ?? 120;
      const attackScale = 1 + ATTACK_UPGRADE_BONUS * this._state.upgrades.attack;
      const damage = Math.round((spec.baseDamage ?? 110) * attackScale);
      let hits = 0;

      for (const enemy of this._state.enemies) {
        if (enemy.hp <= 0) continue;
        const dist = Math.hypot(enemy.x - impactPoint.x, enemy.y - impactPoint.y);
        if (dist <= radius + enemy.radius) {
          hits += 1;
          this.damageEnemy(enemy, damage, 5);
        }
      }
      if (this._state.enemies.some((e) => e.hp <= 0)) {
        this._state.enemies = this._state.enemies.filter((e) => e.hp > 0);
      }
      this.events.push({
        type: 'skillCast',
        skill,
        x: impactPoint.x,
        y: impactPoint.y,
        radius,
        hits,
      });
      this.checkVictory();
      return true;
    }

    if (skill === 'freeze') {
      const durationTicks = Math.round((spec.duration ?? 4.5) / SIM_DT);
      this.freezeTicks = Math.max(this.freezeTicks, durationTicks);
      this._state.activeEffects.freezeRemaining = this.freezeTicks * SIM_DT;
      this.events.push({ type: 'skillCast', skill });
      return true;
    }

    const durationTicks = Math.round((spec.duration ?? 5.0) / SIM_DT);
    this.beltStopTicks = Math.max(this.beltStopTicks, durationTicks);
    this._state.activeEffects.beltStopRemaining = this.beltStopTicks * SIM_DT;
    this.events.push({ type: 'skillCast', skill });
    return true;
  }

  private pickDefaultMeteorTarget(): Point {
    let frontEnemy: Enemy | null = null;
    for (const enemy of this._state.enemies) {
      if (enemy.hp > 0 && (!frontEnemy || enemy.distance > frontEnemy.distance)) {
        frontEnemy = enemy;
      }
    }
    if (frontEnemy) {
      return { x: frontEnemy.x, y: frontEnemy.y };
    }
    return samplePolyline(this.enemyPoly, this.enemyPoly.totalLength * 0.5);
  }
}
