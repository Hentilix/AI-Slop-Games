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
  MAX_BULLETS,
  MAX_ENEMIES,
  MAX_REINFORCEMENT_TILES,
  MAX_VISUAL_SQUAD_UNITS,
  PLAYER_FOLLOW_SPEED,
  PLAYER_MAX_X,
  PLAYER_MIN_X,
  PLAYER_Z,
  RIGHT_LANE_CENTER_X,
  RIGHT_LANE_MIN_X,
  SPAWN_Z,
} from '../config/constants';
import {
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

// Precomputed spiral offsets for up to 24 visible squad units
const FORMATION_OFFSETS: ReadonlyArray<{ dx: number; dz: number }> = (() => {
  const pts: Array<{ dx: number; dz: number }> = [{ dx: 0, dz: 0 }];
  const goldenAngle = 2.399963229728653;
  for (let i = 1; i < MAX_VISUAL_SQUAD_UNITS; i++) {
    const r = 0.56 * Math.sqrt(i);
    const a = i * goldenAngle;
    pts.push({
      dx: Math.cos(a) * r * 1.18,
      dz: Math.sin(a) * r * 0.72,
    });
  }
  return pts;
})();

export class GameSimulation {
  public state: SimState;
  private rng: SeededRng;
  private nextId = 1;
  private mobSpawnAcc = 0;
  private tileSpawnAcc = 0;
  private blockerSpawnedForWave = 0;
  private shootSoundCooldown = 0;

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
    this.tileSpawnAcc = 0;
    this.blockerSpawnedForWave = 0;
    this.shootSoundCooldown = 0;
    this.state = this.createInitialState();
    this.rebuildSquadSlots();
  }

  public startGame(): void {
    if (this.state.phase !== 'title') {
      this.reset();
    }
    this.state.phase = 'playing';
    // Seed 2 starter +1 tiles already visible on the left conveyor for immediate visual pull
    this.spawnReinforcementTile(-12, 1, false);
    this.spawnReinforcementTile(-3, 1, false);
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

    s.stats.elapsedTime += dt;
    s.conveyorOffset = (s.conveyorOffset + dt * 7.8) % 4;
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
    this.updateBullets(dt);
    this.updateEnemies(dt);
    this.checkWaveCompletion();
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
      visualKind: weaponDef.visualKind,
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

    // Spawn normal mobs across wave duration
    if (s.waveMobsSpawned < def.mobCount) {
      const rate = def.mobCount / Math.max(1, def.duration);
      this.mobSpawnAcc += rate * dt;
      while (this.mobSpawnAcc >= 1 && s.waveMobsSpawned < def.mobCount) {
        this.mobSpawnAcc -= 1;
        this.spawnEnemy('mob', def.mobHp, def.mobSpeed);
        s.waveMobsSpawned += 1;
      }
    }

    // Spawn elites / boss at paced intervals during the wave
    if (def.eliteCount > 0 && s.waveElitesSpawned < def.eliteCount) {
      const triggerFrac = (s.waveElitesSpawned + 0.45) / (def.eliteCount + 0.5);
      if (s.waveElapsed >= def.duration * triggerFrac) {
        const kind: EnemyKind = def.isBossWave ? 'boss' : 'elite';
        this.spawnEnemy(kind, def.eliteHp, def.eliteSpeed);
        s.waveElitesSpawned += 1;
        s.waveBannerTimer = 3.0;
        s.events.push({
          type: 'elite_spawn',
          x: 0,
          z: SPAWN_Z,
          isElite: true,
          label: kind === 'boss' ? '终极 BOSS 来袭！' : '精英怪来袭！',
        });
      }
    }
  }

  private spawnEnemy(kind: EnemyKind, hp: number, speed: number): void {
    if (this.state.enemies.length >= MAX_ENEMIES) return;
    const radius = kind === 'boss' ? 1.45 : kind === 'elite' ? 1.05 : 0.34;
    const margin = radius + 0.12;
    const x =
      kind === 'mob'
        ? this.rng.range(CENTER_LANE_MIN_X + margin, CENTER_LANE_MAX_X - margin)
        : this.rng.range(-0.9, 0.9);
    const z = SPAWN_Z - this.rng.range(0, 2.2);

    this.state.enemies.push({
      id: this.nextId++,
      kind,
      x,
      z,
      radius,
      hp,
      maxHp: hp,
      speed: kind === 'mob' ? speed * this.rng.range(0.92, 1.08) : speed,
      hitFlash: 0,
      wobblePhase: this.rng.range(0, Math.PI * 2),
    });
  }

  private updateLeftLane(dt: number): void {
    const s = this.state;
    const def = getWaveDef(s.wave);

    this.tileSpawnAcc += dt;
    if (this.tileSpawnAcc >= def.leftTileInterval) {
      this.tileSpawnAcc -= def.leftTileInterval;
      if (s.reinforcementTiles.length < MAX_REINFORCEMENT_TILES) {
        this.spawnReinforcementTile(SPAWN_Z + 4, def.leftTileValue, false);
      }
    }

    const blockerActive = s.leftBlocker.active;
    const blockerStopZ = LEFT_BLOCKER_Z - 1.5;

    for (let i = s.reinforcementTiles.length - 1; i >= 0; i--) {
      const tile = s.reinforcementTiles[i];
      const nextZ = tile.z + tile.speed * dt;

      if (blockerActive && tile.z <= blockerStopZ && nextZ >= blockerStopZ) {
        // Queue behind blocker with tidy spacing
        tile.z = blockerStopZ;
        tile.heldByBlocker = true;
      } else {
        tile.heldByBlocker = false;
        tile.z = nextZ;
      }

      // Direct collision / catch with player's squad footprint (per user choice #1)
      const zDist = Math.abs(tile.z - PLAYER_Z);
      const catchHalfW = Math.max(BASE_PICKUP_HALF_WIDTH, s.squadHalfWidth + 0.55);
      const xOverlap =
        s.playerX - catchHalfW <= LEFT_LANE_MAX_X - 0.15 &&
        s.playerX + catchHalfW >= LEFT_LANE_MIN_X + 0.15;

      if (zDist <= 1.25 && xOverlap) {
        this.addSquad(tile.value);
        s.pickupCombo = Math.min(20, s.pickupCombo + 1);
        s.pickupComboTimer = 1.6;
        s.events.push({
          type: 'pickup',
          x: tile.x,
          z: tile.z,
          value: tile.value,
          label: `+${tile.value}`,
          color: 0x38bdf8,
        });
        s.reinforcementTiles.splice(i, 1);
        continue;
      }

      if (tile.z > DESPAWN_Z) {
        s.reinforcementTiles.splice(i, 1);
      }
    }
  }

  private spawnReinforcementTile(z: number, value: number, heldByBlocker: boolean): void {
    this.state.reinforcementTiles.push({
      id: this.nextId++,
      x: LEFT_LANE_CENTER_X,
      z,
      value,
      speed: 8.6,
      heldByBlocker,
    });
  }

  private updateShooting(dt: number): void {
    const s = this.state;
    const weapon = this.getCurrentWeapon();

    s.fireCooldown -= dt;
    if (s.fireCooldown > 0 || s.squadSlots.length === 0) return;

    s.fireCooldown += 1 / weapon.fireRate;
    const damageMult = s.damageMultiplier;

    let firedAny = false;
    for (let u = 0; u < s.squadSlots.length; u++) {
      const slot = s.squadSlots[u];
      slot.recoil = 1.0;

      for (let p = 0; p < weapon.pellets; p++) {
        if (s.bullets.length >= MAX_BULLETS) break;

        let angle = 0;
        let offsetX = 0;
        if (weapon.pellets > 1) {
          const t = p / (weapon.pellets - 1) - 0.5;
          angle = t * weapon.spreadRad;
          if (weapon.pellets === 2 && weapon.spreadRad <= 0.06) {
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
          damage: weapon.damage * slot.powerWeight * damageMult,
          pierceLeft: weapon.pierce,
          hitIds: [],
          explosionRadius: weapon.explosionRadius,
          splashFactor: weapon.splashFactor,
          knockback: weapon.knockback,
          color: slot.isGold ? 0xfef08a : weapon.bulletColor,
          length: weapon.bulletLength,
          radius: weapon.bulletRadius * (slot.isGold ? 1.2 : 1.0),
          fromGold: slot.isGold,
        });
        firedAny = true;
      }
    }

    if (firedAny && this.shootSoundCooldown <= 0) {
      this.shootSoundCooldown = Math.max(0.065, 0.22 / Math.max(1, weapon.fireRate * 0.5));
      s.events.push({
        type: 'shoot',
        x: s.playerX,
        z: PLAYER_Z,
        value: s.weaponTier,
      });
    }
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
        s.bullets.splice(i, 1);
        continue;
      }

      // 1. Check Right-Lane Weapon Crate hit
      if (
        crate.dropY <= 0.6 &&
        b.x >= RIGHT_LANE_MIN_X - 0.15 &&
        Math.abs(b.x - crate.x) <= CRATE_HALF_W + b.radius &&
        Math.abs(b.z - crate.z) <= CRATE_HALF_D + b.radius
      ) {
        this.damageCrate(b.damage, b.x, b.z);
        s.bullets.splice(i, 1);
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
        s.bullets.splice(i, 1);
        continue;
      }

      // 3. Check Center-Lane Enemies
      if (b.x >= CENTER_LANE_MIN_X - 0.6 && b.x <= CENTER_LANE_MAX_X + 0.6) {
        let destroyed = false;
        for (let eIdx = s.enemies.length - 1; eIdx >= 0; eIdx--) {
          const e = s.enemies[eIdx];
          if (b.hitIds.includes(e.id)) continue;

          const dx = b.x - e.x;
          const dz = b.z - e.z;
          const hitR = e.radius + b.radius + 0.08;
          if (dx * dx + dz * dz <= hitR * hitR) {
            b.hitIds.push(e.id);
            this.damageEnemy(eIdx, b.damage, b.knockback);

            if (b.explosionRadius > 0) {
              this.applySplashDamage(b.x, b.z, b.explosionRadius, b.damage * b.splashFactor, e.id);
              s.events.push({
                type: 'explosion',
                x: b.x,
                z: b.z,
                radius: b.explosionRadius,
                color: b.color,
              });
            }

            b.pierceLeft -= 1;
            if (b.pierceLeft <= 0) {
              destroyed = true;
              break;
            }
          }
        }
        if (destroyed) {
          s.bullets.splice(i, 1);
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

    s.events.push({
      type: 'crate_hit',
      x: hitX,
      z: hitZ,
      color: 0xfbbf24,
    });

    if (crate.hp <= 0) {
      s.stats.cratesBroken += 1;
      s.hitStopTimer = 0.042;
      s.upgradeGlowTimer = 1.1;

      if (crate.isOverdrive) {
        s.overdriveLevel += 1;
        s.damageMultiplier = 1 + s.overdriveLevel * OVERDRIVE_DAMAGE_BONUS;
        s.events.push({
          type: 'crate_break',
          x: crate.x,
          z: crate.z,
          label: `火力超载 +${Math.round(OVERDRIVE_DAMAGE_BONUS * 100)}%！`,
          color: 0xf59e0b,
        });
      } else {
        s.weaponTier = crate.targetTier;
        const newWeapon = this.getCurrentWeapon();
        s.events.push({
          type: 'crate_break',
          x: crate.x,
          z: crate.z,
          label: `解锁：${newWeapon.name}！`,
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
    s.events.push({
      type: 'blocker_hit',
      x: hitX,
      z: hitZ,
      color: 0x38bdf8,
    });

    if (b.hp <= 0) {
      b.active = false;
      s.events.push({
        type: 'blocker_break',
        x: b.x,
        z: b.z,
        label: '增援闸门开启！',
        color: 0x38bdf8,
      });
      // Release a juicy train of bonus tiles!
      for (let k = 0; k < b.rewardCount; k++) {
        if (s.reinforcementTiles.length >= MAX_REINFORCEMENT_TILES) break;
        this.spawnReinforcementTile(LEFT_BLOCKER_Z - 1.2 - k * 2.1, b.rewardValue, false);
      }
    }
  }

  private damageEnemy(enemyIndex: number, damage: number, knockback: number): void {
    const s = this.state;
    const e = s.enemies[enemyIndex];
    if (!e) return;

    e.hp -= damage;
    e.hitFlash = 0.065;
    if (e.kind === 'mob' && knockback > 0) {
      e.z = Math.max(SPAWN_Z, e.z - knockback);
    }

    if (e.hp <= 0) {
      const isElite = e.kind !== 'mob';
      s.stats.kills += 1;
      if (isElite) s.stats.eliteKills += 1;
      s.events.push({
        type: 'enemy_kill',
        x: e.x,
        z: e.z,
        isElite,
        color: isElite ? 0xfacc15 : 0xef4444,
        label: e.kind === 'boss' ? 'BOSS 击破！' : isElite ? '精英击杀！' : undefined,
      });
      s.enemies.splice(enemyIndex, 1);
    } else {
      s.events.push({
        type: 'enemy_hit',
        x: e.x,
        z: e.z,
      });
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
    const enemies = this.state.enemies;
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      if (e.id === skipEnemyId) continue;
      const dx = e.x - cx;
      const dz = e.z - cz;
      if (dx * dx + dz * dz <= r2) {
        this.damageEnemy(i, damage, 0.18);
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

      if (e.kind !== 'mob' && e.z >= DEFENSE_LINE_Z - 9.0) {
        eliteDanger = true;
      }

      if (e.z + e.radius * 0.4 >= DEFENSE_LINE_Z) {
        if (e.kind !== 'mob') {
          // Per user rule #3: Elite/Boss breaching the line causes instant total wipe!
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

        // Per user rule #3: Normal mob deducts defense HP AND sacrifices 1 squad member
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

    s.defenseAlertTimer = eliteDanger ? Math.min(1, s.defenseAlertTimer + dt * 4) : Math.max(0, s.defenseAlertTimer - dt * 3);

    // 2. Lightweight local separation for normal mobs so the swarm feels dense & organic
    // Bucket by Z (bucket size = 1.2) for O(n) average performance even at 500+ mobs
    const buckets = new Map<number, Enemy[]>();
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.kind !== 'mob') continue;
      const bKey = Math.floor(e.z / 1.2);
      let list = buckets.get(bKey);
      if (!list) {
        list = [];
        buckets.set(bKey, list);
      }
      list.push(e);
    }

    for (const [bKey, list] of buckets) {
      const neighbor = buckets.get(bKey + 1);
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        // Same bucket
        for (let j = i + 1; j < list.length; j++) {
          this.separatePair(a, list[j], dt);
        }
        // Next bucket
        if (neighbor) {
          for (let j = 0; j < neighbor.length; j++) {
            this.separatePair(a, neighbor[j], dt);
          }
        }
        // Clamp strictly within center lane
        const minX = CENTER_LANE_MIN_X + a.radius + 0.08;
        const maxX = CENTER_LANE_MAX_X - a.radius - 0.08;
        if (a.x < minX) a.x = minX;
        else if (a.x > maxX) a.x = maxX;
      }
    }
  }

  private separatePair(a: Enemy, b: Enemy, dt: number): void {
    const dx = a.x - b.x;
    const dz = a.z - b.z;
    const minDist = a.radius + b.radius;
    const d2 = dx * dx + dz * dz;
    if (d2 >= minDist * minDist || d2 < 1e-6) return;

    const d = Math.sqrt(d2);
    const push = ((minDist - d) / d) * Math.min(0.45, dt * 10);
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
