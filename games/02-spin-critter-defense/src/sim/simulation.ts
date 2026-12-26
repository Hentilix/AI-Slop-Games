import {
  BASE_CRIT_CHANCE,
  BENCH_Y,
  BLADE_HALF_WIDTH,
  BLADE_INNER_RADIUS,
  createEmptyEnhancements,
  EGG_RADIUS,
  ENHANCE_AFFIX_STATS,
  ENHANCE_MUTATION_CHANCE,
  ENHANCE_MUTATION_RANGES,
  ENHANCE_NORMAL_RANGES,
  FRENZY_DURATION_TICKS,
  getEnhanceCost,
  getEnhanceSuccessRate,
  getMutationChance,
  getPetEffectiveStats,
  getPetTierSpec,
  HIT_FLASH_DURATION,
  isMutationSuccess,
  KNOCKBACK_DISTANCE,
  MAP_HEIGHT,
  MAX_CRIT_CHANCE,
  MAX_ENHANCE_PER_TIER,
  MUTATION_ATTACK_MULTIPLIER,
  MUTATION_FAIL_REFUND,
  SIM_DT,
  SKILL_SPECS,
  SLOW_DURATION_TICKS,
  SLOW_SPEED_FACTOR,
  VIEWBOX_WIDTH,
} from '../config/constants.ts';
import { getLevelConfig } from '../config/levels.ts';
import { SeededRng } from './rng.ts';
import type {
  Command,
  Enemy,
  EnemySpec,
  EnhanceAffix,
  EnhanceAffixStat,
  GameEvent,
  GameState,
  LevelConfig,
  LevelId,
  Pet,
  PetEgg,
  PetEnhancements,
  Point,
  Skill,
} from './types.ts';

const TWO_PI = Math.PI * 2;
const ANGLE_EPS = 1e-9;
const MAX_CRIT_BONUS = Number((MAX_CRIT_CHANCE - BASE_CRIT_CHANCE).toFixed(4));

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round4(v: number): number {
  return Number(v.toFixed(4));
}

function mergeEnhancements(a: PetEnhancements, b: PetEnhancements): PetEnhancements {
  return {
    attackBonus: round4(a.attackBonus + b.attackBonus),
    speedBonus: round4(a.speedBonus + b.speedBonus),
    critChanceBonus: Math.min(MAX_CRIT_BONUS, round4(a.critChanceBonus + b.critChanceBonus)),
    critMultiplierBonus: round4(a.critMultiplierBonus + b.critMultiplierBonus),
    totalSuccesses: a.totalSuccesses + b.totalSuccesses,
  };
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
  private readonly _state: GameState;
  private events: GameEvent[] = [];

  private nextPetId = 1;
  private nextEnemyId = 1;
  private nextEggId = 1;

  // Per-pet blade crossing memory: key = `${bladeIndex}:${targetKind}:${targetId}` -> last unwrapped crossing angle
  private readonly bladeHitMemory = new Map<number, Map<string, number>>();

  // Wave spawner internal state
  private activeWaveIndex = 0;
  private waveSpawners: ScheduledSpawn[] = [];
  private waveRestTimer = 0;
  private waitingForNextWave = false;
  private allWavesCompletedSpawning = false;

  // Strictly integer-tick timers for zero floating-point drift on fixed SIM_DT steps
  private readonly cooldownTicks: Record<Skill, number> = {
    knockback: 0,
    slow: 0,
    meteor: 0,
    frenzy: 0,
  };
  private slowTicks = 0;
  private frenzyTicks = 0;
  private eggSpawnTicks: number;

  constructor(levelId: LevelId, seed: number) {
    this.level = getLevelConfig(levelId);
    this.rng = new SeededRng(seed);
    this.enemyPoly = buildPolyline(this.level.enemyPath);
    this.eggSpawnTicks = this.level.eggFirstSpawnTicks;

    const initialPets: Pet[] = this.level.initialSlots.map((slotId) => {
      const pet: Pet = {
        id: this.nextPetId++,
        tier: 1,
        slotId,
        angle: 0,
        attackMultiplier: 1,
        variant: 'normal',
        enhanceCountAtTier: 0,
        enhancements: createEmptyEnhancements(),
      };
      this.bladeHitMemory.set(pet.id, new Map());
      return pet;
    });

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
      totalCrystalsEarned: 0,
      pets: initialPets,
      enemies: [],
      eggs: [],
      cooldowns: { knockback: 0, slow: 0, meteor: 0, frenzy: 0 },
      cooldownTicks: { knockback: 0, slow: 0, meteor: 0, frenzy: 0 },
      activeEffects: {
        slowRemaining: 0,
        slowTicks: 0,
        frenzyRemaining: 0,
        frenzyTicks: 0,
      },
      evolutionCount: 0,
      pendingEvolution: null,
      stars: 0,
      kills: 0,
      eggsHatched: 0,
      eggsMissed: 0,
      enhanceAttempts: 0,
      enhanceSuccesses: 0,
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

      case 'enhance':
        return this.handleEnhance(command.petId);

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

    const slowActive = this.slowTicks > 0;
    const frenzyActive = this.frenzyTicks > 0;

    // 1. Decay all cooldowns & active status effects with exact integer ticks on SIM_DT
    const tickDelta = Math.abs(dt - SIM_DT) <= 1e-9 ? 1 : Math.max(1, Math.round(dt / SIM_DT));
    this.cooldownTicks.knockback = Math.max(0, this.cooldownTicks.knockback - tickDelta);
    this.cooldownTicks.slow = Math.max(0, this.cooldownTicks.slow - tickDelta);
    this.cooldownTicks.meteor = Math.max(0, this.cooldownTicks.meteor - tickDelta);
    this.cooldownTicks.frenzy = Math.max(0, this.cooldownTicks.frenzy - tickDelta);
    this.slowTicks = Math.max(0, this.slowTicks - tickDelta);
    this.frenzyTicks = Math.max(0, this.frenzyTicks - tickDelta);

    this.syncTimersToState();

    // 2. Spawn enemies along single track
    this.stepEnemySpawning(dt);

    // 3. Spawn pet eggs along the same single track using integer ticks
    this.stepEggSpawning(tickDelta);

    // 4. Advance enemy & egg positions along shared enemyPoly (never settle end-of-path before blade combat)
    const enemySpeedScale = slowActive ? SLOW_SPEED_FACTOR : 1;
    for (const enemy of this._state.enemies) {
      if (enemy.hitFlash > 0) {
        enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
      }
      enemy.distance += enemy.speed * enemySpeedScale * dt;
      const pos = samplePolyline(this.enemyPoly, enemy.distance);
      enemy.x = pos.x;
      enemy.y = pos.y;
    }

    // Pet eggs are unaffected by slow
    for (const egg of this._state.eggs) {
      if (egg.hitFlash > 0) {
        egg.hitFlash = Math.max(0, egg.hitFlash - dt);
      }
      egg.distance += egg.speed * dt;
      const pos = samplePolyline(this.enemyPoly, egg.distance);
      egg.x = pos.x;
      egg.y = pos.y;
    }

    // 5. Rotate deployed pets and resolve swept-sector blade combat against enemies & eggs
    this.stepBladeCombat(dt, frenzyActive);

    // 6. Remove killed enemies and hatched eggs BEFORE end-of-path arrival settlement
    if (this._state.enemies.some((e) => e.hp <= 0)) {
      this._state.enemies = this._state.enemies.filter((e) => e.hp > 0);
    }
    if (this._state.eggs.some((egg) => egg.hp <= 0)) {
      this._state.eggs = this._state.eggs.filter((egg) => egg.hp > 0);
    }

    // 7. Settle survivors reaching path end (enemies hit base; eggs shatter harmlessly)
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

  private syncTimersToState(): void {
    this._state.cooldownTicks.knockback = this.cooldownTicks.knockback;
    this._state.cooldownTicks.slow = this.cooldownTicks.slow;
    this._state.cooldownTicks.meteor = this.cooldownTicks.meteor;
    this._state.cooldownTicks.frenzy = this.cooldownTicks.frenzy;

    this._state.cooldowns.knockback = this.cooldownTicks.knockback * SIM_DT;
    this._state.cooldowns.slow = this.cooldownTicks.slow * SIM_DT;
    this._state.cooldowns.meteor = this.cooldownTicks.meteor * SIM_DT;
    this._state.cooldowns.frenzy = this.cooldownTicks.frenzy * SIM_DT;

    this._state.activeEffects.slowTicks = this.slowTicks;
    this._state.activeEffects.slowRemaining = this.slowTicks * SIM_DT;
    this._state.activeEffects.frenzyTicks = this.frenzyTicks;
    this._state.activeEffects.frenzyRemaining = this.frenzyTicks * SIM_DT;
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
      crystalDropMin: spec.crystalDropMin,
      crystalDropMax: spec.crystalDropMax,
      armor: spec.armor,
      hitFlash: 0,
    });
  }

  private stepEggSpawning(tickDelta: number): void {
    this.eggSpawnTicks -= tickDelta;
    while (this.eggSpawnTicks <= 0) {
      this.spawnEgg();
      this.eggSpawnTicks += this.level.eggSpawnIntervalTicks;
    }
  }

  private spawnEgg(): void {
    const start = this.level.enemyPath[0];
    const hp = this.level.eggBaseHp + (this._state.wave - 1) * this.level.eggHpPerWave;
    this._state.eggs.push({
      id: this.nextEggId++,
      x: start.x,
      y: start.y,
      distance: 0,
      hp,
      maxHp: hp,
      speed: this.level.eggSpeed,
      radius: EGG_RADIUS,
      hitFlash: 0,
    });
  }

  private stepBladeCombat(dt: number, frenzyActive: boolean): void {
    // Snapshot deployed pets because hatching an egg appends a new pet mid-tick
    const deployedPets = this._state.pets.filter((p) => p.slotId !== null);

    for (const pet of deployedPets) {
      const slotId = pet.slotId;
      if (slotId === null) continue;
      const slotPos = this.level.slots[slotId];
      const stats = getPetEffectiveStats(pet, frenzyActive);
      const prevAngle = pet.angle;
      const newAngle = prevAngle + stats.angularSpeed * dt;
      pet.angle = newAngle;

      let memory = this.bladeHitMemory.get(pet.id);
      if (!memory) {
        memory = new Map();
        this.bladeHitMemory.set(pet.id, memory);
      }

      for (let b = 0; b < stats.bladeCount; b += 1) {
        const bladeOffset = (b * TWO_PI) / stats.bladeCount;
        const a0 = prevAngle + bladeOffset;
        const a1 = newAngle + bladeOffset;

        for (const enemy of this._state.enemies) {
          if (enemy.hp <= 0) continue;
          const hits = this.countSweptBladeHits(
            slotPos,
            stats.orbitRadius,
            a0,
            a1,
            enemy.x,
            enemy.y,
            enemy.radius,
            `${b}:e:${enemy.id}`,
            memory,
          );
          for (let h = 0; h < hits && enemy.hp > 0; h += 1) {
            const baseHitDamage = Math.max(2, stats.damage - enemy.armor);
            const isCrit = this.rng.next() < stats.critChance;
            const effectiveDamage = isCrit ? Math.round(baseHitDamage * stats.critMultiplier) : baseHitDamage;
            this.damageEnemy(enemy, effectiveDamage, pet.tier, isCrit);
          }
        }

        for (const egg of this._state.eggs) {
          if (egg.hp <= 0) continue;
          const hits = this.countSweptBladeHits(
            slotPos,
            stats.orbitRadius,
            a0,
            a1,
            egg.x,
            egg.y,
            egg.radius,
            `${b}:g:${egg.id}`,
            memory,
          );
          for (let h = 0; h < hits && egg.hp > 0; h += 1) {
            const isCrit = this.rng.next() < stats.critChance;
            const effectiveDamage = isCrit ? Math.round(stats.damage * stats.critMultiplier) : stats.damage;
            this.damageEgg(egg, effectiveDamage, pet.tier, isCrit);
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

  private damageEnemy(enemy: Enemy, damage: number, petTier: number, isCrit: boolean): void {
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
      isCrit,
    });
    if (enemy.hp <= 0) {
      enemy.hp = 0;
      const reward = this.rng.intRange(enemy.crystalDropMin, enemy.crystalDropMax);
      this._state.crystals += reward;
      this._state.totalCrystalsEarned += reward;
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
        reward,
      });
    }
  }

  private damageEgg(egg: PetEgg, damage: number, petTier: number, isCrit: boolean): void {
    if (egg.hp <= 0) return;
    egg.hp -= damage;
    egg.hitFlash = HIT_FLASH_DURATION;
    this.events.push({
      type: 'bladeHit',
      targetKind: 'egg',
      targetId: egg.id,
      x: egg.x,
      y: egg.y,
      damage,
      petTier,
      isCrit,
    });
    if (egg.hp <= 0) {
      egg.hp = 0;
      const slotId = this.findFirstEmptySlot();
      const pet = this.createPet(1, slotId, 1, 'normal', createEmptyEnhancements());
      this._state.eggsHatched += 1;
      this.events.push({
        type: 'eggHatched',
        eggId: egg.id,
        petId: pet.id,
        slotId,
        x: egg.x,
        y: egg.y,
      });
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

    const survivingEggs: PetEgg[] = [];
    for (const egg of this._state.eggs) {
      if (egg.distance >= this.enemyPoly.totalLength) {
        this._state.eggsMissed += 1;
        this.events.push({
          type: 'eggMissed',
          eggId: egg.id,
          x: egg.x,
          y: egg.y,
        });
      } else {
        survivingEggs.push(egg);
      }
    }
    this._state.eggs = survivingEggs;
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

  private createPet(
    tier: number,
    slotId: number | null,
    attackMultiplier: number,
    variant: Pet['variant'],
    enhancements: PetEnhancements,
  ): Pet {
    const pet: Pet = {
      id: this.nextPetId++,
      tier,
      slotId,
      angle: 0,
      attackMultiplier,
      variant,
      enhanceCountAtTier: 0,
      enhancements,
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

    // Case 3: Same tier < 4 -> direct merge (preserve hit memory for matching-phase blades & inherit enhancements)
    if (sourcePet.tier < 4) {
      const prevBladeCount = getPetTierSpec(targetPet.tier, targetPet.variant).bladeCount;
      const nextTier = targetPet.tier + 1;
      const nextBladeCount = getPetTierSpec(nextTier, 'normal').bladeCount;
      const inherited = mergeEnhancements(sourcePet.enhancements, targetPet.enhancements);

      this._state.pets = this._state.pets.filter((p) => p.id !== sourcePet.id);
      this.bladeHitMemory.delete(sourcePet.id);
      targetPet.tier = nextTier;
      targetPet.attackMultiplier = 1;
      targetPet.variant = 'normal';
      targetPet.enhanceCountAtTier = 0;
      targetPet.enhancements = inherited;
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
    const sourcePet = this._state.pets.find((p) => p.id === pending.sourcePetId);
    const targetPet = this._state.pets.find((p) => p.id === pending.targetPetId);
    const inherited = mergeEnhancements(
      sourcePet ? sourcePet.enhancements : createEmptyEnhancements(),
      targetPet ? targetPet.enhancements : createEmptyEnhancements(),
    );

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
      const evolved = this.createPet(pending.tier + 1, pending.slotId, 1, 'safe', inherited);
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
        inherited,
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

    // Mutation failed: produce tier - 1 pet (inheriting enhancements) + refund MUTATION_FAIL_REFUND
    const downgradedTier = Math.max(1, pending.tier - 1);
    const downgraded = this.createPet(downgradedTier, pending.slotId, 1, 'normal', inherited);
    const refund = MUTATION_FAIL_REFUND;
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

  private handleEnhance(petId: number): boolean {
    if (this._state.phase !== 'running') return false;
    const pet = this._state.pets.find((p) => p.id === petId);
    if (!pet) return false;
    if (pet.tier < 4) return false;
    if (pet.enhanceCountAtTier >= MAX_ENHANCE_PER_TIER) return false;

    const cost = getEnhanceCost(pet.tier);
    if (this._state.crystals < cost) return false;

    this._state.crystals -= cost;
    this._state.enhanceAttempts += 1;

    const successRate = getEnhanceSuccessRate(pet.tier);
    const success = this.rng.next() < successRate;
    const affixes: EnhanceAffix[] = [];
    let mutated = false;

    if (success) {
      pet.enhanceCountAtTier += 1;
      pet.enhancements.totalSuccesses += 1;
      this._state.enhanceSuccesses += 1;

      mutated = this.rng.next() < ENHANCE_MUTATION_CHANCE;
      const chosenStats = this.pickEnhanceStats(mutated ? 2 : 1);
      const ranges = mutated ? ENHANCE_MUTATION_RANGES : ENHANCE_NORMAL_RANGES;

      for (const stat of chosenStats) {
        const [minPct, maxPct] = ranges[stat];
        const delta = this.rng.intRange(minPct, maxPct) / 100;
        affixes.push({ stat, delta });
        this.applyEnhanceAffix(pet.enhancements, stat, delta);
      }
    }

    const pos =
      pet.slotId !== null
        ? this.level.slots[pet.slotId]
        : { x: VIEWBOX_WIDTH / 2, y: BENCH_Y };
    const spec = getPetTierSpec(pet.tier, pet.variant);

    this.events.push({
      type: 'petEnhanced',
      petId: pet.id,
      petName: spec.name,
      tier: pet.tier,
      cost,
      success,
      mutated,
      successRate,
      enhanceCountAtTier: pet.enhanceCountAtTier,
      affixes,
      x: pos.x,
      y: pos.y,
    });
    return true;
  }

  private pickEnhanceStats(count: number): EnhanceAffixStat[] {
    const pool: EnhanceAffixStat[] = [...ENHANCE_AFFIX_STATS];
    const picked: EnhanceAffixStat[] = [];
    for (let i = 0; i < count && pool.length > 0; i += 1) {
      const idx = this.rng.intRange(0, pool.length - 1);
      picked.push(pool[idx]);
      pool.splice(idx, 1);
    }
    return picked;
  }

  private applyEnhanceAffix(enh: PetEnhancements, stat: EnhanceAffixStat, delta: number): void {
    switch (stat) {
      case 'attack':
        enh.attackBonus = round4(enh.attackBonus + delta);
        break;
      case 'speed':
        enh.speedBonus = round4(enh.speedBonus + delta);
        break;
      case 'critChance':
        enh.critChanceBonus = Math.min(MAX_CRIT_BONUS, round4(enh.critChanceBonus + delta));
        break;
      case 'critMultiplier':
        enh.critMultiplierBonus = round4(enh.critMultiplierBonus + delta);
        break;
    }
  }

  private handleCast(skill: Skill, target?: Point): boolean {
    if (this._state.phase !== 'running') return false;
    const spec = SKILL_SPECS[skill];
    if (this.cooldownTicks[skill] > 0) return false;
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
    this.cooldownTicks[skill] = spec.cooldownTicks;
    this.syncTimersToState();

    if (skill === 'knockback') {
      const pushBack = spec.knockbackDistance ?? KNOCKBACK_DISTANCE;
      let hits = 0;
      for (const enemy of this._state.enemies) {
        if (enemy.hp <= 0) continue;
        enemy.distance = Math.max(0, enemy.distance - pushBack);
        const pos = samplePolyline(this.enemyPoly, enemy.distance);
        enemy.x = pos.x;
        enemy.y = pos.y;
        hits += 1;
      }
      this.events.push({ type: 'skillCast', skill, hits });
      return true;
    }

    if (skill === 'slow') {
      const durationTicks = spec.durationTicks ?? SLOW_DURATION_TICKS;
      this.slowTicks = Math.max(this.slowTicks, durationTicks);
      this.syncTimersToState();
      this.events.push({ type: 'skillCast', skill });
      return true;
    }

    if (skill === 'meteor') {
      const impactPoint = target ?? this.pickDefaultMeteorTarget();
      const radius = spec.radius ?? 125;
      const damage = spec.baseDamage ?? 200;
      let hits = 0;

      // Meteor damages ONLY enemies, never eggs
      for (const enemy of this._state.enemies) {
        if (enemy.hp <= 0) continue;
        const dist = Math.hypot(enemy.x - impactPoint.x, enemy.y - impactPoint.y);
        if (dist <= radius + enemy.radius) {
          hits += 1;
          this.damageEnemy(enemy, damage, 5, false);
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

    // frenzy
    const durationTicks = spec.durationTicks ?? FRENZY_DURATION_TICKS;
    this.frenzyTicks = Math.max(this.frenzyTicks, durationTicks);
    this.syncTimersToState();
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
