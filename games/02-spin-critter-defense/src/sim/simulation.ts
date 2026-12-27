import {
  BASE_CRIT_CHANCE,
  BENCH_Y,
  BLADE_HALF_WIDTH,
  BLADE_INNER_RADIUS,
  computeAdaptiveScaling,
  computeBoardPower,
  createEmptyEnhancements,
  EGG_RADIUS,
  ELITE_REVIVE_HP_RATIO,
  ELITE_REVIVE_SPEED_MULT,
  ELITE_REVIVE_TICKS,
  ENHANCE_AFFIX_STATS,
  ENHANCE_MUTATION_CHANCE,
  ENHANCE_MUTATION_RANGES,
  ENHANCE_NORMAL_RANGES,
  FRENZY_DURATION_TICKS,
  getEggHpForWave,
  getEnhanceCost,
  getEnhanceSuccessRate,
  getMeteorDamageForWave,
  getMutationChance,
  getPetEffectiveStats,
  getPetTierSpec,
  HIT_FLASH_DURATION,
  isMutationSuccess,
  KNOCKBACK_DISTANCE,
  MAP_HEIGHT,
  ENHANCE_INHERIT_SECONDARY_RATIO,
  MAX_PET_TIER,
  MAX_ATTACK_BONUS,
  MAX_SPEED_BONUS,
  MAX_CRIT_MULTIPLIER_BONUS,
  MAX_ENHANCE_TOTAL_STACKS,
  MUTATION_FAIL_TIER_DROP,
  MAX_CRIT_CHANCE,
  MAX_ENHANCE_PER_TIER,
  MIN_EGG_INTERVAL_TICKS,
  MUTATION_ATTACK_MULTIPLIER,
  MUTATION_FAIL_REFUND,
  SHAMAN_BIND_DURATION_TICKS,
  SHAMAN_CAST_COOLDOWN_TICKS,
  SHAMAN_CAST_RANGE,
  SHAMAN_INITIAL_CAST_TICKS,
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
  Elevation,
  Enemy,
  EnemySpec,
  EnhanceAffix,
  EnhanceAffixStat,
  GameEvent,
  GameState,
  LevelConfig,
  LevelId,
  PathWaypoint,
  Pet,
  PetEgg,
  PetEnhancements,
  Point,
  RouteId,
  Skill,
  UnbindReason,
  WaveRouteMode,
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
  const inherit = (x: number, y: number, cap: number) =>
    Math.min(cap, round4(Math.max(x, y) + ENHANCE_INHERIT_SECONDARY_RATIO * Math.min(x, y)));
  return {
    attackBonus: inherit(a.attackBonus, b.attackBonus, MAX_ATTACK_BONUS),
    speedBonus: inherit(a.speedBonus, b.speedBonus, MAX_SPEED_BONUS),
    critChanceBonus: inherit(a.critChanceBonus, b.critChanceBonus, MAX_CRIT_BONUS),
    critMultiplierBonus: inherit(a.critMultiplierBonus, b.critMultiplierBonus, MAX_CRIT_MULTIPLIER_BONUS),
    totalSuccesses: Math.min(MAX_ENHANCE_TOTAL_STACKS, Math.max(a.totalSuccesses, b.totalSuccesses)
      + Math.ceil(Math.min(a.totalSuccesses, b.totalSuccesses) * ENHANCE_INHERIT_SECONDARY_RATIO)),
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

export interface ElevationPolylineData {
  points: PathWaypoint[];
  cumulative: number[];
  totalLength: number;
}

export interface SampledPathPoint {
  x: number;
  y: number;
  elevation: Elevation;
}

interface ScheduledSpawn {
  waveNumber: number;
  timeRemaining: number;
  spec: EnemySpec;
  remaining: number;
  spawnedCount: number;
  interval: number;
  route: WaveRouteMode;
  hpScale: number;
  armorBonus: number;
}

interface EnemyRuntimeMeta {
  baseSpeed: number;
  castRange: number;
  castCooldownTicks: number;
  bindDurationTicks: number;
}

export function buildElevationPolyline(points: PathWaypoint[]): ElevationPolylineData {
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

export function sampleElevationPolyline(
  poly: ElevationPolylineData,
  distance: number,
): SampledPathPoint {
  if (distance <= 0) {
    const first = poly.points[0];
    return { x: first.x, y: first.y, elevation: first.elevation };
  }
  if (distance >= poly.totalLength) {
    const last = poly.points[poly.points.length - 1];
    return { x: last.x, y: last.y, elevation: last.elevation };
  }
  for (let i = 1; i < poly.cumulative.length; i += 1) {
    const endDist = poly.cumulative[i];
    const isLastSeg = i === poly.cumulative.length - 1;
    if (distance < endDist || (isLastSeg && distance <= endDist)) {
      const startDist = poly.cumulative[i - 1];
      const segLen = endDist - startDist;
      const t = segLen > 0 ? (distance - startDist) / segLen : 0;
      const a = poly.points[i - 1];
      const b = poly.points[i];
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        elevation: a.elevation,
      };
    }
  }
  const last = poly.points[poly.points.length - 1];
  return { x: last.x, y: last.y, elevation: last.elevation };
}

export class GameSimulation {
  private readonly level: LevelConfig;
  private readonly rng: SeededRng;
  private readonly routePolys: Record<RouteId, ElevationPolylineData>;
  private readonly _state: GameState;
  private events: GameEvent[] = [];

  private nextPetId = 1;
  private nextEnemyId = 1;
  private nextEggId = 1;

  // Per-pet blade crossing memory: key = `${bladeIndex}:${targetKind}:${targetId}` -> last unwrapped crossing angle
  private readonly bladeHitMemory = new Map<number, Map<string, number>>();
  private readonly enemyMeta = new Map<number, EnemyRuntimeMeta>();

  // Wave spawner & clear-bounty tracking
  private activeWaveIndex = 0;
  private waveSpawners: ScheduledSpawn[] = [];
  private waveRestTimer = 0;
  private waitingForNextWave = false;
  private allWavesCompletedSpawning = false;
  private readonly waveRemainingToSettle = new Map<number, number>();
  private readonly waveRewardAwarded = new Map<number, boolean>();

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
  private eggSpawnCount = 0;

  constructor(levelId: LevelId, seed: number) {
    this.level = getLevelConfig(levelId);
    this.rng = new SeededRng(seed);
    this.routePolys = {
      upper: buildElevationPolyline(this.level.routes.upper),
      lower: buildElevationPolyline(this.level.routes.lower),
    };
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
        boundTicks: 0,
        boundByEnemyId: null,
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
      boardPower: computeBoardPower(initialPets),
      waveThreatScale: 1,
      waveArmorBonus: 0,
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

    // Track enemies already in reviving stasis at the start of this tick so they stay
    // invulnerable/stationary for exactly ELITE_REVIVE_TICKS ticks before reviving.
    const revivingAtTickStart = new Set<number>();
    for (const enemy of this._state.enemies) {
      if (enemy.reviveState === 'reviving') {
        revivingAtTickStart.add(enemy.id);
      }
    }

    // 1. Decay all cooldowns, active effects & pet vine binds using exact integer ticks on SIM_DT
    const tickDelta = Math.abs(dt - SIM_DT) <= 1e-9 ? 1 : Math.max(1, Math.round(dt / SIM_DT));
    this.cooldownTicks.knockback = Math.max(0, this.cooldownTicks.knockback - tickDelta);
    this.cooldownTicks.slow = Math.max(0, this.cooldownTicks.slow - tickDelta);
    this.cooldownTicks.meteor = Math.max(0, this.cooldownTicks.meteor - tickDelta);
    this.cooldownTicks.frenzy = Math.max(0, this.cooldownTicks.frenzy - tickDelta);
    this.slowTicks = Math.max(0, this.slowTicks - tickDelta);
    this.frenzyTicks = Math.max(0, this.frenzyTicks - tickDelta);
    this.syncTimersToState();

    this.stepPetBindDecay(tickDelta);

    // 2. Spawn enemies across dual routes
    this.stepEnemySpawning(dt);

    // 3. Spawn pet eggs deterministically split across lower/upper routes
    this.stepEggSpawning(tickDelta);

    // 4. Advance enemy & egg positions along their own route polylines
    const enemySpeedScale = slowActive ? SLOW_SPEED_FACTOR : 1;
    for (const enemy of this._state.enemies) {
      if (enemy.hitFlash > 0) {
        enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
      }
      if (enemy.reviveState === 'reviving') {
        continue;
      }
      enemy.distance += enemy.speed * enemySpeedScale * dt;
      const pos = sampleElevationPolyline(this.routePolys[enemy.routeId], enemy.distance);
      enemy.x = pos.x;
      enemy.y = pos.y;
      enemy.elevation = pos.elevation;
    }

    // Pet eggs are unaffected by slow
    for (const egg of this._state.eggs) {
      if (egg.hitFlash > 0) {
        egg.hitFlash = Math.max(0, egg.hitFlash - dt);
      }
      egg.distance += egg.speed * dt;
      const pos = sampleElevationPolyline(this.routePolys[egg.routeId], egg.distance);
      egg.x = pos.x;
      egg.y = pos.y;
      egg.elevation = pos.elevation;
    }

    // 5. Vine Shaman ranged same-elevation tower binding
    this.stepShamanCasting(tickDelta);

    // 6. Rotate active deployed pets and resolve elevation-aware swept-sector blade combat
    this.stepBladeCombat(dt, frenzyActive);

    // 7. Remove truly dead enemies (keep reviving elites alive in stasis) and hatched eggs
    this.pruneDeadEntities();

    // 8. Advance elite revive stasis timers at tick end so exact wake-up HP & speed are observed cleanly
    this.stepEliteRevivals(revivingAtTickStart, tickDelta);

    // 9. Settle survivors reaching path end (enemies hit base; eggs shatter harmlessly)
    this.settlePathArrivals();

    // 10. End-of-step live-caster bind invariant check (guarantees zero stale/orphan binds)
    this.verifyLiveBindCasters();

    // 11. Keep boardPower synchronized
    this._state.boardPower = computeBoardPower(this._state.pets);

    // 12. Check terminal win/loss states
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
    this._state.boardPower = computeBoardPower(this._state.pets);

    const { hpScale, armorBonus } = computeAdaptiveScaling(this._state.boardPower, wave.expectedPower);
    this._state.waveThreatScale = hpScale;
    this._state.waveArmorBonus = armorBonus;

    const totalWaveEnemies = wave.groups.reduce((sum, g) => sum + g.count, 0);
    this.waveRemainingToSettle.set(wave.index, totalWaveEnemies);
    this.waveRewardAwarded.set(wave.index, false);

    this.waveSpawners = wave.groups.map((g) => ({
      waveNumber: wave.index,
      timeRemaining: g.delay,
      spec: g.spec,
      remaining: g.count,
      spawnedCount: 0,
      interval: g.interval,
      route: g.route,
      hpScale,
      armorBonus,
    }));
    this.waitingForNextWave = false;
    this.waveRestTimer = wave.restAfter;
    this.events.push({
      type: 'waveStarted',
      wave: wave.index,
      totalWaves: this.level.waves.length,
      threatScale: hpScale,
      armorBonus,
    });
  }

  private spawnBoss(): void {
    this._state.boardPower = computeBoardPower(this._state.pets);
    const { hpScale, armorBonus } = computeAdaptiveScaling(
      this._state.boardPower,
      this.level.bossExpectedPower,
    );
    this._state.waveThreatScale = hpScale;
    this._state.waveArmorBonus = armorBonus;

    const routeId = this.level.bossRoute;
    this.spawnEnemy(this.level.boss, routeId, 0, hpScale, armorBonus);
    this._state.bossSpawned = true;
    const start = this.routePolys[routeId].points[0];
    this.events.push({
      type: 'bossSpawned',
      name: this.level.boss.name,
      x: start.x,
      y: start.y,
      routeId,
      threatScale: hpScale,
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
      if (this._state.enemies.length === 0) {
        this.waveRestTimer = Math.min(this.waveRestTimer, 1.8);
      }
      this.waveRestTimer -= dt;
      if (this.waveRestTimer <= 0) {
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
        if (spawner.route === 'both') {
          if (spawner.remaining >= 2) {
            this.spawnEnemy(spawner.spec, 'upper', spawner.waveNumber, spawner.hpScale, spawner.armorBonus);
            this.spawnEnemy(spawner.spec, 'lower', spawner.waveNumber, spawner.hpScale, spawner.armorBonus);
            spawner.remaining -= 2;
            spawner.spawnedCount += 2;
          } else {
            this.spawnEnemy(spawner.spec, 'upper', spawner.waveNumber, spawner.hpScale, spawner.armorBonus);
            spawner.remaining -= 1;
            spawner.spawnedCount += 1;
          }
        } else {
          const routeId: RouteId =
            spawner.route === 'alternate'
              ? spawner.spawnedCount % 2 === 0
                ? 'upper'
                : 'lower'
              : spawner.route;
          this.spawnEnemy(spawner.spec, routeId, spawner.waveNumber, spawner.hpScale, spawner.armorBonus);
          spawner.remaining -= 1;
          spawner.spawnedCount += 1;
        }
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

  private spawnEnemy(
    spec: EnemySpec,
    routeId: RouteId,
    originWave: number,
    hpScale: number,
    armorBonus: number,
  ): void {
    const start = this.routePolys[routeId].points[0];
    const scaledHp = Math.round(spec.maxHp * hpScale);
    const scaledArmor = spec.armor + armorBonus;
    const id = this.nextEnemyId++;
    const enemyObj: Enemy = {
      id,
      kind: spec.kind,
      name: spec.name,
      routeId,
      elevation: start.elevation,
      originWave,
      x: start.x,
      y: start.y,
      distance: 0,
      hp: scaledHp,
      maxHp: scaledHp,
      speed: spec.speed,
      radius: spec.radius,
      baseDamage: spec.baseDamage,
      crystalDrop: spec.crystalDrop,
      armor: scaledArmor,
      reviveState: spec.canRevive ? 'ready' : 'none',
      reviveTicks: 0,
      castCooldownTicks: spec.kind === 'shaman' ? SHAMAN_INITIAL_CAST_TICKS : 0,
      hitFlash: 0,
    };
    this._state.enemies.push(enemyObj);
    this.enemyMeta.set(id, {
      baseSpeed: spec.speed,
      castRange: spec.castRange ?? SHAMAN_CAST_RANGE,
      castCooldownTicks: spec.castCooldownTicks ?? SHAMAN_CAST_COOLDOWN_TICKS,
      bindDurationTicks: spec.bindDurationTicks ?? SHAMAN_BIND_DURATION_TICKS,
    });
  }

  private getCurrentEggIntervalTicks(): number {
    const idx = clamp(this._state.wave - 1, 0, this.level.eggIntervalTicksByWave.length - 1);
    return Math.max(MIN_EGG_INTERVAL_TICKS, this.level.eggIntervalTicksByWave[idx]);
  }

  private stepEggSpawning(tickDelta: number): void {
    this.eggSpawnTicks -= tickDelta;
    while (this.eggSpawnTicks <= 0) {
      this.spawnEgg();
      this.eggSpawnTicks += this.getCurrentEggIntervalTicks();
    }
  }

  private spawnEgg(): void {
    const routeId: RouteId = this.eggSpawnCount % 2 === 0 ? 'lower' : 'upper';
    this.eggSpawnCount += 1;
    const start = this.routePolys[routeId].points[0];
    const hp = getEggHpForWave(this._state.wave);
    this._state.eggs.push({
      id: this.nextEggId++,
      routeId,
      elevation: start.elevation,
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

  private stepPetBindDecay(tickDelta: number): void {
    for (const pet of this._state.pets) {
      if (pet.boundTicks <= 0) continue;
      pet.boundTicks = Math.max(0, pet.boundTicks - tickDelta);
      if (pet.boundTicks === 0) {
        const casterId = pet.boundByEnemyId ?? -1;
        this.releasePetBind(pet, casterId, 'expired');
      }
    }
  }

  private stepShamanCasting(tickDelta: number): void {
    for (const enemy of this._state.enemies) {
      if (enemy.kind !== 'shaman' || enemy.hp <= 0) continue;
      if (enemy.castCooldownTicks > 0) {
        enemy.castCooldownTicks = Math.max(0, enemy.castCooldownTicks - tickDelta);
      }
      if (enemy.castCooldownTicks > 0) continue;

      const meta = this.enemyMeta.get(enemy.id);
      const castRange = meta?.castRange ?? SHAMAN_CAST_RANGE;
      const castCooldown = meta?.castCooldownTicks ?? SHAMAN_CAST_COOLDOWN_TICKS;
      const bindDuration = meta?.bindDurationTicks ?? SHAMAN_BIND_DURATION_TICKS;

      let bestPet: Pet | null = null;
      let bestDist = Infinity;

      for (const pet of this._state.pets) {
        if (pet.slotId === null || pet.boundTicks > 0) continue;
        const slot = this.level.slots[pet.slotId];
        if (slot.elevation !== enemy.elevation) continue;
        const dist = Math.hypot(slot.x - enemy.x, slot.y - enemy.y);
        if (dist > castRange) continue;

        if (
          !bestPet ||
          dist < bestDist - 1e-6 ||
          (Math.abs(dist - bestDist) <= 1e-6 && (pet.tier > bestPet.tier || (pet.tier === bestPet.tier && pet.id < bestPet.id)))
        ) {
          bestPet = pet;
          bestDist = dist;
        }
      }

      if (bestPet && bestPet.slotId !== null) {
        const slot = this.level.slots[bestPet.slotId];
        bestPet.boundTicks = bindDuration;
        bestPet.boundByEnemyId = enemy.id;
        enemy.castCooldownTicks = castCooldown;
        this.events.push({
          type: 'towerBound',
          petId: bestPet.id,
          slotId: bestPet.slotId,
          casterId: enemy.id,
          x: slot.x,
          y: slot.y,
          casterX: enemy.x,
          casterY: enemy.y,
          durationTicks: bindDuration,
        });
      }
    }
  }

  private releasePetBind(pet: Pet, casterId: number, reason: UnbindReason): void {
    const slotId = pet.slotId ?? -1;
    const pos = pet.slotId !== null ? this.level.slots[pet.slotId] : { x: VIEWBOX_WIDTH / 2, y: BENCH_Y };
    pet.boundTicks = 0;
    pet.boundByEnemyId = null;
    this.events.push({
      type: 'towerUnbound',
      petId: pet.id,
      slotId,
      casterId,
      reason,
      x: pos.x,
      y: pos.y,
    });
  }

  private unbindPetsByCaster(casterId: number, reason: UnbindReason): void {
    for (const pet of this._state.pets) {
      if (pet.boundByEnemyId === casterId && pet.boundTicks > 0) {
        this.releasePetBind(pet, casterId, reason);
      }
    }
  }

  private verifyLiveBindCasters(): void {
    const aliveIds = new Set<number>();
    for (const enemy of this._state.enemies) {
      if (enemy.hp > 0 || enemy.reviveState === 'reviving') {
        aliveIds.add(enemy.id);
      }
    }
    for (const pet of this._state.pets) {
      if (pet.boundTicks <= 0 && pet.boundByEnemyId === null) continue;
      if (pet.boundTicks <= 0) {
        this.releasePetBind(pet, pet.boundByEnemyId ?? -1, 'expired');
      } else if (pet.boundByEnemyId === null || !aliveIds.has(pet.boundByEnemyId)) {
        this.releasePetBind(pet, pet.boundByEnemyId ?? -1, 'caster_killed');
      }
    }
  }

  private stepBladeCombat(dt: number, frenzyActive: boolean): void {
    // Snapshot deployed pets because hatching an egg appends a new pet mid-tick
    const deployedPets = this._state.pets.filter((p) => p.slotId !== null);

    for (const pet of deployedPets) {
      const slotId = pet.slotId;
      if (slotId === null || pet.boundTicks > 0) continue;
      const slot = this.level.slots[slotId];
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
          if (enemy.hp <= 0 || enemy.reviveState === 'reviving') continue;
          if (!stats.canCrossElevation && slot.elevation !== enemy.elevation) continue;

          const hits = this.countSweptBladeHits(
            slot,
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
          if (!stats.canCrossElevation && slot.elevation !== egg.elevation) continue;

          const hits = this.countSweptBladeHits(
            slot,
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
    if (enemy.hp <= 0 || enemy.reviveState === 'reviving') return;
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
      if (enemy.reviveState === 'ready') {
        enemy.reviveState = 'reviving';
        enemy.reviveTicks = ELITE_REVIVE_TICKS;
        this.events.push({
          type: 'enemyReviving',
          enemyId: enemy.id,
          x: enemy.x,
          y: enemy.y,
          durationTicks: ELITE_REVIVE_TICKS,
        });
        return;
      }

      if (enemy.kind === 'shaman') {
        this.unbindPetsByCaster(enemy.id, 'caster_killed');
      }

      const reward = enemy.crystalDrop;
      if (reward > 0) {
        this._state.crystals += reward;
        this._state.totalCrystalsEarned += reward;
      }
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

      if (enemy.originWave > 0) {
        this.settleWaveEnemy(enemy.originWave);
      }
    }
  }

  private stepEliteRevivals(revivingAtTickStart: ReadonlySet<number>, tickDelta: number): void {
    for (const enemy of this._state.enemies) {
      if (enemy.reviveState !== 'reviving' || !revivingAtTickStart.has(enemy.id)) {
        continue;
      }
      enemy.reviveTicks = Math.max(0, enemy.reviveTicks - tickDelta);
      if (enemy.reviveTicks === 0) {
        const meta = this.enemyMeta.get(enemy.id);
        const baseSpeed = meta?.baseSpeed ?? enemy.speed;
        enemy.reviveState = 'revived';
        enemy.hp = Math.round(enemy.maxHp * ELITE_REVIVE_HP_RATIO);
        enemy.speed = Math.round(baseSpeed * ELITE_REVIVE_SPEED_MULT);
        this.events.push({
          type: 'enemyRevived',
          enemyId: enemy.id,
          x: enemy.x,
          y: enemy.y,
          hp: enemy.hp,
          maxHp: enemy.maxHp,
        });
      }
    }
  }

  private pruneDeadEntities(): void {
    if (this._state.enemies.some((e) => e.hp <= 0 && e.reviveState !== 'reviving')) {
      const kept: Enemy[] = [];
      for (const e of this._state.enemies) {
        if (e.hp <= 0 && e.reviveState !== 'reviving') {
          this.enemyMeta.delete(e.id);
        } else {
          kept.push(e);
        }
      }
      this._state.enemies = kept;
    }
    if (this._state.eggs.some((egg) => egg.hp <= 0)) {
      this._state.eggs = this._state.eggs.filter((egg) => egg.hp > 0);
    }
  }

  private settleWaveEnemy(originWave: number): void {
    const current = this.waveRemainingToSettle.get(originWave);
    if (current === undefined) return;
    const next = Math.max(0, current - 1);
    this.waveRemainingToSettle.set(originWave, next);
    if (next === 0 && !this.waveRewardAwarded.get(originWave) && this._state.baseHp > 0) {
      this.waveRewardAwarded.set(originWave, true);
      const waveCfg = this.level.waves[originWave - 1];
      const reward = waveCfg.clearReward;
      this._state.crystals += reward;
      this._state.totalCrystalsEarned += reward;
      this.events.push({
        type: 'waveCleared',
        wave: originWave,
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
      const slotId = null;
      const pet = this.createPet(1, slotId, 1, 'normal', createEmptyEnhancements());
      this._state.eggsHatched += 1;
      this._state.boardPower = computeBoardPower(this._state.pets);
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
      const poly = this.routePolys[enemy.routeId];
      if (enemy.reviveState !== 'reviving' && enemy.distance >= poly.totalLength) {
        if (enemy.kind === 'shaman') {
          this.unbindPetsByCaster(enemy.id, 'caster_exited');
        }
        this._state.baseHp = Math.max(0, this._state.baseHp - enemy.baseDamage);
        this.events.push({
          type: 'baseHit',
          enemyId: enemy.id,
          kind: enemy.kind,
          damage: enemy.baseDamage,
          x: enemy.x,
          y: enemy.y,
        });
        this.enemyMeta.delete(enemy.id);
        if (enemy.originWave > 0) {
          this.settleWaveEnemy(enemy.originWave);
        }
      } else {
        survivingEnemies.push(enemy);
      }
    }
    this._state.enemies = survivingEnemies;

    const survivingEggs: PetEgg[] = [];
    for (const egg of this._state.eggs) {
      const poly = this.routePolys[egg.routeId];
      if (egg.distance >= poly.totalLength) {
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
      boundTicks: 0,
      boundByEnemyId: null,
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
    if (sourcePet.boundTicks > 0) return false;

    const targetPet = this._state.pets.find((p) => p.slotId === slotId);
    if (targetPet && targetPet.boundTicks > 0) return false;

    // Case 1: Empty slot -> move (preserve bladeHitMemory so round-trip moves cannot bypass per-revolution dedup)
    if (!targetPet) {
      sourcePet.slotId = slotId;
      this.events.push({ type: 'petMoved', petId: sourcePet.id, slotId });
      return true;
    }

    // Case 2: Different tiers or two max-tier pets -> swap (preserve bladeHitMemory for both pets)
    if (targetPet.tier !== sourcePet.tier || sourcePet.tier >= MAX_PET_TIER) {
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
      this._state.boardPower = computeBoardPower(this._state.pets);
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
    if (!sourcePet || !targetPet) throw new Error('Missing evolution parent');
    const a = sourcePet.enhancements;
    const b = targetPet.enhancements;
    const inherited = mergeEnhancements(a, b);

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
      this._state.boardPower = computeBoardPower(this._state.pets);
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
      this._state.boardPower = computeBoardPower(this._state.pets);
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

    const downgradedTier = Math.max(1, pending.tier - MUTATION_FAIL_TIER_DROP);
    const downgraded = this.createPet(downgradedTier, pending.slotId, 1, 'normal', {
      attackBonus: round4(Math.max(a.attackBonus, b.attackBonus) * 0.5),
      speedBonus: round4(Math.max(a.speedBonus, b.speedBonus) * 0.5),
      critChanceBonus: round4(Math.max(a.critChanceBonus, b.critChanceBonus) * 0.5),
      critMultiplierBonus: round4(Math.max(a.critMultiplierBonus, b.critMultiplierBonus) * 0.5),
      totalSuccesses: Math.floor(Math.max(a.totalSuccesses, b.totalSuccesses) * 0.5),
    });
    const refund = MUTATION_FAIL_REFUND;
    this._state.crystals += refund;
    this._state.boardPower = computeBoardPower(this._state.pets);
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
    if (pet.enhanceCountAtTier >= MAX_ENHANCE_PER_TIER || pet.enhancements.totalSuccesses >= MAX_ENHANCE_TOTAL_STACKS) return false;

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
      this._state.boardPower = computeBoardPower(this._state.pets);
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
        enh.attackBonus = Math.min(MAX_ATTACK_BONUS, round4(enh.attackBonus + delta));
        break;
      case 'speed':
        enh.speedBonus = Math.min(MAX_SPEED_BONUS, round4(enh.speedBonus + delta));
        break;
      case 'critChance':
        enh.critChanceBonus = Math.min(MAX_CRIT_BONUS, round4(enh.critChanceBonus + delta));
        break;
      case 'critMultiplier':
        enh.critMultiplierBonus = Math.min(MAX_CRIT_MULTIPLIER_BONUS, round4(enh.critMultiplierBonus + delta));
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
        if (enemy.hp <= 0 || enemy.reviveState === 'reviving') continue;
        enemy.distance = Math.max(0, enemy.distance - pushBack);
        const pos = sampleElevationPolyline(this.routePolys[enemy.routeId], enemy.distance);
        enemy.x = pos.x;
        enemy.y = pos.y;
        enemy.elevation = pos.elevation;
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
      const radius = spec.radius!;
      const damage = getMeteorDamageForWave(this._state.wave);
      let hits = 0;

      // Meteor damages ONLY active enemies across all elevations, never eggs or reviving elites
      for (const enemy of this._state.enemies) {
        if (enemy.hp <= 0 || enemy.reviveState === 'reviving') continue;
        const dist = Math.hypot(enemy.x - impactPoint.x, enemy.y - impactPoint.y);
        if (dist <= radius + enemy.radius) {
          hits += 1;
          this.damageEnemy(enemy, damage, 5, false);
        }
      }
      this.pruneDeadEntities();
      this.verifyLiveBindCasters();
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
    let bestProgress = -1;
    for (const enemy of this._state.enemies) {
      if (enemy.hp <= 0 || enemy.reviveState === 'reviving') continue;
      const progress = enemy.distance / Math.max(1, this.routePolys[enemy.routeId].totalLength);
      if (progress > bestProgress) {
        bestProgress = progress;
        frontEnemy = enemy;
      }
    }
    if (frontEnemy) {
      return { x: frontEnemy.x, y: frontEnemy.y };
    }
    const mid = sampleElevationPolyline(this.routePolys.upper, this.routePolys.upper.totalLength * 0.5);
    return { x: mid.x, y: mid.y };
  }
}
