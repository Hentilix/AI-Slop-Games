import {
  BASE_PICKUP_HALF_WIDTH,
  BLOCKER_HALF_D,
  BLOCKER_HALF_W,
  CENTER_LANE_MAX_X,
  CENTER_LANE_MIN_X,
  CRATE_HALF_D,
  CRATE_HALF_W,
  CRATE_Z,
  DEFENSE_LINE_Z,
  DESPAWN_Z,
  GOLD_MERGE_RATIO,
  INITIAL_DEFENSE_HP,
  INITIAL_SQUAD_COUNT,
  LEFT_BLOCKER_Z,
  LEFT_LANE_CENTER_X,
  LEFT_LANE_MAX_X,
  LEFT_LANE_MIN_X,
  LEFT_TILE_BASE_SPEED,
  MAX_BULLETS,
  MAX_ENEMIES,
  MAX_FIRE_STREAMS,
  MAX_REINFORCEMENT_TILES,
  MAX_VISUAL_SQUAD_UNITS,
  PLAYER_FOLLOW_SPEED,
  PLAYER_MAX_X,
  PLAYER_MIN_X,
  PLAYER_Z,
  REINFORCEMENT_TILE_PITCH,
  RIGHT_LANE_CENTER_X,
  RIGHT_LANE_MIN_X,
  SPAWN_Z,
} from '../config/constants';
import {
  getOverdriveMeta,
  MAX_WEAPON_TIER,
  OVERDRIVE_BASE_CRATE_HP,
  OVERDRIVE_DAMAGE_BONUS,
  OVERDRIVE_HP_GROWTH,
  WEAPONS,
  type WeaponDef,
} from '../config/weapons';
import { getWaveDef, TOTAL_CAMPAIGN_WAVES } from '../config/waves';
import { SeededRng } from './rng';
import type { Enemy, EnemyKind, SimState, SquadUnitSlot, WeaponCrate } from './types';

// Precomputed tight phalanx spiral offsets for up to 24 visible squad units
// Compact footprint (~1.3 half-width max) so standing in Center Lane doesn't accidentally farm side lanes
const FORMATION_OFFSETS: ReadonlyArray<{ dx: number; dz: number }> = (() => {
  const pts: Array<{ dx: number; dz: number }> = [{ dx: 0, dz: 0 }];
  const goldenAngle = 2.399963229728653;
  for (let i = 1; i < MAX_VISUAL_SQUAD_UNITS; i++) {
    const r = 0.27 * Math.sqrt(i);
    const a = i * goldenAngle;
    pts.push({
      dx: Math.cos(a) * r * 0.96,
      dz: Math.sin(a) * r * 0.78,
    });
  }
  return pts;
})();

// Flat Z-bucket spatial index constants (zero Map allocation per frame)
const GRID_MIN_Z = SPAWN_Z - 6;
const GRID_BUCKET_SIZE = 2.0;
const GRID_BUCKET_COUNT = 34; // Covers [-44, +24]

export class GameSimulation {
  public state: SimState;
  private rng: SeededRng;
  private nextId = 1;
  private mobSpawnAcc = 0;
  private blockerSpawnedForWave = 0;
  private shootSoundCooldown = 0;
  private recoilPhase = 0;

  // Reusable flat Z-buckets for fast O(1) neighborhood lookups (bullets, splash, separation)
  private enemyBuckets: Enemy[][] = Array.from({ length: GRID_BUCKET_COUNT }, () => []);
  // Per-tick FX event throttles so dense AOE battles stay 60 FPS on mobile
  private tickExplosionEvents = 0;
  private tickKillBurstEvents = 0;
  private tickHitEvents = 0;

  constructor(seed = 20261226) {
    this.rng = new SeededRng(seed);
    this.state = this.createInitialState();
    this.rebuildSquadSlots();
  }

  public getCurrentWeapon(): WeaponDef {
    return WEAPONS[this.state.weaponTier];
  }

  public reset(seed = Date.now()): void {
    this.rng = new SeededRng(seed);
    this.nextId = 1;
    this.mobSpawnAcc = 0;
    this.blockerSpawnedForWave = 0;
    this.shootSoundCooldown = 0;
    this.recoilPhase = 0;
    this.state = this.createInitialState();
    this.rebuildSquadSlots();
  }

  public startGame(): void {
    if (this.state.phase !== 'title') {
      this.reset();
    }
    this.state.phase = 'playing';
    // Pre-populate a continuous, tightly packed train of +1 tiles along the entire left conveyor
    const startSpeed = getWaveDef(1).leftTileSpeed;
    for (let z = 6.2; z >= SPAWN_Z; z -= REINFORCEMENT_TILE_PITCH) {
      if (this.state.reinforcementTiles.length >= MAX_REINFORCEMENT_TILES) break;
      this.spawnReinforcementTile(z, 1, false, startSpeed);
    }
  }

  public enterEndlessMode(): void {
    if (this.state.phase !== 'victory') return;
    this.state.endlessMode = true;
    this.state.phase = 'playing';
    this.advanceWave();
  }

  public setTargetX(x: number): void {
    this.state.targetX = Math.max(PLAYER_MIN_X, Math.min(PLAYER_MAX_X, x));
  }

  public shiftTargetX(dx: number): void {
    this.setTargetX(this.state.targetX + dx);
  }

  public debugSkipWave(): void {
    if (this.state.phase !== 'playing') return;
    this.state.enemies.length = 0;
    this.advanceWave();
  }

  public debugAddSquad(amount: number): void {
    this.addSquad(amount);
  }

  public step(dt: number): void {
    const s = this.state;
    s.events.length = 0;
    this.tickExplosionEvents = 0;
    this.tickKillBurstEvents = 0;
    this.tickHitEvents = 0;

    if (s.phase !== 'playing') {
      // Gentle idle animation on title screen
      s.conveyorOffset = (s.conveyorOffset + dt * 2.5) % 4;
      return;
    }

    // Brief hit-stop for punchy crate break feel
    if (s.hitStopTimer > 0) {
      s.hitStopTimer = Math.max(0, s.hitStopTimer - dt);
      return;
    }

    const waveDef = getWaveDef(s.wave);
    s.stats.elapsedTime += dt;
    // Exact UV sync: 1 conveyorOffset unit = 1.125 world Z units
    s.conveyorOffset = (s.conveyorOffset + dt * (waveDef.leftTileSpeed / 1.125)) % 4;
    s.waveElapsed += dt;
    s.waveBannerTimer = Math.max(0, s.waveBannerTimer - dt);
    s.upgradeGlowTimer = Math.max(0, s.upgradeGlowTimer - dt);
    s.breachFlashTimer = Math.max(0, s.breachFlashTimer - dt);
    this.shootSoundCooldown = Math.max(0, this.shootSoundCooldown - dt);

    if (s.pickupComboTimer > 0) {
      s.pickupComboTimer = Math.max(0, s.pickupComboTimer - dt);
      if (s.pickupComboTimer === 0) s.pickupCombo = 0;
    }

    this.updatePlayer(dt);
    this.updateCrateDropAndFx(dt);
    this.updateWaveSpawning(dt);
    this.updateLeftLane(dt);
    this.updateShooting(dt);
    this.rebuildEnemyBuckets();
    this.updateBullets(dt);
    this.compactDeadEnemies();
    this.updateEnemies(dt);
    this.checkWaveCompletion();
  }

  private getBucketIndex(z: number): number {
    const idx = Math.floor((z - GRID_MIN_Z) / GRID_BUCKET_SIZE);
    return idx < 0 ? 0 : idx >= GRID_BUCKET_COUNT ? GRID_BUCKET_COUNT - 1 : idx;
  }

  private rebuildEnemyBuckets(): void {
    for (let b = 0; b < GRID_BUCKET_COUNT; b++) {
      this.enemyBuckets[b].length = 0;
    }
    const enemies = this.state.enemies;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.hp <= 0) continue;
      this.enemyBuckets[this.getBucketIndex(e.z)].push(e);
    }
  }

  private compactDeadEnemies(): void {
    const enemies = this.state.enemies;
    let write = 0;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.hp > 0) {
        if (write !== i) enemies[write] = e;
        write++;
      }
    }
    enemies.length = write;
  }

  private createInitialState(): SimState {
    return {
      phase: 'title',
      endlessMode: false,
      wave: 1,
      waveElapsed: 0,
      waveMobsSpawned: 0,
      waveElitesSpawned: 0,
      waveBannerTimer: 0,

      playerX: 0,
      targetX: 0,
      playerTilt: 0,
      squadCount: INITIAL_SQUAD_COUNT,
      squadSlots: [],
      squadHalfWidth: 0.45,
      upgradeGlowTimer: 0,

      defenseHp: INITIAL_DEFENSE_HP,
      maxDefenseHp: INITIAL_DEFENSE_HP,
      defenseAlertTimer: 0,
      breachFlashTimer: 0,

      weaponTier: 0,
      overdriveLevel: 0,
      damageMultiplier: 1.0,
      fireCooldown: 0,
      pickupCombo: 0,
      pickupComboTimer: 0,
      hitStopTimer: 0,

      enemies: [],
      bullets: [],
      reinforcementTiles: [],
      leftBlocker: {
        active: false,
        x: LEFT_LANE_CENTER_X,
        z: LEFT_BLOCKER_Z,
        hp: 0,
        maxHp: 0,
        hitFlash: 0,
        shake: 0,
        rewardCount: 0,
        rewardValue: 1,
      },
      crate: this.createCrateForNextTier(0, 0, false),

      conveyorOffset: 0,
      stats: {
        kills: 0,
        eliteKills: 0,
        peakSquad: INITIAL_SQUAD_COUNT,
        cratesBroken: 0,
        elapsedTime: 0,
      },
      events: [],
    };
  }

  private createCrateForNextTier(
    currentTier: number,
    overdriveLevel: number,
    animateDrop: boolean,
  ): WeaponCrate {
    const isOverdrive = currentTier >= MAX_WEAPON_TIER;
    const nextTier = isOverdrive ? MAX_WEAPON_TIER : currentTier + 1;
    const nextOverdriveLevel = isOverdrive ? overdriveLevel + 1 : 0;
    const weaponDef = WEAPONS[nextTier];
    const hp = isOverdrive
      ? Math.round(OVERDRIVE_BASE_CRATE_HP * Math.pow(OVERDRIVE_HP_GROWTH, overdriveLevel))
      : weaponDef.crateHp;

    return {
      x: RIGHT_LANE_CENTER_X,
      z: CRATE_Z,
      dropY: animateDrop ? 7.5 : 0,
      hp,
      maxHp: hp,
      targetTier: nextTier,
      isOverdrive,
      overdriveLevel: nextOverdriveLevel,
      visualKind: isOverdrive ? 'overdrive' : weaponDef.visualKind,
      hitFlash: 0,
      shake: 0,
    };
  }

  public rebuildSquadSlots(): void {
    const s = this.state;
    const count = Math.max(0, Math.floor(s.squadCount));
    const slots: SquadUnitSlot[] = [];

    if (count === 0) {
      s.squadSlots = slots;
      s.squadHalfWidth = 0.45;
      return;
    }

    let goldCount = 0;
    let basicCount = count;
    let goldWeight: number = GOLD_MERGE_RATIO;

    if (count > MAX_VISUAL_SQUAD_UNITS) {
      const candidateGold = Math.ceil((count - MAX_VISUAL_SQUAD_UNITS) / (GOLD_MERGE_RATIO - 1));
      if (candidateGold >= MAX_VISUAL_SQUAD_UNITS || candidateGold * GOLD_MERGE_RATIO > count) {
        goldCount = MAX_VISUAL_SQUAD_UNITS;
        basicCount = 0;
        goldWeight = count / MAX_VISUAL_SQUAD_UNITS;
      } else {
        goldCount = candidateGold;
        basicCount = count - goldCount * GOLD_MERGE_RATIO;
      }
    }

    let maxAbsDx = 0.45;
    const totalVisible = goldCount + basicCount;

    for (let i = 0; i < totalVisible; i++) {
      const off = FORMATION_OFFSETS[i];
      const isGold = i < goldCount;
      const x = Math.max(PLAYER_MIN_X - 0.55, Math.min(PLAYER_MAX_X + 0.55, s.playerX + off.dx));
      const z = PLAYER_Z + off.dz;
      maxAbsDx = Math.max(maxAbsDx, Math.abs(off.dx) + 0.4);
      slots.push({
        x,
        z,
        isGold,
        powerWeight: isGold ? goldWeight : 1,
        recoil: 0,
      });
    }

    s.squadSlots = slots;
    s.squadHalfWidth = maxAbsDx;
  }

  private addSquad(amount: number): void {
    if (amount <= 0) return;
    this.state.squadCount += amount;
    if (this.state.squadCount > this.state.stats.peakSquad) {
      this.state.stats.peakSquad = this.state.squadCount;
    }
    this.rebuildSquadSlots();
  }

  private updatePlayer(dt: number): void {
    const s = this.state;
    const prevX = s.playerX;
    const diff = s.targetX - s.playerX;
    const stepAlpha = Math.min(1, PLAYER_FOLLOW_SPEED * dt);
    s.playerX += diff * stepAlpha;

    const vx = (s.playerX - prevX) / Math.max(dt, 1e-4);
    const targetTilt = Math.max(-0.26, Math.min(0.26, -vx * 0.018));
    s.playerTilt += (targetTilt - s.playerTilt) * Math.min(1, 16 * dt);

    // Sync slot world X smoothly without reallocating
    for (let i = 0; i < s.squadSlots.length; i++) {
      const off = FORMATION_OFFSETS[i];
      const slot = s.squadSlots[i];
      slot.x = Math.max(PLAYER_MIN_X - 0.55, Math.min(PLAYER_MAX_X + 0.55, s.playerX + off.dx));
      slot.z = PLAYER_Z + off.dz;
      slot.recoil = Math.max(0, slot.recoil - dt * 7.5);
    }
  }

  private updateCrateDropAndFx(dt: number): void {
    const crate = this.state.crate;
    if (crate.dropY > 0) {
      crate.dropY = Math.max(0, crate.dropY - dt * 28);
    }
    crate.hitFlash = Math.max(0, crate.hitFlash - dt);
    crate.shake = Math.max(0, crate.shake - dt * 6);

    const b = this.state.leftBlocker;
    if (b.active) {
      b.hitFlash = Math.max(0, b.hitFlash - dt);
      b.shake = Math.max(0, b.shake - dt * 6);
    }
  }

  private updateWaveSpawning(dt: number): void {
    const s = this.state;
    const def = getWaveDef(s.wave);

    // Spawn left-lane blocker once per configured wave
    if (def.leftBlockerHp && this.blockerSpawnedForWave !== s.wave && s.waveElapsed >= 1.2) {
      this.blockerSpawnedForWave = s.wave;
      s.leftBlocker = {
        active: true,
        x: LEFT_LANE_CENTER_X,
        z: LEFT_BLOCKER_Z,
        hp: def.leftBlockerHp,
        maxHp: def.leftBlockerHp,
        hitFlash: 0,
        shake: 0,
        rewardCount: def.leftBlockerRewardCount ?? 4,
        rewardValue: def.leftTileValue + 1,
      };
    }

    // Spawn dense packed mob swarms with pulsing horde surges so the road feels wall-to-wall full
    if (s.waveMobsSpawned < def.mobCount) {
      const baseRate = def.mobCount / Math.max(1, def.duration);
      const surge = 0.72 + 0.56 * (0.5 + 0.5 * Math.sin(s.waveElapsed * 2.6));
      this.mobSpawnAcc += baseRate * surge * dt;

      // Spawn in compact multi-abreast ranks when accumulated >= 1
      let spawnedThisTick = 0;
      while (this.mobSpawnAcc >= 1 && s.waveMobsSpawned < def.mobCount && spawnedThisTick < 8) {
        this.mobSpawnAcc -= 1;
        // Spread rank evenly across full lane width with organic jitter
        const laneFrac = ((s.waveMobsSpawned % 6) + 0.5) / 6;
        const margin = 0.44;
        const laneSpan = CENTER_LANE_MAX_X - CENTER_LANE_MIN_X - margin * 2;
        const rankX =
          CENTER_LANE_MIN_X + margin + laneFrac * laneSpan + this.rng.range(-0.32, 0.32);
        const clampedX = Math.max(
          CENTER_LANE_MIN_X + margin,
          Math.min(CENTER_LANE_MAX_X - margin, rankX),
        );
        this.spawnEnemy('mob', def.mobHp, def.mobSpeed, clampedX);
        s.waveMobsSpawned += 1;
        spawnedThisTick++;
      }
    }

    // Spawn elites / boss at paced intervals during the wave
    if (def.eliteCount > 0 && s.waveElitesSpawned < def.eliteCount) {
      const triggerFrac = (s.waveElitesSpawned + 0.35) / (def.eliteCount + 0.45);
      if (s.waveElapsed >= def.duration * triggerFrac) {
        const isFinalBoss = Boolean(def.isBossWave) && s.waveElitesSpawned === def.eliteCount - 1;
        const kind: EnemyKind = isFinalBoss ? 'boss' : 'elite';
        const hp =
          !isFinalBoss && def.vanguardEliteHp ? def.vanguardEliteHp : def.eliteHp;
        const speed = isFinalBoss ? def.eliteSpeed : def.eliteSpeed * 1.12;
        this.spawnEnemy(kind, hp, speed);
        s.waveElitesSpawned += 1;
        s.waveBannerTimer = 3.2;
        s.events.push({
          type: 'elite_spawn',
          x: 0,
          z: SPAWN_Z,
          isElite: true,
          label: kind === 'boss' ? '终极 BOSS 来袭！' : '重装精英来袭！',
        });
      }
    }
  }

  private spawnEnemy(kind: EnemyKind, hp: number, speed: number, forcedX?: number): void {
    if (this.state.enemies.length >= MAX_ENEMIES) return;
    const radius = kind === 'boss' ? 1.48 : kind === 'elite' ? 1.08 : 0.32;
    const margin = radius + 0.12;
    const x =
      forcedX !== undefined
        ? forcedX
        : kind === 'mob'
          ? this.rng.range(CENTER_LANE_MIN_X + margin, CENTER_LANE_MAX_X - margin)
          : this.rng.range(-0.85, 0.85);
    const z = SPAWN_Z - this.rng.range(0, 1.8);

    this.state.enemies.push({
      id: this.nextId++,
      kind,
      x,
      z,
      radius,
      hp,
      maxHp: hp,
      speed: kind === 'mob' ? speed * this.rng.range(0.93, 1.07) : speed,
      hitFlash: 0,
      wobblePhase: this.rng.range(0, Math.PI * 2),
    });
  }

  private updateLeftLane(dt: number): void {
    const s = this.state;
    const def = getWaveDef(s.wave);
    const beltSpeed = def.leftTileSpeed;
    const blockerActive = s.leftBlocker.active;
    const blockerStopZ = LEFT_BLOCKER_Z - 1.5;

    // Maintain front-to-back order (largest z first) so queued tiles stack nose-to-tail without overlap
    if (s.reinforcementTiles.length > 1) {
      s.reinforcementTiles.sort((a, b) => b.z - a.z);
    }

    const catchHalfW = Math.min(1.55, Math.max(BASE_PICKUP_HALF_WIDTH, s.squadHalfWidth * 0.85));
    const xOverlap =
      s.playerX <= LEFT_LANE_MAX_X + 0.75 &&
      s.playerX - catchHalfW <= LEFT_LANE_MAX_X - 0.15 &&
      s.playerX + catchHalfW >= LEFT_LANE_MIN_X + 0.15;

    let blockedFrontZ = Infinity;
    let write = 0;

    for (let i = 0; i < s.reinforcementTiles.length; i++) {
      const tile = s.reinforcementTiles[i];
      tile.speed = beltSpeed;
      const desiredZ = tile.z + beltSpeed * dt;

      if (blockerActive && tile.z <= blockerStopZ + 0.05) {
        const stopZ = Math.min(blockerStopZ, blockedFrontZ - REINFORCEMENT_TILE_PITCH);
        if (desiredZ >= stopZ) {
          tile.z = stopZ;
          tile.heldByBlocker = true;
        } else {
          tile.z = desiredZ;
          tile.heldByBlocker = false;
        }
        blockedFrontZ = tile.z;
      } else {
        tile.heldByBlocker = false;
        tile.z = desiredZ;
      }

      const zDist = Math.abs(tile.z - PLAYER_Z);
      if (zDist <= 1.05 && xOverlap) {
        this.addSquad(tile.value);
        s.pickupCombo = Math.min(24, s.pickupCombo + 1);
        s.pickupComboTimer = 0.95;
        s.events.push({
          type: 'pickup',
          x: tile.x,
          z: tile.z,
          value: tile.value,
          label: `+${tile.value}`,
          color: 0x38bdf8,
        });
        continue;
      }

      if (tile.z > DESPAWN_Z) {
        continue;
      }

      if (write !== i) {
        s.reinforcementTiles[write] = tile;
      }
      write++;
    }
    s.reinforcementTiles.length = write;

    // Continuous gapless spawning: pack new tiles tightly right behind the tail of the train
    let backmostZ = Infinity;
    for (let i = 0; i < s.reinforcementTiles.length; i++) {
      if (s.reinforcementTiles[i].z < backmostZ) {
        backmostZ = s.reinforcementTiles[i].z;
      }
    }

    if (backmostZ === Infinity) {
      this.spawnReinforcementTile(SPAWN_Z, def.leftTileValue, false, beltSpeed);
      backmostZ = SPAWN_Z;
    }

    while (
      s.reinforcementTiles.length < MAX_REINFORCEMENT_TILES &&
      backmostZ >= SPAWN_Z + REINFORCEMENT_TILE_PITCH
    ) {
      backmostZ -= REINFORCEMENT_TILE_PITCH;
      this.spawnReinforcementTile(backmostZ, def.leftTileValue, false, beltSpeed);
    }
  }

  private spawnReinforcementTile(
    z: number,
    value: number,
    heldByBlocker: boolean,
    speed = LEFT_TILE_BASE_SPEED,
  ): void {
    this.state.reinforcementTiles.push({
      id: this.nextId++,
      x: LEFT_LANE_CENTER_X,
      z,
      value,
      speed,
      heldByBlocker,
    });
  }

  private updateShooting(dt: number): void {
    const s = this.state;
    const weapon = this.getCurrentWeapon();

    s.fireCooldown -= dt;
    if (s.fireCooldown > 0 || s.squadSlots.length === 0) return;

    // Gentle fire-rate scaling in overdrive while staying bullet-budget friendly
    const overdriveRateScale = s.overdriveLevel > 0 ? Math.min(1.35, 1 + s.overdriveLevel * 0.05) : 1;
    s.fireCooldown += 1 / (weapon.fireRate * overdriveRateScale);

    const damageMult = s.damageMultiplier;
    const totalSlots = s.squadSlots.length;
    const streamCount = Math.min(totalSlots, MAX_FIRE_STREAMS);
    const totalPower = s.squadCount;
    const streamPower = totalPower / streamCount;

    // Animate lively staggered recoil across all visible squad units
    this.recoilPhase = (this.recoilPhase + 1) % 3;
    for (let u = 0; u < totalSlots; u++) {
      if (totalSlots <= MAX_FIRE_STREAMS || u % 3 === this.recoilPhase) {
        s.squadSlots[u].recoil = 1.0;
      }
    }

    const activeColor =
      s.overdriveLevel > 0 ? getOverdriveMeta(s.overdriveLevel).color : weapon.bulletColor;
    const extraPierce = s.overdriveLevel > 0 ? Math.min(4, Math.floor(s.overdriveLevel / 2)) : 0;
    const extraRadius = s.overdriveLevel > 0 ? Math.min(0.6, s.overdriveLevel * 0.1) : 0;
    const sizeBoost = Math.min(1.45, 1 + Math.log10(Math.max(1, streamPower)) * 0.22);

    let firedAny = false;
    for (let k = 0; k < streamCount; k++) {
      // Sample evenly across squad slots so muzzle X spans the full squad width
      const slotIdx =
        streamCount === totalSlots ? k : Math.floor(((k + 0.5) * totalSlots) / streamCount);
      const slot = s.squadSlots[slotIdx];
      slot.recoil = 1.0;

      for (let p = 0; p < weapon.pellets; p++) {
        if (s.bullets.length >= MAX_BULLETS) break;

        let angle = 0;
        let offsetX = 0;
        if (weapon.pellets > 1) {
          const t = p / (weapon.pellets - 1) - 0.5;
          angle = t * weapon.spreadRad;
          if (weapon.pellets === 2 && weapon.spreadRad <= 0.08) {
            offsetX = t * 0.28;
          }
        }

        const speed = weapon.bulletSpeed;
        s.bullets.push({
          id: this.nextId++,
          x: slot.x + offsetX,
          z: slot.z - 0.55,
          vx: Math.sin(angle) * speed,
          vz: -Math.cos(angle) * speed,
          damage: weapon.damage * streamPower * damageMult,
          pierceLeft: weapon.pierce + extraPierce,
          hitIds: [],
          explosionRadius: weapon.explosionRadius > 0 ? weapon.explosionRadius + extraRadius : 0,
          splashFactor: weapon.splashFactor,
          knockback: weapon.knockback,
          color: slot.isGold && s.overdriveLevel === 0 ? 0xfef08a : activeColor,
          length: weapon.bulletLength * (0.95 + sizeBoost * 0.12),
          radius: weapon.bulletRadius * sizeBoost,
          fromGold: slot.isGold,
        });
        firedAny = true;
      }
    }

    if (firedAny && this.shootSoundCooldown <= 0) {
      this.shootSoundCooldown = Math.max(0.075, 0.24 / Math.max(1, weapon.fireRate * 0.5));
      s.events.push({
        type: 'shoot',
        x: s.playerX,
        z: PLAYER_Z,
        value: s.weaponTier + s.overdriveLevel,
      });
    }
  }

  private removeBulletAt(index: number): void {
    const bullets = this.state.bullets;
    const last = bullets.length - 1;
    if (index !== last) {
      bullets[index] = bullets[last];
    }
    bullets.pop();
  }

  private updateBullets(dt: number): void {
    const s = this.state;
    const crate = s.crate;
    const blocker = s.leftBlocker;

    for (let i = s.bullets.length - 1; i >= 0; i--) {
      const b = s.bullets[i];
      b.x += b.vx * dt;
      b.z += b.vz * dt;

      if (b.z < SPAWN_Z - 3 || b.x < LEFT_LANE_MIN_X - 1 || b.x > RIGHT_LANE_CENTER_X + 3) {
        this.removeBulletAt(i);
        continue;
      }

      // 1. Check Right-Lane Weapon Crate hit (require moving toward right lane so center-lane play never accidentally cracks it)
      if (
        crate.dropY <= 0.6 &&
        s.playerX >= RIGHT_LANE_MIN_X - 0.75 &&
        b.x >= RIGHT_LANE_MIN_X - 0.15 &&
        Math.abs(b.x - crate.x) <= CRATE_HALF_W + b.radius &&
        Math.abs(b.z - crate.z) <= CRATE_HALF_D + b.radius
      ) {
        this.damageCrate(b.damage, b.x, b.z);
        this.removeBulletAt(i);
        continue;
      }

      // 2. Check Left-Lane Blocker hit
      if (
        blocker.active &&
        b.x <= LEFT_LANE_MAX_X + 0.15 &&
        Math.abs(b.x - blocker.x) <= BLOCKER_HALF_W + b.radius &&
        Math.abs(b.z - blocker.z) <= BLOCKER_HALF_D + b.radius
      ) {
        this.damageLeftBlocker(b.damage, b.x, b.z);
        this.removeBulletAt(i);
        continue;
      }

      // 3. Check Center-Lane Enemies via Z-buckets (fast O(local) check)
      if (b.x >= CENTER_LANE_MIN_X - 0.6 && b.x <= CENTER_LANE_MAX_X + 0.6) {
        const minBucket = this.getBucketIndex(b.z - 1.8);
        const maxBucket = this.getBucketIndex(b.z + 1.8);
        let destroyed = false;

        for (let bk = minBucket; bk <= maxBucket && !destroyed; bk++) {
          const list = this.enemyBuckets[bk];
          for (let j = 0; j < list.length; j++) {
            const e = list[j];
            if (e.hp <= 0) continue;
            if (b.hitIds.length > 0 && b.hitIds.includes(e.id)) continue;

            const dx = b.x - e.x;
            const dz = b.z - e.z;
            const hitR = e.radius + b.radius + 0.1;
            if (dx * dx + dz * dz <= hitR * hitR) {
              if (b.pierceLeft > 1) {
                b.hitIds.push(e.id);
              }
              this.damageEnemyRef(e, b.damage, b.knockback);

              if (b.explosionRadius > 0) {
                this.applySplashDamage(b.x, b.z, b.explosionRadius, b.damage * b.splashFactor, e.id);
                if (this.tickExplosionEvents < 3) {
                  this.tickExplosionEvents++;
                  s.events.push({
                    type: 'explosion',
                    x: b.x,
                    z: b.z,
                    radius: b.explosionRadius,
                    color: b.color,
                  });
                }
              }

              b.pierceLeft -= 1;
              if (b.pierceLeft <= 0) {
                destroyed = true;
                break;
              }
            }
          }
        }

        if (destroyed) {
          this.removeBulletAt(i);
          continue;
        }
      }
    }
  }

  private damageCrate(damage: number, hitX: number, hitZ: number): void {
    const s = this.state;
    const crate = s.crate;
    crate.hp = Math.max(0, crate.hp - damage);
    crate.hitFlash = 0.06;
    crate.shake = Math.min(1, crate.shake + 0.45);

    if (this.tickHitEvents < 4) {
      this.tickHitEvents++;
      s.events.push({
        type: 'crate_hit',
        x: hitX,
        z: hitZ,
        color: 0xfbbf24,
      });
    }

    if (crate.hp <= 0) {
      s.stats.cratesBroken += 1;
      s.hitStopTimer = 0.042;
      s.upgradeGlowTimer = 1.1;

      if (crate.isOverdrive) {
        s.overdriveLevel += 1;
        s.damageMultiplier = 1 + s.overdriveLevel * OVERDRIVE_DAMAGE_BONUS;
        const meta = getOverdriveMeta(s.overdriveLevel);
        s.events.push({
          type: 'crate_break',
          x: crate.x,
          z: crate.z,
          label: `进化：${meta.name}（伤害+${Math.round(OVERDRIVE_DAMAGE_BONUS * 100)}%）！`,
          color: meta.color,
        });
      } else {
        s.weaponTier = crate.targetTier;
        const newWeapon = this.getCurrentWeapon();
        s.events.push({
          type: 'crate_break',
          x: crate.x,
          z: crate.z,
          label: `解锁 T${newWeapon.tier}：${newWeapon.name}！`,
          color: newWeapon.bulletColor,
        });
      }

      s.crate = this.createCrateForNextTier(s.weaponTier, s.overdriveLevel, true);
    }
  }

  private damageLeftBlocker(damage: number, hitX: number, hitZ: number): void {
    const s = this.state;
    const b = s.leftBlocker;
    if (!b.active) return;

    b.hp = Math.max(0, b.hp - damage);
    b.hitFlash = 0.06;
    b.shake = Math.min(1, b.shake + 0.45);
    if (this.tickHitEvents < 4) {
      this.tickHitEvents++;
      s.events.push({
        type: 'blocker_hit',
        x: hitX,
        z: hitZ,
        color: 0x38bdf8,
      });
    }

    if (b.hp <= 0) {
      b.active = false;
      s.events.push({
        type: 'blocker_break',
        x: b.x,
        z: b.z,
        label: '增援闸门开启！',
        color: 0x38bdf8,
      });
      // Upgrade the front queued tiles cleanly in-place (preserving tight packing without overlaps)
      const behindTiles = s.reinforcementTiles
        .filter((t) => t.z <= LEFT_BLOCKER_Z)
        .sort((a, c) => c.z - a.z);
      let upgraded = 0;
      for (const t of behindTiles) {
        t.heldByBlocker = false;
        if (upgraded < b.rewardCount) {
          t.value = Math.max(t.value, b.rewardValue);
          upgraded++;
        }
      }
      // If fewer tiles were queued behind the blocker than rewardCount, pad tightly behind them
      let spawnZ =
        behindTiles.length > 0
          ? behindTiles[behindTiles.length - 1].z - REINFORCEMENT_TILE_PITCH
          : LEFT_BLOCKER_Z - 1.5;
      const beltSpeed = getWaveDef(s.wave).leftTileSpeed;
      while (upgraded < b.rewardCount && s.reinforcementTiles.length < MAX_REINFORCEMENT_TILES) {
        this.spawnReinforcementTile(spawnZ, b.rewardValue, false, beltSpeed);
        spawnZ -= REINFORCEMENT_TILE_PITCH;
        upgraded++;
      }
    }
  }

  private damageEnemyRef(e: Enemy, damage: number, knockback: number): void {
    if (e.hp <= 0) return;
    const s = this.state;

    e.hp -= damage;
    e.hitFlash = 0.065;
    if (e.kind === 'mob' && knockback > 0) {
      e.z = Math.max(SPAWN_Z, e.z - knockback);
    }

    if (e.hp <= 0) {
      const isElite = e.kind !== 'mob';
      s.stats.kills += 1;
      if (isElite) s.stats.eliteKills += 1;
      if (isElite || this.tickKillBurstEvents < 8) {
        if (!isElite) this.tickKillBurstEvents++;
        s.events.push({
          type: 'enemy_kill',
          x: e.x,
          z: e.z,
          isElite,
          color: isElite ? 0xfacc15 : 0xef4444,
          label: e.kind === 'boss' ? 'BOSS 击破！' : isElite ? '精英击杀！' : undefined,
        });
      }
    }
  }

  private applySplashDamage(
    cx: number,
    cz: number,
    radius: number,
    damage: number,
    skipEnemyId: number,
  ): void {
    const r2 = radius * radius;
    const minBucket = this.getBucketIndex(cz - radius - 1.5);
    const maxBucket = this.getBucketIndex(cz + radius + 1.5);

    for (let bk = minBucket; bk <= maxBucket; bk++) {
      const list = this.enemyBuckets[bk];
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (e.hp <= 0 || e.id === skipEnemyId) continue;
        const dx = e.x - cx;
        const dz = e.z - cz;
        if (dx * dx + dz * dz <= r2) {
          this.damageEnemyRef(e, damage, 0.08);
        }
      }
    }
  }

  private updateEnemies(dt: number): void {
    const s = this.state;
    const enemies = s.enemies;
    let eliteDanger = false;

    // 1. Advance enemies & check defense line breach
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      e.z += e.speed * dt;
      e.wobblePhase += dt * (e.kind === 'mob' ? 12 : 6);
      e.hitFlash = Math.max(0, e.hitFlash - dt);

      if (e.kind !== 'mob' && e.z >= DEFENSE_LINE_Z - 10.0) {
        eliteDanger = true;
      }

      if (e.z + e.radius * 0.4 >= DEFENSE_LINE_Z) {
        if (e.kind !== 'mob') {
          s.defenseHp = 0;
          s.squadCount = 0;
          this.rebuildSquadSlots();
          s.breachFlashTimer = 0.8;
          s.phase = 'gameover';
          s.events.push({
            type: 'elite_wipe',
            x: e.x,
            z: DEFENSE_LINE_Z,
            isElite: true,
            label: '防线崩塌！精英突围！',
            color: 0xef4444,
          });
          return;
        }

        enemies.splice(i, 1);
        s.defenseHp = Math.max(0, s.defenseHp - 1);
        if (s.squadCount > 1) {
          s.squadCount -= 1;
          this.rebuildSquadSlots();
        }
        s.breachFlashTimer = 0.32;
        s.events.push({
          type: 'breach',
          x: e.x,
          z: DEFENSE_LINE_Z,
          value: 1,
          label: '-1 防线 / -1 兵力',
          color: 0xf87171,
        });

        if (s.defenseHp <= 0) {
          s.squadCount = 0;
          this.rebuildSquadSlots();
          s.phase = 'gameover';
          return;
        }
      }
    }

    s.defenseAlertTimer = eliteDanger
      ? Math.min(1, s.defenseAlertTimer + dt * 4)
      : Math.max(0, s.defenseAlertTimer - dt * 3);

    // 2. Fast zero-allocation Z-bucket separation so huge 400+ mob walls stay packed & smooth
    for (let b = 0; b < GRID_BUCKET_COUNT; b++) {
      this.enemyBuckets[b].length = 0;
    }
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.kind !== 'mob') continue;
      this.enemyBuckets[this.getBucketIndex(e.z)].push(e);
    }

    const pushFactor = Math.min(0.4, dt * 9);
    for (let bk = 0; bk < GRID_BUCKET_COUNT; bk++) {
      const list = this.enemyBuckets[bk];
      const len = list.length;
      if (len === 0) continue;

      const nextList = bk + 1 < GRID_BUCKET_COUNT ? this.enemyBuckets[bk + 1] : null;
      const nextLen = nextList ? nextList.length : 0;

      for (let i = 0; i < len; i++) {
        const a = list[i];
        // Limit local neighbor checks per mob to keep worst-case O(N) even in ultra-dense piles
        const maxJ = Math.min(len, i + 10);
        for (let j = i + 1; j < maxJ; j++) {
          this.separatePair(a, list[j], pushFactor);
        }
        if (nextList) {
          const maxN = Math.min(nextLen, 6);
          for (let j = 0; j < maxN; j++) {
            this.separatePair(a, nextList[j], pushFactor);
          }
        }
        const minX = CENTER_LANE_MIN_X + a.radius + 0.06;
        const maxX = CENTER_LANE_MAX_X - a.radius - 0.06;
        if (a.x < minX) a.x = minX;
        else if (a.x > maxX) a.x = maxX;
      }
    }
  }

  private separatePair(a: Enemy, b: Enemy, pushFactor: number): void {
    const dx = a.x - b.x;
    const dz = a.z - b.z;
    const minDist = a.radius + b.radius;
    const d2 = dx * dx + dz * dz;
    if (d2 >= minDist * minDist || d2 < 1e-6) return;

    const d = Math.sqrt(d2);
    const push = ((minDist - d) / d) * pushFactor;
    const ox = dx * push;
    const oz = dz * push * 0.35;
    a.x += ox;
    b.x -= ox;
    a.z += oz;
    b.z -= oz;
  }

  private checkWaveCompletion(): void {
    const s = this.state;
    if (s.phase !== 'playing') return;

    const def = getWaveDef(s.wave);
    const allSpawned = s.waveMobsSpawned >= def.mobCount && s.waveElitesSpawned >= def.eliteCount;
    if (!allSpawned) return;

    if (s.enemies.length === 0) {
      if (!s.endlessMode && s.wave >= TOTAL_CAMPAIGN_WAVES) {
        s.phase = 'victory';
        s.events.push({
          type: 'victory',
          x: 0,
          z: 0,
          label: '守关成功！',
          color: 0x4ade80,
        });
        return;
      }
      this.advanceWave();
    }
  }

  private advanceWave(): void {
    const s = this.state;
    s.wave += 1;
    s.waveElapsed = 0;
    s.waveMobsSpawned = 0;
    s.waveElitesSpawned = 0;
    this.mobSpawnAcc = 0;
  }
}
