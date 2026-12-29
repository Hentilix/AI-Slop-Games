import {
  ALL_ITEM_IDS,
  ITEM_DEFS,
  MAX_TIER,
  getItemCooldown,
  getItemFootprint,
  getItemPower,
  getItemSellValue,
} from './items';
import type {
  EnemyEntity,
  EnemyKind,
  GameState,
  GridItem,
  ItemDefId,
  ItemSynergyBonus,
  Rotation,
  ShopSlot,
  SimEvent,
  SynergyLink,
  SynergyResult,
} from './types';
import { ENEMY_TEMPLATES, MAX_WAVES, WAVE_CONFIGS, buildWaveSpawnQueue } from './waves';

export const GRID_COLS = 6;
export const GRID_ROWS = 5;
export const ARENA_WIDTH = 420;
export const HERO_X = 62;
export const HERO_Y = 156;
export const MELEE_STOP_X = 96;
export const LANE_Y = [138, 156, 174] as const;
export const REFRESH_COST = 2;
export const HERO_BASE_HP = 120;

export function nextRand(state: GameState): number {
  state.seed = (state.seed + 0x6d2b79f5) | 0;
  let t = Math.imul(state.seed ^ (state.seed >>> 15), 1 | state.seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function allocId(state: GameState, prefix: string): string {
  state.nextId += 1;
  return `${prefix}_${state.nextId}`;
}

export function createInitialUnlocked(): boolean[][] {
  const grid: boolean[][] = [];
  for (let r = 0; r < GRID_ROWS; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < GRID_COLS; c++) {
      // Center 4x3 unlocked: cols 1..4, rows 1..3
      row.push(c >= 1 && c <= 4 && r >= 1 && r <= 3);
    }
    grid.push(row);
  }
  return grid;
}

export function createInitialState(seed = 20260404): GameState {
  const state: GameState = {
    phase: 'prep',
    wave: 1,
    maxWaves: MAX_WAVES,
    gold: 11,
    refreshCost: REFRESH_COST,
    expandTokens: 1,
    score: 0,
    totalKills: 0,
    totalMerges: 0,
    unlocked: createInitialUnlocked(),
    items: [],
    shop: [],
    hero: {
      x: HERO_X,
      y: HERO_Y,
      hp: HERO_BASE_HP,
      maxHp: HERO_BASE_HP,
      shield: 0,
      maxShield: 120,
      hitFlash: 0,
      attackAnim: 0,
    },
    enemies: [],
    projectiles: [],
    floatingTexts: [],
    particles: [],
    slashes: [],
    spawnQueue: [],
    battleTime: 0,
    waveTotalEnemies: 0,
    waveKilledEnemies: 0,
    seed,
    nextId: 1,
    events: [],
  };

  // Starter loadout inside 4x3 center (cols 1..4, rows 1..3)
  state.items.push(
    {
      id: allocId(state, 'item'),
      defId: 'sword',
      tier: 1,
      col: 1,
      row: 1,
      rotation: 0,
      cooldownTimer: 0,
      pulseTimer: 0,
      battleStat: 0,
    },
    {
      id: allocId(state, 'item'),
      defId: 'dagger',
      tier: 1,
      col: 2,
      row: 1,
      rotation: 0,
      cooldownTimer: 0,
      pulseTimer: 0,
      battleStat: 0,
    },
  );

  rollShop(state, false);
  return state;
}

export function drainEvents(state: GameState): SimEvent[] {
  if (state.events.length === 0) return [];
  const out = state.events.slice();
  state.events.length = 0;
  return out;
}

export function getOccupiedCells(
  defId: ItemDefId,
  col: number,
  row: number,
  rotation: Rotation,
): Array<{ col: number; row: number }> {
  const { w, h } = getItemFootprint(defId, rotation);
  const cells: Array<{ col: number; row: number }> = [];
  for (let dr = 0; dr < h; dr++) {
    for (let dc = 0; dc < w; dc++) {
      cells.push({ col: col + dc, row: row + dr });
    }
  }
  return cells;
}

export function getItemAtCell(
  state: GameState,
  col: number,
  row: number,
  ignoreItemId?: string,
): GridItem | null {
  for (const item of state.items) {
    if (ignoreItemId && item.id === ignoreItemId) continue;
    const { w, h } = getItemFootprint(item.defId, item.rotation);
    if (col >= item.col && col < item.col + w && row >= item.row && row < item.row + h) {
      return item;
    }
  }
  return null;
}

export function canPlaceAt(
  state: GameState,
  defId: ItemDefId,
  col: number,
  row: number,
  rotation: Rotation,
  ignoreItemId?: string,
): boolean {
  const cells = getOccupiedCells(defId, col, row, rotation);
  for (const cell of cells) {
    if (cell.col < 0 || cell.col >= GRID_COLS || cell.row < 0 || cell.row >= GRID_ROWS) {
      return false;
    }
    if (!state.unlocked[cell.row][cell.col]) {
      return false;
    }
    if (getItemAtCell(state, cell.col, cell.row, ignoreItemId)) {
      return false;
    }
  }
  return true;
}

export function findMergeTarget(
  state: GameState,
  defId: ItemDefId,
  tier: number,
  col: number,
  row: number,
  rotation: Rotation,
  ignoreItemId?: string,
): GridItem | null {
  if (tier >= MAX_TIER) return null;
  const cells = getOccupiedCells(defId, col, row, rotation);
  for (const cell of cells) {
    if (cell.col < 0 || cell.col >= GRID_COLS || cell.row < 0 || cell.row >= GRID_ROWS) {
      continue;
    }
    const existing = getItemAtCell(state, cell.col, cell.row, ignoreItemId);
    if (existing && existing.defId === defId && existing.tier === tier) {
      return existing;
    }
  }
  return null;
}

export function getExpandableCells(state: GameState): Array<{ col: number; row: number }> {
  const out: Array<{ col: number; row: number }> = [];
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLS; c++) {
      if (state.unlocked[r][c]) continue;
      const adjacentUnlocked = dirs.some(([dc, dr]) => {
        const nc = c + dc;
        const nr = r + dr;
        return nc >= 0 && nc < GRID_COLS && nr >= 0 && nr < GRID_ROWS && state.unlocked[nr][nc];
      });
      if (adjacentUnlocked) {
        out.push({ col: c, row: r });
      }
    }
  }
  return out;
}

export function expandCell(state: GameState, col: number, row: number): boolean {
  if (state.phase !== 'prep') return false;
  if (state.expandTokens <= 0) return false;
  if (col < 0 || col >= GRID_COLS || row < 0 || row >= GRID_ROWS) return false;
  if (state.unlocked[row][col]) return false;

  const expandable = getExpandableCells(state);
  if (!expandable.some((cell) => cell.col === col && cell.row === row)) {
    return false;
  }

  state.unlocked[row][col] = true;
  state.expandTokens -= 1;
  state.events.push({ type: 'expand', col, row });
  return true;
}

export function moveOrMergeGridItem(
  state: GameState,
  itemId: string,
  col: number,
  row: number,
  rotation: Rotation,
): 'moved' | 'merged' | 'invalid' {
  if (state.phase !== 'prep') return 'invalid';
  const item = state.items.find((it) => it.id === itemId);
  if (!item) return 'invalid';

  const mergeTarget = findMergeTarget(state, item.defId, item.tier, col, row, rotation, item.id);
  if (mergeTarget) {
    mergeTarget.tier += 1;
    mergeTarget.pulseTimer = 0.55;
    state.items = state.items.filter((it) => it.id !== item.id);
    state.totalMerges += 1;
    state.score += 50 * mergeTarget.tier;
    state.events.push({
      type: 'merge',
      defId: mergeTarget.defId,
      newTier: mergeTarget.tier,
      col: mergeTarget.col,
      row: mergeTarget.row,
    });
    return 'merged';
  }

  if (canPlaceAt(state, item.defId, col, row, rotation, item.id)) {
    item.col = col;
    item.row = row;
    item.rotation = rotation;
    return 'moved';
  }

  return 'invalid';
}

export function rotateGridItem(state: GameState, itemId: string): boolean {
  if (state.phase !== 'prep') return false;
  const item = state.items.find((it) => it.id === itemId);
  if (!item) return false;

  const def = ITEM_DEFS[item.defId];
  if (def.baseW === def.baseH) return false;

  const nextRot: Rotation = item.rotation === 0 ? 1 : 0;
  // Try exact anchor first, then minor 1-cell nudges so edge rotation feels smooth
  const offsets = [
    [0, 0],
    [-1, 0],
    [0, -1],
    [1, 0],
    [0, 1],
  ];
  for (const [dc, dr] of offsets) {
    if (canPlaceAt(state, item.defId, item.col + dc, item.row + dr, nextRot, item.id)) {
      item.col += dc;
      item.row += dr;
      item.rotation = nextRot;
      return true;
    }
  }
  return false;
}

export function sellGridItem(state: GameState, itemId: string): number {
  if (state.phase !== 'prep') return 0;
  const idx = state.items.findIndex((it) => it.id === itemId);
  if (idx === -1) return 0;

  const item = state.items[idx];
  const refund = getItemSellValue(item.defId, item.tier);
  state.items.splice(idx, 1);
  state.gold += refund;
  state.events.push({ type: 'sell', defId: item.defId, refund });
  return refund;
}

function rollSingleShopSlot(state: GameState): ShopSlot {
  // Bias slightly toward weapons early, balanced with relics
  const defId = ALL_ITEM_IDS[Math.floor(nextRand(state) * ALL_ITEM_IDS.length)];
  const def = ITEM_DEFS[defId];

  // Wave 4+ can roll Lv.2 items directly in shop
  let tier = 1;
  if (state.wave >= 4) {
    const lv2Chance = Math.min(0.42, (state.wave - 3) * 0.08);
    if (nextRand(state) < lv2Chance) {
      tier = 2;
    }
  }

  const cost = tier === 1 ? def.baseCost : Math.round(def.baseCost * 1.8);
  return {
    defId,
    tier,
    cost,
    locked: false,
    sold: false,
  };
}

export function rollShop(state: GameState, respectLocks: boolean): void {
  const nextShop: ShopSlot[] = [];
  for (let i = 0; i < 3; i++) {
    const prev = state.shop[i];
    if (respectLocks && prev && prev.locked && !prev.sold) {
      nextShop.push({ ...prev });
    } else {
      nextShop.push(rollSingleShopSlot(state));
    }
  }
  state.shop = nextShop;
}

export function refreshShop(state: GameState): boolean {
  if (state.phase !== 'prep') return false;
  if (state.gold < state.refreshCost) return false;
  state.gold -= state.refreshCost;
  rollShop(state, true);
  state.events.push({ type: 'refresh', cost: state.refreshCost });
  return true;
}

export function toggleShopLock(state: GameState, slotIndex: number): boolean {
  if (state.phase !== 'prep') return false;
  const slot = state.shop[slotIndex];
  if (!slot || slot.sold) return false;
  slot.locked = !slot.locked;
  return true;
}

export function buyShopItemAt(
  state: GameState,
  slotIndex: number,
  col: number,
  row: number,
  rotation: Rotation,
): 'bought' | 'merged' | 'invalid' {
  if (state.phase !== 'prep') return 'invalid';
  const slot = state.shop[slotIndex];
  if (!slot || slot.sold || state.gold < slot.cost) return 'invalid';

  const mergeTarget = findMergeTarget(state, slot.defId, slot.tier, col, row, rotation);
  if (mergeTarget) {
    state.gold -= slot.cost;
    slot.sold = true;
    slot.locked = false;
    mergeTarget.tier += 1;
    mergeTarget.pulseTimer = 0.55;
    state.totalMerges += 1;
    state.score += 50 * mergeTarget.tier;
    state.events.push({ type: 'buy', defId: slot.defId, cost: slot.cost });
    state.events.push({
      type: 'merge',
      defId: mergeTarget.defId,
      newTier: mergeTarget.tier,
      col: mergeTarget.col,
      row: mergeTarget.row,
    });
    return 'merged';
  }

  if (canPlaceAt(state, slot.defId, col, row, rotation)) {
    state.gold -= slot.cost;
    slot.sold = true;
    slot.locked = false;
    state.items.push({
      id: allocId(state, 'item'),
      defId: slot.defId,
      tier: slot.tier,
      col,
      row,
      rotation,
      cooldownTimer: 0,
      pulseTimer: 0.3,
      battleStat: 0,
    });
    state.events.push({ type: 'buy', defId: slot.defId, cost: slot.cost });
    return 'bought';
  }

  return 'invalid';
}

export function quickBuyShopItem(state: GameState, slotIndex: number): 'bought' | 'merged' | 'invalid' {
  if (state.phase !== 'prep') return 'invalid';
  const slot = state.shop[slotIndex];
  if (!slot || slot.sold || state.gold < slot.cost) return 'invalid';

  // Priority 1: auto-merge into existing identical same-tier item
  if (slot.tier < MAX_TIER) {
    const match = state.items.find((it) => it.defId === slot.defId && it.tier === slot.tier);
    if (match) {
      return buyShopItemAt(state, slotIndex, match.col, match.row, match.rotation);
    }
  }

  // Priority 2: find first open spot with either rotation
  const rotations: Rotation[] = [0, 1];
  for (const rot of rotations) {
    for (let r = 0; r < GRID_ROWS; r++) {
      for (let c = 0; c < GRID_COLS; c++) {
        if (canPlaceAt(state, slot.defId, c, r, rot)) {
          return buyShopItemAt(state, slotIndex, c, r, rot);
        }
      }
    }
  }

  return 'invalid';
}

export function computeSynergies(state: GameState): SynergyResult {
  const bonuses: Record<string, ItemSynergyBonus> = {};
  const links: SynergyLink[] = [];
  let heroStartShield = 0;

  for (const item of state.items) {
    bonuses[item.id] = { speedMult: 1, powerMult: 1, starCount: 0 };
  }

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  for (const source of state.items) {
    const srcDef = ITEM_DEFS[source.defId];
    if (!srcDef.starKind) continue;

    if (srcDef.starKind === 'armor') {
      heroStartShield += Math.round(srcDef.basePower * source.tier);
    }

    const srcCells = getOccupiedCells(source.defId, source.col, source.row, source.rotation);
    const seenTargets = new Set<string>();

    for (const sc of srcCells) {
      for (const [dc, dr] of dirs) {
        const nc = sc.col + dc;
        const nr = sc.row + dr;
        if (nc < 0 || nc >= GRID_COLS || nr < 0 || nr >= GRID_ROWS) continue;
        const neighbor = getItemAtCell(state, nc, nr, source.id);
        if (!neighbor || seenTargets.has(neighbor.id)) continue;

        const targetDef = ITEM_DEFS[neighbor.defId];
        if (targetDef.category === 'relic') continue;

        if (srcDef.starKind === 'haste') {
          const val = srcDef.basePower * source.tier;
          bonuses[neighbor.id].speedMult += val;
          bonuses[neighbor.id].starCount += 1;
          links.push({ sourceId: source.id, targetId: neighbor.id, kind: 'haste', value: val });
          seenTargets.add(neighbor.id);
        } else if (srcDef.starKind === 'forge') {
          const val = srcDef.basePower * source.tier;
          bonuses[neighbor.id].powerMult += val;
          bonuses[neighbor.id].starCount += 1;
          links.push({ sourceId: source.id, targetId: neighbor.id, kind: 'forge', value: val });
          seenTargets.add(neighbor.id);
        } else if (srcDef.starKind === 'armor' && targetDef.category === 'shield') {
          const val = 0.35 * source.tier;
          bonuses[neighbor.id].powerMult += val;
          bonuses[neighbor.id].starCount += 1;
          links.push({ sourceId: source.id, targetId: neighbor.id, kind: 'armor', value: val });
          seenTargets.add(neighbor.id);
        }
      }
    }
  }

  return { links, bonuses, heroStartShield };
}

export function startBattle(state: GameState): boolean {
  if (state.phase !== 'prep') return false;

  const syn = computeSynergies(state);
  state.phase = 'battle';
  state.battleTime = 0;
  state.enemies = [];
  state.projectiles = [];
  state.slashes = [];
  state.spawnQueue = buildWaveSpawnQueue(state.wave);
  state.waveTotalEnemies = state.spawnQueue.length;
  state.waveKilledEnemies = 0;

  state.hero.shield = Math.min(state.hero.maxShield, syn.heroStartShield);
  state.hero.hitFlash = 0;
  state.hero.attackAnim = 0;

  for (const item of state.items) {
    // Stagger initial cooldowns slightly so wave opening feels snappy
    const cd = getItemCooldown(item.defId, item.tier);
    item.cooldownTimer = cd > 0 ? cd * 0.45 : 0;
    item.pulseTimer = 0;
    item.battleStat = 0;
  }

  state.events.push({ type: 'wave_start', wave: state.wave });
  return true;
}

function spawnEnemy(state: GameState, kind: EnemyKind, lane: number, xOverride?: number): EnemyEntity {
  const cfg = WAVE_CONFIGS[Math.max(0, Math.min(WAVE_CONFIGS.length - 1, state.wave - 1))];
  const tpl = ENEMY_TEMPLATES[kind];
  const maxHp = Math.round(tpl.hp * cfg.hpScale);
  const damage = Math.round(tpl.damage * cfg.dmgScale);

  const enemy: EnemyEntity = {
    id: allocId(state, 'enemy'),
    kind,
    name: tpl.name,
    x: xOverride ?? ARENA_WIDTH + 18,
    y: LANE_Y[Math.max(0, Math.min(2, lane))],
    radius: tpl.radius,
    hp: maxHp,
    maxHp,
    speed: tpl.speed,
    damage,
    attackCooldown: tpl.attackCooldown,
    attackTimer: tpl.attackCooldown * 0.5,
    chillTimer: 0,
    hitFlash: 0,
    knockbackResist: tpl.knockbackResist,
    isBoss: tpl.isBoss,
    summonTimer: kind === 'boss' ? 7.5 : 0,
    walkPhase: nextRand(state) * Math.PI * 2,
  };
  state.enemies.push(enemy);
  return enemy;
}

function addFloatingText(
  state: GameState,
  x: number,
  y: number,
  text: string,
  color: string,
  scale = 1,
): void {
  state.floatingTexts.push({
    id: allocId(state, 'ft'),
    x,
    y,
    vy: -36,
    text,
    color,
    life: 0.72,
    maxLife: 0.72,
    scale,
  });
}

function addBurstParticles(
  state: GameState,
  x: number,
  y: number,
  color: string,
  count: number,
  speed = 70,
): void {
  for (let i = 0; i < count; i++) {
    const angle = nextRand(state) * Math.PI * 2;
    const mag = speed * (0.35 + nextRand(state) * 0.85);
    state.particles.push({
      x,
      y,
      vx: Math.cos(angle) * mag,
      vy: Math.sin(angle) * mag - 18,
      size: 2 + nextRand(state) * 2.5,
      color,
      life: 0.32 + nextRand(state) * 0.24,
      maxLife: 0.56,
    });
  }
}

function damageEnemy(
  state: GameState,
  enemy: EnemyEntity,
  amount: number,
  sourceItemId: string,
  knockback = 0,
  chillDuration = 0,
  crit = false,
): void {
  if (enemy.hp <= 0) return;
  const dmg = Math.max(1, Math.round(amount));
  enemy.hp -= dmg;
  enemy.hitFlash = 0.14;

  const srcItem = state.items.find((it) => it.id === sourceItemId);
  if (srcItem) srcItem.battleStat += dmg;

  if (knockback > 0) {
    const push = knockback * (1 - enemy.knockbackResist);
    enemy.x = Math.min(ARENA_WIDTH + 10, enemy.x + push);
  }

  if (chillDuration > 0) {
    enemy.chillTimer = Math.max(enemy.chillTimer, chillDuration);
    state.events.push({ type: 'chill', enemyId: enemy.id });
  }

  addFloatingText(
    state,
    enemy.x + (nextRand(state) - 0.5) * 14,
    enemy.y - enemy.radius - 4,
    crit ? `${dmg}!` : `${dmg}`,
    crit ? '#ffe169' : chillDuration > 0 ? '#8be8ff' : '#ffffff',
    crit ? 1.25 : 1.0,
  );
  addBurstParticles(
    state,
    enemy.x,
    enemy.y,
    chillDuration > 0 ? '#7de3ff' : crit ? '#ffd452' : '#ff9966',
    crit ? 7 : 4,
    crit ? 90 : 62,
  );
  state.events.push({ type: 'hit', kind: enemy.kind, amount: dmg, crit });

  if (enemy.hp <= 0) {
    state.totalKills += 1;
    state.waveKilledEnemies += 1;
    state.score += enemy.isBoss ? 300 : 25;
    addBurstParticles(state, enemy.x, enemy.y, enemy.isBoss ? '#ffd152' : '#f26a4b', enemy.isBoss ? 18 : 9, 110);
    state.events.push({ type: 'enemy_die', kind: enemy.kind, isBoss: enemy.isBoss });
  }
}

function getFrontmostEnemy(state: GameState): EnemyEntity | null {
  let best: EnemyEntity | null = null;
  for (const e of state.enemies) {
    if (e.hp <= 0) continue;
    if (!best || e.x < best.x) {
      best = e;
    }
  }
  return best;
}

function triggerBackpackItem(state: GameState, item: GridItem, powerMult: number): boolean {
  const def = ITEM_DEFS[item.defId];
  const power = getItemPower(item.defId, item.tier) * powerMult;

  if (def.category === 'shield') {
    const shieldGain = Math.round(power);
    state.hero.shield = Math.min(state.hero.maxShield, state.hero.shield + shieldGain);
    item.battleStat += shieldGain;
    item.pulseTimer = 0.28;
    addFloatingText(state, state.hero.x, state.hero.y - 34, `+${shieldGain}🛡`, '#6ec1ff', 1.05);
    addBurstParticles(state, state.hero.x + 12, state.hero.y, '#6ec1ff', 6, 55);

    // Bash any close enemies back slightly
    for (const e of state.enemies) {
      if (e.hp > 0 && e.x <= MELEE_STOP_X + 55) {
        damageEnemy(state, e, Math.max(3, Math.round(power * 0.3)), item.id, 22, 0, false);
      }
    }
    state.events.push({ type: 'shield', amount: shieldGain, itemId: item.id });
    return true;
  }

  const target = getFrontmostEnemy(state);
  if (!target) return false;

  item.pulseTimer = 0.28;
  state.hero.attackAnim = 0.22;
  state.events.push({ type: 'attack', defId: item.defId, itemId: item.id });

  const originX = state.hero.x + 18;
  const originY = state.hero.y - 6;

  if (item.defId === 'sword') {
    // Sweeping sword arc hitting frontmost enemy + splash nearby
    const hitX = Math.min(target.x, state.hero.x + 145);
    state.slashes.push({
      x: hitX,
      y: target.y,
      radius: 34 + item.tier * 4,
      color: '#ffd56b',
      life: 0.22,
      maxLife: 0.22,
    });
    damageEnemy(state, target, power, item.id, 14, 0, false);
    for (const other of state.enemies) {
      if (other.id !== target.id && other.hp > 0 && Math.abs(other.x - target.x) <= 52) {
        damageEnemy(state, other, power * 0.6, item.id, 8, 0, false);
      }
    }
    return true;
  }

  const dx = target.x - originX;
  const dy = target.y - originY;
  const dist = Math.max(1, Math.hypot(dx, dy));
  const nx = dx / dist;
  const ny = dy / dist;

  if (item.defId === 'dagger') {
    const speed = 370;
    state.projectiles.push({
      id: allocId(state, 'proj'),
      kind: 'dagger',
      x: originX,
      y: originY,
      vx: nx * speed,
      vy: ny * speed,
      damage: power,
      pierceLeft: 1,
      hitIds: [],
      chillDuration: 0,
      splashRadius: 0,
      knockback: 6,
      color: '#e6eff7',
      sourceItemId: item.id,
    });
    return true;
  }

  if (item.defId === 'bow') {
    const speed = 410;
    const isCrit = nextRand(state) < 0.25 + item.tier * 0.05;
    state.projectiles.push({
      id: allocId(state, 'proj'),
      kind: 'arrow',
      x: originX,
      y: originY,
      vx: nx * speed,
      vy: ny * speed,
      damage: isCrit ? power * 1.55 : power,
      pierceLeft: 2,
      hitIds: [],
      chillDuration: 0,
      splashRadius: 0,
      knockback: 10,
      color: isCrit ? '#ffe169' : '#9be87c',
      sourceItemId: item.id,
    });
    return true;
  }

  if (item.defId === 'frost') {
    const speed = 265;
    state.projectiles.push({
      id: allocId(state, 'proj'),
      kind: 'frost',
      x: originX,
      y: originY,
      vx: nx * speed,
      vy: ny * speed,
      damage: power,
      pierceLeft: 1,
      hitIds: [],
      chillDuration: 2.2 + item.tier * 0.3,
      splashRadius: 46,
      knockback: 8,
      color: '#67e0ff',
      sourceItemId: item.id,
    });
    return true;
  }

  if (item.defId === 'blunderbuss') {
    const baseAngle = Math.atan2(dy, dx);
    const spread = [-0.21, -0.07, 0.07, 0.21];
    const speed = 340;
    for (const offset of spread) {
      const a = baseAngle + offset;
      state.projectiles.push({
        id: allocId(state, 'proj'),
        kind: 'pellet',
        x: originX,
        y: originY,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        damage: power,
        pierceLeft: 1,
        hitIds: [],
        chillDuration: 0,
        splashRadius: 0,
        knockback: 12,
        color: '#ff964f',
        sourceItemId: item.id,
      });
    }
    return true;
  }

  return false;
}

function updateVisualTimers(state: GameState, dt: number): void {
  for (const item of state.items) {
    if (item.pulseTimer > 0) {
      item.pulseTimer = Math.max(0, item.pulseTimer - dt);
    }
  }

  if (state.hero.hitFlash > 0) state.hero.hitFlash = Math.max(0, state.hero.hitFlash - dt);
  if (state.hero.attackAnim > 0) state.hero.attackAnim = Math.max(0, state.hero.attackAnim - dt);

  for (let i = state.floatingTexts.length - 1; i >= 0; i--) {
    const ft = state.floatingTexts[i];
    ft.y += ft.vy * dt;
    ft.vy *= 0.94;
    ft.life -= dt;
    if (ft.life <= 0) state.floatingTexts.splice(i, 1);
  }

  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 120 * dt;
    p.life -= dt;
    if (p.life <= 0) state.particles.splice(i, 1);
  }

  for (let i = state.slashes.length - 1; i >= 0; i--) {
    const s = state.slashes[i];
    s.life -= dt;
    if (s.life <= 0) state.slashes.splice(i, 1);
  }
}

function finishWave(state: GameState): void {
  const cfg = WAVE_CONFIGS[Math.max(0, Math.min(WAVE_CONFIGS.length - 1, state.wave - 1))];
  state.score += state.wave * 100 + Math.round(state.hero.hp * 2);

  if (state.wave >= state.maxWaves) {
    state.phase = 'victory';
    state.events.push({ type: 'victory', wave: state.wave, score: state.score });
    return;
  }

  state.gold += cfg.goldReward;
  state.expandTokens += cfg.expandReward;
  // Heal hero between waves
  state.hero.hp = Math.min(state.hero.maxHp, state.hero.hp + Math.round(state.hero.maxHp * 0.35));
  state.hero.shield = 0;

  state.events.push({
    type: 'wave_clear',
    wave: state.wave,
    goldReward: cfg.goldReward,
    expandReward: cfg.expandReward,
  });

  state.wave += 1;
  state.phase = 'prep';
  state.enemies = [];
  state.projectiles = [];
  rollShop(state, true);
}

export function stepSimulation(state: GameState, dt: number): void {
  const clampedDt = Math.min(0.05, Math.max(0, dt));
  if (clampedDt <= 0) return;

  updateVisualTimers(state, clampedDt);

  if (state.phase !== 'battle') return;

  state.battleTime += clampedDt;

  // 1. Spawn enemies from queue
  while (state.spawnQueue.length > 0 && state.spawnQueue[0].time <= state.battleTime) {
    const next = state.spawnQueue.shift()!;
    spawnEnemy(state, next.kind, next.lane);
  }

  // 2. Tick backpack items with synergy bonuses
  const syn = computeSynergies(state);
  for (const item of state.items) {
    const baseCd = getItemCooldown(item.defId, item.tier);
    if (baseCd <= 0) continue;

    const bonus = syn.bonuses[item.id] ?? { speedMult: 1, powerMult: 1, starCount: 0 };
    item.cooldownTimer += clampedDt * bonus.speedMult;

    if (item.cooldownTimer >= baseCd) {
      const fired = triggerBackpackItem(state, item, bonus.powerMult);
      if (fired) {
        item.cooldownTimer -= baseCd;
      } else {
        // Hold ready until an enemy appears
        item.cooldownTimer = baseCd;
      }
    }
  }

  // 3. Move & collide projectiles
  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const proj = state.projectiles[i];
    proj.x += proj.vx * clampedDt;
    proj.y += proj.vy * clampedDt;

    if (proj.x > ARENA_WIDTH + 30 || proj.x < -30 || proj.y < 30 || proj.y > 230) {
      state.projectiles.splice(i, 1);
      continue;
    }

    let consumed = false;
    for (const enemy of state.enemies) {
      if (enemy.hp <= 0 || proj.hitIds.includes(enemy.id)) continue;
      const dist = Math.hypot(enemy.x - proj.x, enemy.y - proj.y);
      if (dist <= enemy.radius + 9) {
        proj.hitIds.push(enemy.id);
        const isCrit = proj.kind === 'arrow' && proj.color === '#ffe169';
        damageEnemy(
          state,
          enemy,
          proj.damage,
          proj.sourceItemId,
          proj.knockback,
          proj.chillDuration,
          isCrit,
        );

        if (proj.splashRadius > 0) {
          for (const other of state.enemies) {
            if (other.id !== enemy.id && other.hp > 0) {
              const sDist = Math.hypot(other.x - enemy.x, other.y - enemy.y);
              if (sDist <= proj.splashRadius) {
                damageEnemy(
                  state,
                  other,
                  proj.damage * 0.55,
                  proj.sourceItemId,
                  proj.knockback * 0.5,
                  proj.chillDuration,
                  false,
                );
              }
            }
          }
        }

        proj.pierceLeft -= 1;
        if (proj.pierceLeft <= 0) {
          consumed = true;
          break;
        }
      }
    }

    if (consumed) {
      state.projectiles.splice(i, 1);
    }
  }

  // 4. Move enemies & resolve enemy attacks on hero
  for (const enemy of state.enemies) {
    if (enemy.hp <= 0) continue;

    if (enemy.hitFlash > 0) enemy.hitFlash = Math.max(0, enemy.hitFlash - clampedDt);
    if (enemy.chillTimer > 0) enemy.chillTimer = Math.max(0, enemy.chillTimer - clampedDt);

    // Final boss periodically summons a goblin escort
    if (enemy.kind === 'boss') {
      enemy.summonTimer -= clampedDt;
      if (enemy.summonTimer <= 0 && state.enemies.length < 14) {
        enemy.summonTimer = 7.0;
        const lane = Math.floor(nextRand(state) * 3);
        spawnEnemy(state, 'goblin', lane, Math.min(ARENA_WIDTH + 10, enemy.x + 22));
        state.waveTotalEnemies += 1;
      }
    }

    const speedFactor = enemy.chillTimer > 0 ? 0.55 : 1.0;
    const stopX = MELEE_STOP_X + enemy.radius * 0.35;

    if (enemy.x > stopX) {
      enemy.x = Math.max(stopX, enemy.x - enemy.speed * speedFactor * clampedDt);
      enemy.walkPhase += clampedDt * (enemy.chillTimer > 0 ? 5 : 9);
    } else {
      enemy.attackTimer += clampedDt * speedFactor;
      if (enemy.attackTimer >= enemy.attackCooldown) {
        enemy.attackTimer -= enemy.attackCooldown;
        applyHeroDamage(state, enemy.damage);

        // Bomber explodes on first strike
        if (enemy.kind === 'bomber') {
          enemy.hp = 0;
          state.totalKills += 1;
          state.waveKilledEnemies += 1;
          addBurstParticles(state, enemy.x, enemy.y, '#ff6b35', 14, 120);
          state.events.push({ type: 'enemy_die', kind: 'bomber', isBoss: false });
        }
      }
    }
  }

  // Prune dead enemies
  state.enemies = state.enemies.filter((e) => e.hp > 0);

  // 5. Check defeat or wave clear
  if (state.hero.hp <= 0) {
    state.hero.hp = 0;
    state.phase = 'defeat';
    state.events.push({ type: 'defeat', wave: state.wave, score: state.score });
    return;
  }

  if (state.spawnQueue.length === 0 && state.enemies.length === 0) {
    finishWave(state);
  }
}

function applyHeroDamage(state: GameState, incoming: number): void {
  const blocked = Math.min(state.hero.shield, incoming);
  state.hero.shield -= blocked;
  const remaining = incoming - blocked;
  if (remaining > 0) {
    state.hero.hp = Math.max(0, state.hero.hp - remaining);
    state.hero.hitFlash = 0.2;
    addFloatingText(state, state.hero.x, state.hero.y - 26, `-${remaining}`, '#ff6b6b', 1.15);
  } else {
    addFloatingText(state, state.hero.x, state.hero.y - 26, `格挡!`, '#7bc4ff', 1.0);
  }
  state.events.push({ type: 'hero_hit', damage: remaining, blocked });
}
