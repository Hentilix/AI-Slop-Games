import {
  BASE_PICKUP_HALF_WIDTH,
  BLOCKER_HALF_D,
  BLOCKER_HALF_W,
  CENTER_LANE_MAX_X,
  CENTER_LANE_MIN_X,
  CRATE_HALF_D,
  CRATE_HALF_W,
  MAX_RIGHT_CRATES,
  RIGHT_CONVEYOR_SPEED,
  RIGHT_CRATE_EXPIRE_Z,
  RIGHT_CRATE_INITIAL_FRONT_Z,
  RIGHT_CRATE_PITCH,
  RIGHT_CRATE_SHOOTABLE_MIN_Z,
  RIGHT_CRATE_SPAWN_Z,
  DEFENSE_LINE_Z,
  DESPAWN_Z,
  GATE_HALF_W,
  GATE_MAX_X,
  GATE_MIN_X,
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
  MAX_MULTIPLIER_GATES,
  MAX_REINFORCEMENT_TILES,
  MAX_VISUAL_SQUAD_UNITS,
  PLAYER_FOLLOW_SPEED,
  PLAYER_MAX_X,
  PLAYER_MIN_X,
  PLAYER_Z,
  REINFORCEMENT_TILE_PITCH,
  RIGHT_CRATE_SLOT_X,
  RIGHT_LANE_CENTER_X,
  RIGHT_LANE_MIN_X,
  SPAWN_Z,
} from '../config/constants';
import {
  getOverdriveMeta,
  MAX_WEAPON_RANK,
  MAX_WEAPON_TIER,
  OVERDRIVE_BASE_CRATE_HP,
  OVERDRIVE_DAMAGE_BONUS,
  OVERDRIVE_HP_GROWTH,
  WEAPON_RANK_BANDS,
  WEAPONS,
  type WeaponDef,
} from '../config/weapons';
import { getWaveDef, TOTAL_CAMPAIGN_WAVES } from '../config/waves';
import { SeededRng } from './rng';
import type {
  Enemy,
  EnemyKind,
  GameMode,
  MultiplierGate,
  SimState,
  SquadUnitSlot,
  StatBuffKind,
  WeaponCrate,
} from './types';

type CrateOption = Omit<WeaponCrate, 'id' | 'pairId' | 'z'>;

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
  private nonWeaponPicksAtRank = 0;
  private lastPairKind = '';
  private shootSoundCooldown = 0;
  private recoilPhase = 0;
  private gateRespawnCooldown = 0;
  private gateCycleCount = 0;
  private nextStreakMilestone = 30;
  private modePreference: GameMode = 'classic';

  // Reusable flat Z-buckets for fast O(1) neighborhood lookups (bullets, splash, separation)
  private enemyBuckets: Enemy[][] = Array.from({ length: GRID_BUCKET_COUNT }, () => []);
  // Per-tick FX event throttles so dense AOE battles stay 60 FPS on mobile
  private tickExplosionEvents = 0;
  private tickKillBurstEvents = 0;
  private tickHitEvents = 0;
  private tickGateEvents = 0;

  constructor(seed = 20261226, mode: GameMode = 'classic') {
    this.rng = new SeededRng(seed);
    this.modePreference = mode;
    this.state = this.createInitialState();
    this.rebuildSquadSlots();
  }

  public getCurrentWeapon(): WeaponDef {
    return WEAPONS[this.state.weaponTier];
  }

  public setMode(mode: GameMode): void {
    this.modePreference = mode;
    this.state.mode = mode;
    if (mode === 'classic') {
      this.state.multiplierGates.length = 0;
    }
  }

  public setPaused(paused: boolean): void {
    if (this.state.phase !== 'playing') {
      this.state.paused = false;
      return;
    }
    this.state.paused = paused;
  }

  public togglePause(): boolean {
    if (this.state.phase !== 'playing') return false;
    this.state.paused = !this.state.paused;
    return this.state.paused;
  }

  public returnToTitle(): void {
    this.reset();
  }

  public reset(seed = Date.now()): void {
    this.rng = new SeededRng(seed);
    this.nextId = 1;
    this.mobSpawnAcc = 0;
    this.blockerSpawnedForWave = 0;
    this.nonWeaponPicksAtRank = 0;
    this.lastPairKind = '';
    this.shootSoundCooldown = 0;
    this.recoilPhase = 0;
    this.gateRespawnCooldown = 0;
    this.gateCycleCount = 0;
    this.nextStreakMilestone = 30;
    this.state = this.createInitialState();
    this.rebuildSquadSlots();
  }

  public startGame(mode?: GameMode): void {
    if (mode) {
      this.modePreference = mode;
    }
    if (this.state.phase !== 'title') {
      this.reset();
    } else {
      this.state.mode = this.modePreference;
      this.state.paused = false;
    }
    this.state.phase = 'playing';
    for (let z = RIGHT_CRATE_INITIAL_FRONT_Z; z >= RIGHT_CRATE_SPAWN_Z; z -= RIGHT_CRATE_PITCH) {
      const pair = z === RIGHT_CRATE_INITIAL_FRONT_Z ? this.createInitialChoicePair() : this.createNextChoicePair(false);
      this.enqueuePair(z, pair);
    }
    // Pre-populate a continuous, tightly packed train of +1 tiles along the entire left conveyor
    const startSpeed = getWaveDef(1).leftTileSpeed;
    for (let z = 6.2; z >= SPAWN_Z; z -= REINFORCEMENT_TILE_PITCH) {
      if (this.state.reinforcementTiles.length >= MAX_REINFORCEMENT_TILES) break;
      this.spawnReinforcementTile(z, 1, false, startSpeed);
    }
    if (this.state.mode === 'gates') {
      this.spawnGateLayout();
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
    this.tickGateEvents = 0;

    if (s.phase !== 'playing') {
      // Gentle idle animation on title screen
      s.conveyorOffset = (s.conveyorOffset + dt * 2.5) % 4;
      return;
    }

    if (s.paused) {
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

    if (s.killStreakTimer > 0) {
      s.killStreakTimer = Math.max(0, s.killStreakTimer - dt);
      if (s.killStreakTimer === 0) {
        s.killStreak = 0;
        this.nextStreakMilestone = 30;
      }
    }

    this.updateRightConveyor(dt);
    this.updatePlayer(dt);
    this.updateMultiplierGates(dt);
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
      mode: this.modePreference,
      paused: false,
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
      weaponRank: 0,
      overdriveLevel: 0,
      damageMultiplier: 1.0,
      fireRateMultiplier: 1.0,
      bonusPierce: 0,
      bonusSplashRadius: 0,
      fireCooldown: 0,
      pickupCombo: 0,
      pickupComboTimer: 0,
      killStreak: 0,
      killStreakTimer: 0,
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
      crates: [],
      activeCrateId: null,
      rightConveyorOffset: 0,
      activeCrateSlot: -1,
      multiplierGates: [],

      conveyorOffset: 0,
      stats: {
        kills: 0,
        eliteKills: 0,
        peakSquad: INITIAL_SQUAD_COUNT,
        cratesBroken: 0,
        gatesTriggered: 0,
        bestStreak: 0,
        elapsedTime: 0,
      },
      events: [],
    };
  }

  private enqueuePair(z: number, pair: [CrateOption, CrateOption]): void {
    const pairId = this.nextId++;
    for (const option of pair) {
      this.state.crates.push({ ...option, id: this.nextId++, pairId, z });
    }
  }

  private createInitialChoicePair(): [CrateOption, CrateOption] {
    // Opening pair is always Rank 1 Weapon A vs Weapon B so players experience branching choices immediately
    const c0 = this.makeWeaponCrate(0, 1, 1.0, false);
    const c1 = this.makeWeaponCrate(1, 2, 1.0, false);
    this.lastPairKind = 'weapon_vs_weapon';
    return [c0, c1];
  }

  private getStageBaseCrateHp(weaponRank: number, overdriveLevel: number): number {
    if (weaponRank < MAX_WEAPON_RANK) {
      const band = WEAPON_RANK_BANDS[weaponRank];
      const baseHp = WEAPONS[band[0]].crateHp;
      const nonWeaponScale = 1 + this.nonWeaponPicksAtRank * 0.18;
      return Math.round(baseHp * nonWeaponScale);
    }
    const baseOd = Math.round(
      OVERDRIVE_BASE_CRATE_HP * Math.pow(OVERDRIVE_HP_GROWTH, overdriveLevel),
    );
    return Math.round(baseOd * (1 + this.nonWeaponPicksAtRank * 0.18));
  }

  private makeWeaponCrate(
    slotIndex: 0 | 1,
    tier: number,
    hpScale: number,
    animateDrop: boolean,
  ): CrateOption {
    const def = WEAPONS[tier];
    const hp = Math.max(20, Math.round(def.crateHp * hpScale));
    return {
      slotIndex,
      x: RIGHT_CRATE_SLOT_X[slotIndex],
      dropY: animateDrop ? 7.5 : 0,
      hp,
      maxHp: hp,
      rewardKind: 'weapon',
      targetTier: tier,
      isOverdrive: false,
      overdriveLevel: 0,
      tag: `武器 R${def.rank}`,
      title: def.name,
      subtitle: def.shortDesc,
      accentColor: def.bulletColor,
      visualKind: def.visualKind,
      hitFlash: 0,
      shake: 0,
    };
  }

  private makeOverdriveCrate(
    slotIndex: 0 | 1,
    nextOverdriveLevel: number,
    variant: 'blast' | 'pierce',
    hpScale: number,
    animateDrop: boolean,
  ): CrateOption {
    const meta = getOverdriveMeta(nextOverdriveLevel + (variant === 'pierce' ? 1 : 0));
    const baseHp = Math.round(
      OVERDRIVE_BASE_CRATE_HP * Math.pow(OVERDRIVE_HP_GROWTH, Math.max(0, nextOverdriveLevel - 1)),
    );
    const hp = Math.max(1000, Math.round(baseHp * hpScale));
    return {
      slotIndex,
      x: RIGHT_CRATE_SLOT_X[slotIndex],
      dropY: animateDrop ? 7.5 : 0,
      hp,
      maxHp: hp,
      rewardKind: 'weapon',
      targetTier: MAX_WEAPON_TIER,
      isOverdrive: true,
      overdriveLevel: nextOverdriveLevel,
      overdriveVariant: variant,
      tag: variant === 'blast' ? '超载·爆破' : '超载·穿甲',
      title: meta.name,
      subtitle: variant === 'blast' ? '伤害+32% · 爆炸范围↑' : '伤害+26% · 穿透+1',
      accentColor: meta.color,
      visualKind: 'overdrive',
      hitFlash: 0,
      shake: 0,
    };
  }

  private makeStatCrate(
    slotIndex: 0 | 1,
    statKind: StatBuffKind,
    stageBaseHp: number,
    wave: number,
    animateDrop: boolean,
  ): CrateOption {
    const hp = Math.max(35, Math.round(stageBaseHp * 0.65));
    if (statKind === 'damage') {
      return {
        slotIndex,
        x: RIGHT_CRATE_SLOT_X[slotIndex],
        dropY: animateDrop ? 7.5 : 0,
        hp,
        maxHp: hp,
        rewardKind: 'stat',
        targetTier: this.state.weaponTier,
        isOverdrive: false,
        overdriveLevel: 0,
        statKind: 'damage',
        statAmount: 0.35,
        tag: '强化',
        title: '火力 +35%',
        subtitle: '全队永久伤害 +35%',
        accentColor: 0xf59e0b,
        visualKind: 'stat_damage',
        hitFlash: 0,
        shake: 0,
      };
    }
    if (statKind === 'firerate') {
      return {
        slotIndex,
        x: RIGHT_CRATE_SLOT_X[slotIndex],
        dropY: animateDrop ? 7.5 : 0,
        hp,
        maxHp: hp,
        rewardKind: 'stat',
        targetTier: this.state.weaponTier,
        isOverdrive: false,
        overdriveLevel: 0,
        statKind: 'firerate',
        statAmount: 0.25,
        tag: '强化',
        title: '射速 +25%',
        subtitle: '全队永久射速 +25%',
        accentColor: 0x38bdf8,
        visualKind: 'stat_firerate',
        hitFlash: 0,
        shake: 0,
      };
    }
    if (statKind === 'pierce') {
      return {
        slotIndex,
        x: RIGHT_CRATE_SLOT_X[slotIndex],
        dropY: animateDrop ? 7.5 : 0,
        hp,
        maxHp: hp,
        rewardKind: 'stat',
        targetTier: this.state.weaponTier,
        isOverdrive: false,
        overdriveLevel: 0,
        statKind: 'pierce',
        statAmount: 1,
        tag: '强化',
        title: '穿透 +1',
        subtitle: '子弹穿透 +1 · 伤害 +15%',
        accentColor: 0x22d3ee,
        visualKind: 'stat_pierce',
        hitFlash: 0,
        shake: 0,
      };
    }
    // squad burst
    const reinforceAmt = Math.min(48, 12 + wave * 3);
    return {
      slotIndex,
      x: RIGHT_CRATE_SLOT_X[slotIndex],
      dropY: animateDrop ? 7.5 : 0,
      hp,
      maxHp: hp,
      rewardKind: 'stat',
      targetTier: this.state.weaponTier,
      isOverdrive: false,
      overdriveLevel: 0,
      statKind: 'squad',
      statAmount: reinforceAmt,
      tag: '援军',
      title: `空降 +${reinforceAmt}兵`,
      subtitle: `立即增援 +${reinforceAmt} 兵 · 伤害 +12%`,
      accentColor: 0x60a5fa,
      visualKind: 'stat_squad',
      hitFlash: 0,
      shake: 0,
    };
  }

  private makeHealCrate(
    slotIndex: 0 | 1,
    stageBaseHp: number,
    animateDrop: boolean,
  ): CrateOption {
    const hp = Math.max(30, Math.round(stageBaseHp * 0.52));
    const healAmount = 4;
    const isFull = this.state.defenseHp >= this.state.maxDefenseHp;
    return {
      slotIndex,
      x: RIGHT_CRATE_SLOT_X[slotIndex],
      dropY: animateDrop ? 7.5 : 0,
      hp,
      maxHp: hp,
      rewardKind: 'heal',
      targetTier: this.state.weaponTier,
      isOverdrive: false,
      overdriveLevel: 0,
      healAmount,
      tag: isFull ? '加固' : '维修',
      title: isFull ? '防线上限 +2' : `防线 +${healAmount}HP`,
      subtitle: isFull ? '防线上限 +2 并击退前排怪潮' : `回复防线 +${healAmount} HP 并击退怪潮`,
      accentColor: 0x22c55e,
      visualKind: 'heal_wall',
      hitFlash: 0,
      shake: 0,
    };
  }

  private pickDistinctStats(exclude?: StatBuffKind): StatBuffKind {
    const pool: StatBuffKind[] = ['damage', 'firerate', 'pierce', 'squad'].filter(
      (k) => k !== exclude && !(k === 'firerate' && this.state.fireRateMultiplier >= 2.8),
    ) as StatBuffKind[];
    const idx = Math.floor(this.rng.next() * pool.length);
    return pool[idx] ?? 'damage';
  }

  private createNextChoicePair(animateDrop: boolean): [CrateOption, CrateOption] {
    const s = this.state;
    const stageBaseHp = this.getStageBaseCrateHp(s.weaponRank, s.overdriveLevel);
    const lowHp = s.defenseHp <= Math.max(6, Math.floor(s.maxDefenseHp * 0.65));
    const injured = s.defenseHp < s.maxDefenseHp;

    // Roll a varied pair pattern while ensuring weapon upgrades stay reliably accessible
    const patterns: Array<{ kind: string; weight: number }> = [
      { kind: 'weapon_vs_weapon', weight: this.lastPairKind === 'weapon_vs_weapon' ? 18 : 38 },
      { kind: 'weapon_vs_stat', weight: this.lastPairKind === 'weapon_vs_stat' ? 18 : 36 },
      {
        kind: 'weapon_vs_heal',
        weight: lowHp ? 46 : injured ? 26 : 12,
      },
      {
        kind: 'stat_vs_stat',
        weight:
          s.weaponRank >= 1 && this.nonWeaponPicksAtRank < 2 && this.lastPairKind !== 'stat_vs_stat'
            ? 14
            : 0,
      },
      {
        kind: 'stat_vs_heal',
        weight:
          lowHp && s.weaponRank >= 1 && this.lastPairKind !== 'stat_vs_heal' ? 20 : 0,
      },
    ];

    const totalW = patterns.reduce((acc, p) => acc + p.weight, 0);
    let roll = this.rng.next() * totalW;
    let chosen = 'weapon_vs_weapon';
    for (const p of patterns) {
      roll -= p.weight;
      if (roll <= 0) {
        chosen = p.kind;
        break;
      }
    }
    this.lastPairKind = chosen;

    let left: CrateOption;
    let right: CrateOption;

    if (chosen === 'weapon_vs_weapon') {
      left = this.buildWeaponOption(0, 0, animateDrop);
      right = this.buildWeaponOption(1, 1, animateDrop);
    } else if (chosen === 'weapon_vs_stat') {
      const branchIdx = this.rng.next() < 0.5 ? 0 : 1;
      left = this.buildWeaponOption(0, branchIdx, animateDrop);
      right = this.makeStatCrate(1, this.pickDistinctStats(), stageBaseHp, s.wave, animateDrop);
    } else if (chosen === 'weapon_vs_heal') {
      const branchIdx = this.rng.next() < 0.5 ? 0 : 1;
      left = this.buildWeaponOption(0, branchIdx, animateDrop);
      right = this.makeHealCrate(1, stageBaseHp, animateDrop);
    } else if (chosen === 'stat_vs_stat') {
      const stA = this.pickDistinctStats();
      const stB = this.pickDistinctStats(stA);
      left = this.makeStatCrate(0, stA, stageBaseHp, s.wave, animateDrop);
      right = this.makeStatCrate(1, stB, stageBaseHp, s.wave, animateDrop);
    } else {
      left = this.makeStatCrate(0, this.pickDistinctStats(), stageBaseHp, s.wave, animateDrop);
      right = this.makeHealCrate(1, stageBaseHp, animateDrop);
    }

    // 50% chance to flip left/right placement so choices stay fresh and attentive
    if (this.rng.next() < 0.5) {
      const tmp = left;
      left = right;
      right = tmp;
      left.slotIndex = 0;
      left.x = RIGHT_CRATE_SLOT_X[0];
      right.slotIndex = 1;
      right.x = RIGHT_CRATE_SLOT_X[1];
    }

    return [left, right];
  }

  private buildWeaponOption(slot: 0 | 1, branchIdx: 0 | 1, animateDrop: boolean): CrateOption {
    const s = this.state;
    const nonWeaponScale = 1 + this.nonWeaponPicksAtRank * 0.18;
    if (s.weaponRank < MAX_WEAPON_RANK) {
      const band = WEAPON_RANK_BANDS[s.weaponRank];
      if (band.length >= 2) {
        return this.makeWeaponCrate(slot, band[branchIdx], nonWeaponScale, animateDrop);
      }
      // Rank 5: Star-Core Nova vs Overdrive Mk.1
      if (branchIdx === 0) {
        return this.makeWeaponCrate(slot, band[0], nonWeaponScale, animateDrop);
      }
      return this.makeOverdriveCrate(
        slot,
        s.overdriveLevel + 1,
        'pierce',
        nonWeaponScale * 0.6,
        animateDrop,
      );
    }
    return this.makeOverdriveCrate(
      slot,
      s.overdriveLevel + 1,
      branchIdx === 0 ? 'blast' : 'pierce',
      nonWeaponScale,
      animateDrop,
    );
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

    // Determine which of the two right-lane choice crates the squad is focused on
    // Require crossing into the right lane (> RIGHT_LANE_MIN_X + 0.15) so center-lane play never locks crates
    if (s.playerX >= RIGHT_LANE_MIN_X + 0.15) {
      s.activeCrateSlot = s.playerX < RIGHT_LANE_CENTER_X ? 0 : 1;
    } else {
      s.activeCrateSlot = -1;
    }

    this.lockFrontCrate();

    // Sync slot world X smoothly without reallocating
    for (let i = 0; i < s.squadSlots.length; i++) {
      const off = FORMATION_OFFSETS[i];
      const slot = s.squadSlots[i];
      slot.x = Math.max(PLAYER_MIN_X - 0.55, Math.min(PLAYER_MAX_X + 0.55, s.playerX + off.dx));
      slot.z = PLAYER_Z + off.dz;
      slot.recoil = Math.max(0, slot.recoil - dt * 7.5);
    }
  }

  private lockFrontCrate(): void {
    const s = this.state;
    s.activeCrateId = null;
    if (s.activeCrateSlot === -1) return;
    let frontZ = -Infinity;
    for (const c of s.crates) {
      if (c.slotIndex === s.activeCrateSlot && c.hp > 0 && c.z >= RIGHT_CRATE_SHOOTABLE_MIN_Z &&
          c.z < RIGHT_CRATE_EXPIRE_Z && c.z > frontZ) {
        frontZ = c.z;
        s.activeCrateId = c.id;
      }
    }
  }

  private updateRightConveyor(dt: number): void {
    const s = this.state;
    s.rightConveyorOffset = (s.rightConveyorOffset + dt * (RIGHT_CONVEYOR_SPEED / 1.125)) % 4;
    for (let i = s.crates.length - 1; i >= 0; i--) {
      const crate = s.crates[i];
      crate.z += RIGHT_CONVEYOR_SPEED * dt;
      if (crate.z >= RIGHT_CRATE_EXPIRE_Z) {
        s.events.push({ type: 'crate_dismiss', x: crate.x, z: crate.z, color: 0x94a3b8 });
        s.crates.splice(i, 1);
        continue;
      }
      if (crate.dropY > 0) {
        crate.dropY = Math.max(0, crate.dropY - dt * 28);
      }
      crate.hitFlash = Math.max(0, crate.hitFlash - dt);
      crate.shake = Math.max(0, crate.shake - dt * 6);
    }

    const tail = s.crates.at(-1);
    if (s.crates.length + 2 <= MAX_RIGHT_CRATES && (!tail || tail.z >= RIGHT_CRATE_SPAWN_Z + RIGHT_CRATE_PITCH)) {
      this.enqueuePair(tail ? tail.z - RIGHT_CRATE_PITCH : RIGHT_CRATE_SPAWN_Z, this.createNextChoicePair(true));
    }

    const b = this.state.leftBlocker;
    if (b.active) {
      b.hitFlash = Math.max(0, b.hitFlash - dt);
      b.shake = Math.max(0, b.shake - dt * 6);
    }
  }

  private updateMultiplierGates(dt: number): void {
    const s = this.state;
    if (s.mode !== 'gates') {
      if (s.multiplierGates.length > 0) s.multiplierGates.length = 0;
      return;
    }

    for (let i = s.multiplierGates.length - 1; i >= 0; i--) {
      const g = s.multiplierGates[i];
      g.pulseTimer = Math.max(0, g.pulseTimer - dt);
      g.remainingTime -= dt;
      if (g.remainingTime <= 0) {
        s.multiplierGates.splice(i, 1);
        continue;
      }

      g.x += g.vx * dt;
      if (g.x < g.minX) {
        g.x = g.minX;
        g.vx = Math.abs(g.vx);
      } else if (g.x > g.maxX) {
        g.x = g.maxX;
        g.vx = -Math.abs(g.vx);
      }
    }

    if (s.multiplierGates.length === 0) {
      this.gateRespawnCooldown -= dt;
      if (this.gateRespawnCooldown <= 0) {
        this.spawnGateLayout();
      }
    }
  }

  private spawnGateLayout(): void {
    const s = this.state;
    if (s.mode !== 'gates') return;
    s.multiplierGates.length = 0;
    this.gateCycleCount += 1;

    const wave = s.wave;
    const baseLife = 12.5;
    const speedScale = Math.min(1.65, 1 + (wave - 1) * 0.08);

    // Wave 1-2: crisp patrolling x2 gate (and x3 on alternating cycles from Wave 2+)
    // Wave 3+: unlock staggered dual gates (front x2 + rear x2/x3) so lining up yields x4 / x6!
    const dualLayout = wave >= 3 && (wave >= 5 || this.gateCycleCount % 2 === 0);

    if (!dualLayout) {
      const mult: 2 | 3 = wave >= 2 && this.gateCycleCount % 2 === 0 ? 3 : 2;
      const startLeft = this.gateCycleCount % 2 === 1;
      const gate: MultiplierGate = {
        id: this.nextId++,
        x: startLeft ? GATE_MIN_X + 0.35 : GATE_MAX_X - 0.35,
        z: -5.2,
        halfW: GATE_HALF_W,
        multiplier: mult,
        vx: (startLeft ? 1 : -1) * 1.45 * speedScale,
        minX: GATE_MIN_X,
        maxX: GATE_MAX_X,
        pulseTimer: 0.25,
        remainingTime: baseLife,
        maxTime: baseLife,
        triggersCount: 0,
      };
      s.multiplierGates.push(gate);
    } else {
      const frontMult: 2 | 3 = wave >= 7 && this.gateCycleCount % 3 === 0 ? 3 : 2;
      const rearMult: 2 | 3 = wave >= 4 ? 3 : 2;
      const frontGate: MultiplierGate = {
        id: this.nextId++,
        x: GATE_MIN_X + 0.2,
        z: -3.6,
        halfW: GATE_HALF_W * 0.92,
        multiplier: frontMult,
        vx: 1.55 * speedScale,
        minX: GATE_MIN_X,
        maxX: GATE_MAX_X,
        pulseTimer: 0.25,
        remainingTime: baseLife + 1.5,
        maxTime: baseLife + 1.5,
        triggersCount: 0,
      };
      const rearGate: MultiplierGate = {
        id: this.nextId++,
        x: GATE_MAX_X - 0.2,
        z: -11.4,
        halfW: GATE_HALF_W * 0.94,
        multiplier: rearMult,
        vx: -1.85 * speedScale,
        minX: GATE_MIN_X,
        maxX: GATE_MAX_X,
        pulseTimer: 0.25,
        remainingTime: baseLife + 1.5,
        maxTime: baseLife + 1.5,
        triggersCount: 0,
      };
      if (s.multiplierGates.length < MAX_MULTIPLIER_GATES) {
        s.multiplierGates.push(frontGate, rearGate);
      }
    }

    this.gateRespawnCooldown = 1.6;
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
      const surge = 0.88 + 0.24 * (0.5 + 0.5 * Math.sin(s.waveElapsed * 2.2));
      this.mobSpawnAcc += baseRate * surge * dt;

      // Spawn in compact multi-abreast ranks when accumulated >= 1
      let spawnedThisTick = 0;
      while (this.mobSpawnAcc >= 1 && s.waveMobsSpawned < def.mobCount && spawnedThisTick < 8) {
        this.mobSpawnAcc -= 1;
        // Spread rank evenly across full lane width with organic jitter
        const col = s.waveMobsSpawned % 7;
        const laneFrac = col / 6;
        const margin = 0.38;
        const laneSpan = CENTER_LANE_MAX_X - CENTER_LANE_MIN_X - margin * 2;
        const rankX =
          CENTER_LANE_MIN_X + margin + laneFrac * laneSpan + this.rng.range(-0.10, 0.10);
        const clampedX = Math.max(
          CENTER_LANE_MIN_X + margin,
          Math.min(CENTER_LANE_MAX_X - margin, rankX),
        );
        const isHeavy = def.heavyMobRatio > 0 && this.rng.next() < def.heavyMobRatio;
        const heavyHpMult = isHeavy ? 2.2 + def.mobTier * 0.1 : 1.0;
        const heavySpeedMult = isHeavy ? 0.91 : 1.0;
        this.spawnEnemy(
          'mob',
          def.mobHp * heavyHpMult,
          def.mobSpeed * heavySpeedMult,
          clampedX,
          def.mobTier,
          isHeavy,
        );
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
        this.spawnEnemy(kind, hp, def.eliteSpeed);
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

  private spawnEnemy(
    kind: EnemyKind,
    hp: number,
    speed: number,
    forcedX?: number,
    mobTier = 0,
    isHeavy = false,
  ): void {
    if (this.state.enemies.length >= MAX_ENEMIES) return;
    const radius =
      kind === 'boss'
        ? 1.48
        : kind === 'elite'
          ? 1.08
          : isHeavy
            ? 0.41
            : 0.32 + mobTier * 0.015;
    const margin = radius + 0.12;
    const x =
      forcedX !== undefined
        ? forcedX
        : kind === 'mob'
          ? this.rng.range(CENTER_LANE_MIN_X + margin, CENTER_LANE_MAX_X - margin)
          : this.rng.range(-0.85, 0.85);
    const z = SPAWN_Z - this.rng.range(0, 0.35);

    const hpScale = this.state.mode === 'gates' ? (kind === 'mob' ? 1.5 : 1.45) : 1.0;
    const scaledHp = Math.round(hp * hpScale * 10) / 10;

    this.state.enemies.push({
      id: this.nextId++,
      kind,
      x,
      z,
      radius,
      hp: scaledHp,
      maxHp: scaledHp,
      speed: kind === 'mob' ? speed * this.rng.range(0.93, 1.07) : speed,
      hitFlash: 0,
      wobblePhase: this.rng.range(0, Math.PI * 2),
      mobTier: kind === 'mob' ? mobTier : 3,
      isHeavy: kind === 'mob' ? isHeavy : false,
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

    // Fire-rate scaling from stat buffs + overdrive (capped gently so bullet count stays smooth)
    const overdriveRateScale = s.overdriveLevel > 0 ? Math.min(1.3, 1 + s.overdriveLevel * 0.04) : 1;
    const effectiveFireRate = weapon.fireRate * Math.min(2.8, s.fireRateMultiplier * overdriveRateScale);
    s.fireCooldown += 1 / effectiveFireRate;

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
    const extraPierce = s.bonusPierce + (s.overdriveLevel > 0 ? Math.min(4, Math.floor(s.overdriveLevel / 2)) : 0);
    const extraRadius = s.bonusSplashRadius + (s.overdriveLevel > 0 ? Math.min(0.6, s.overdriveLevel * 0.1) : 0);
    const sizeBoost = Math.min(1.45, 1 + Math.log10(Math.max(1, streamPower)) * 0.22);
    const focusedCrate = s.activeCrateId === null ? null : s.crates.find(c => c.id === s.activeCrateId);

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

        const startX = slot.x + offsetX;
        const startZ = slot.z - 0.55;
        // Gently focus fire streams onto the selected right-lane choice crate so all shots land cleanly
        if (focusedCrate) {
          const aimDx = focusedCrate.x - startX;
          const aimDz = Math.max(1.5, startZ - focusedCrate.z);
          const aimAngle = Math.atan2(aimDx, aimDz);
          angle = Math.max(-0.42, Math.min(0.42, aimAngle + angle * 0.35));
        }

        const speed = weapon.bulletSpeed;
        s.bullets.push({
          id: this.nextId++,
          x: startX,
          z: startZ,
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
          passedGateIds: [],
          amplifiedMult: 1,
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
    const blocker = s.leftBlocker;
    const targetCrate = s.activeCrateId === null ? null : s.crates.find(c => c.id === s.activeCrateId);

    for (let i = s.bullets.length - 1; i >= 0; i--) {
      const b = s.bullets[i];
      const prevZ = b.z;
      b.x += b.vx * dt;
      b.z += b.vz * dt;

      if (b.z < SPAWN_Z - 3 || b.x < LEFT_LANE_MIN_X - 1 || b.x > RIGHT_LANE_CENTER_X + 3.2) {
        this.removeBulletAt(i);
        continue;
      }

      // 0. Center-Lane Multiplier Gates (x2 / x3 bullet fan-out or lossless beam consolidation)
      if (s.mode === 'gates' && s.multiplierGates.length > 0 && b.vz < 0) {
        for (let gIdx = 0; gIdx < s.multiplierGates.length; gIdx++) {
          const gate = s.multiplierGates[gIdx];
          if (prevZ >= gate.z - 0.35 && b.z <= gate.z + 0.35) {
            if (
              Math.abs(b.x - gate.x) <= gate.halfW + b.radius * 0.5 &&
              !b.passedGateIds.includes(gate.id)
            ) {
              b.passedGateIds.push(gate.id);
              gate.pulseTimer = 0.22;
              gate.triggersCount += 1;
              s.stats.gatesTriggered += 1;

              const mult = gate.multiplier;
              const nextMult = Math.min(12, b.amplifiedMult * mult);
              const extraClones = mult - 1;
              const canVisuallySplit =
                b.amplifiedMult === 1 && s.bullets.length + extraClones <= MAX_BULLETS - 20;

              if (canVisuallySplit) {
                const ampColor = mult === 3 ? 0xfde047 : 0x38f9d7;
                b.amplifiedMult = nextMult;
                b.color = ampColor;
                b.radius = Math.min(0.42, b.radius * 1.12);
                b.length = Math.min(2.4, b.length * 1.08);
                const fanSpeed = mult === 3 ? 2.4 : 1.7;
                const baseVx = b.vx;
                b.vx = baseVx - (mult === 2 ? fanSpeed * 0.5 : 0);

                for (let c = 0; c < extraClones; c++) {
                  const dir = mult === 2 ? 1 : c === 0 ? -1 : 1;
                  const cloneX = Math.max(
                    CENTER_LANE_MIN_X + 0.2,
                    Math.min(CENTER_LANE_MAX_X - 0.2, b.x + dir * 0.22),
                  );
                  s.bullets.push({
                    id: this.nextId++,
                    x: cloneX,
                    z: b.z,
                    vx: baseVx + dir * fanSpeed,
                    vz: b.vz,
                    damage: b.damage,
                    pierceLeft: b.pierceLeft,
                    hitIds: [...b.hitIds],
                    explosionRadius: b.explosionRadius,
                    splashFactor: b.splashFactor,
                    knockback: b.knockback,
                    color: ampColor,
                    length: b.length,
                    radius: b.radius,
                    fromGold: b.fromGold,
                    passedGateIds: [...b.passedGateIds],
                    amplifiedMult: nextMult,
                  });
                }
              } else {
                // Lossless consolidation: preserve 100% of multiplier DPS without overflowing bullet pool
                b.damage *= mult;
                b.amplifiedMult = nextMult;
                b.radius = Math.min(0.46, b.radius * 1.2);
                b.length = Math.min(2.6, b.length * 1.16);
                b.color = nextMult >= 4 ? 0xfef08a : mult === 3 ? 0xfde047 : 0x38f9d7;
              }

              if (this.tickGateEvents < 2) {
                this.tickGateEvents += 1;
                s.events.push({
                  type: 'gate_multiply',
                  x: b.x,
                  z: gate.z,
                  value: nextMult,
                  color: nextMult >= 4 ? 0xfef08a : mult === 3 ? 0xfacc15 : 0x38bdf8,
                  label: nextMult >= 4 ? `⚡ x${nextMult} 串联倍增！` : undefined,
                });
              }
            }
          }
        }
      }

      // 1. Check Right-Lane Focused Choice Crate hit (only hits the chosen crate, zero accidental sibling damage)
      if (
        targetCrate && targetCrate.id === s.activeCrateId &&
        targetCrate.dropY <= 0.6 &&
        b.x >= RIGHT_LANE_MIN_X - 0.2 &&
        Math.abs(b.x - targetCrate.x) <= CRATE_HALF_W + b.radius + 0.15 &&
        prevZ >= targetCrate.z - CRATE_HALF_D - b.radius &&
        b.z <= targetCrate.z + CRATE_HALF_D + b.radius
      ) {
        this.damageCrate(targetCrate.id, b.damage, b.x, b.z);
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

  private damageCrate(crateId: number, damage: number, hitX: number, hitZ: number): void {
    const s = this.state;
    const crate = s.crates.find(c => c.id === crateId)!;
    if (crate.hp <= 0) return;

    crate.hp = Math.max(0, crate.hp - damage);
    crate.hitFlash = 0.06;
    crate.shake = Math.min(1, crate.shake + 0.45);

    if (this.tickHitEvents < 4) {
      this.tickHitEvents++;
      s.events.push({
        type: 'crate_hit',
        x: hitX,
        z: hitZ,
        color: crate.accentColor,
      });
    }

    if (crate.hp <= 0) {
      const sibling = s.crates.find(c => c.pairId === crate.pairId && c.id !== crateId)!;
      s.stats.cratesBroken += 1;
      s.hitStopTimer = 0.042;
      s.upgradeGlowTimer = 1.1;

      if (crate.rewardKind === 'weapon') {
        this.nonWeaponPicksAtRank = 0;
        if (crate.isOverdrive) {
          s.weaponTier = MAX_WEAPON_TIER;
          s.weaponRank = MAX_WEAPON_RANK;
          s.overdriveLevel += 1;
          const bonusDmg =
            crate.overdriveVariant === 'blast' ? OVERDRIVE_DAMAGE_BONUS + 0.02 : OVERDRIVE_DAMAGE_BONUS - 0.04;
          s.damageMultiplier = Number((s.damageMultiplier + bonusDmg).toFixed(3));
          if (crate.overdriveVariant === 'pierce') {
            s.bonusPierce += 1;
          } else {
            s.bonusSplashRadius = Math.min(1.4, s.bonusSplashRadius + 0.25);
          }
          s.events.push({
            type: 'crate_break',
            x: crate.x,
            z: crate.z,
            label: `进化：${crate.title}（${crate.subtitle}）！`,
            color: crate.accentColor,
          });
        } else {
          s.weaponTier = crate.targetTier;
          s.weaponRank = Math.max(s.weaponRank + 1, WEAPONS[crate.targetTier].rank);
          const newWeapon = this.getCurrentWeapon();
          s.events.push({
            type: 'crate_break',
            x: crate.x,
            z: crate.z,
            label: `装备新武器：${newWeapon.name}（${newWeapon.shortDesc}）！`,
            color: newWeapon.bulletColor,
          });
        }
      } else if (crate.rewardKind === 'stat') {
        this.nonWeaponPicksAtRank += 1;
        if (crate.statKind === 'damage') {
          s.damageMultiplier = Number((s.damageMultiplier + (crate.statAmount ?? 0.35)).toFixed(3));
        } else if (crate.statKind === 'firerate') {
          s.fireRateMultiplier = Number(
            Math.min(2.8, s.fireRateMultiplier + (crate.statAmount ?? 0.25)).toFixed(3),
          );
        } else if (crate.statKind === 'pierce') {
          s.bonusPierce += crate.statAmount ?? 1;
          s.damageMultiplier = Number((s.damageMultiplier + 0.15).toFixed(3));
        } else if (crate.statKind === 'squad') {
          this.addSquad(crate.statAmount ?? 12);
          s.damageMultiplier = Number((s.damageMultiplier + 0.12).toFixed(3));
        }
        s.events.push({
          type: 'crate_break',
          x: crate.x,
          z: crate.z,
          label: `强化生效：${crate.subtitle}！`,
          color: crate.accentColor,
        });
      } else if (crate.rewardKind === 'heal') {
        this.nonWeaponPicksAtRank += 1;
        const healAmt = crate.healAmount ?? 4;
        if (s.defenseHp >= s.maxDefenseHp) {
          s.maxDefenseHp += 2;
          s.defenseHp = s.maxDefenseHp;
        } else {
          const overflow = s.defenseHp + healAmt - s.maxDefenseHp;
          if (overflow > 0) {
            s.maxDefenseHp += Math.min(2, overflow);
          }
          s.defenseHp = Math.min(s.maxDefenseHp, s.defenseHp + healAmt);
        }
        // Repair shockwave knocks back nearby normal mobs for immediate breathing room
        for (let i = 0; i < s.enemies.length; i++) {
          const e = s.enemies[i];
          if (e.kind === 'mob' && e.z > -12) {
            e.z = Math.max(SPAWN_Z, e.z - 4.2);
          }
        }
        s.events.push({
          type: 'heal',
          x: crate.x,
          z: crate.z,
          value: healAmt,
          label: `防线修复：${s.defenseHp}/${s.maxDefenseHp} HP（冲击波击退怪潮）！`,
          color: 0x22c55e,
        });
      }

      // Dismiss the unchosen sibling crate visually
      s.events.push({
        type: 'crate_dismiss',
        x: sibling.x,
        z: sibling.z,
        color: 0x94a3b8,
      });

      s.crates = s.crates.filter(c => c.pairId !== crate.pairId);
      if (crate.rewardKind === 'weapon') {
        for (const c of s.crates) {
          if (c.rewardKind !== 'weapon' || c.hp !== c.maxHp) continue;
          const stale = c.isOverdrive ? c.overdriveLevel <= s.overdriveLevel
            : WEAPONS[c.targetTier].rank <= s.weaponRank;
          if (stale) Object.assign(c, this.buildWeaponOption(c.slotIndex, c.slotIndex, false));
        }
      }
      this.lockFrontCrate();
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

    if (e.hp > 0 && this.tickHitEvents < 2) {
      this.tickHitEvents++;
      s.events.push({
        type: 'enemy_hit',
        x: e.x,
        z: e.z,
        isElite: e.kind !== 'mob',
      });
    }

    if (e.hp <= 0) {
      const isElite = e.kind !== 'mob';
      s.stats.kills += 1;
      s.killStreak += 1;
      s.killStreakTimer = 2.4;
      if (s.killStreak > s.stats.bestStreak) {
        s.stats.bestStreak = s.killStreak;
      }
      if (s.killStreak >= this.nextStreakMilestone) {
        const achieved = this.nextStreakMilestone;
        this.nextStreakMilestone =
          achieved < 80 ? 80 : achieved < 150 ? 150 : achieved < 250 ? 250 : achieved + 150;
        s.events.push({
          type: 'kill_streak',
          x: e.x,
          z: e.z,
          value: achieved,
          color: 0xf97316,
          label: `🔥 ${achieved} 连杀！`,
        });
      }
      if (isElite) s.stats.eliteKills += 1;
      if (isElite || this.tickKillBurstEvents < 8) {
        if (!isElite) this.tickKillBurstEvents++;
        s.events.push({
          type: 'enemy_kill',
          x: e.x,
          z: e.z,
          isElite,
          value: e.isHeavy ? 2 : 1,
          color: isElite ? 0xfacc15 : e.isHeavy ? 0xf97316 : (e.mobTier ?? 0) >= 3 ? 0xc084fc : 0xef4444,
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
