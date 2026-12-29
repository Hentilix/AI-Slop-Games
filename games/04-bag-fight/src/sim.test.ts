import { describe, expect, test } from 'bun:test';
import { MAX_TIER, getItemFootprint, getItemPower, getItemSellValue } from './items';
import {
  GRID_COLS,
  GRID_ROWS,
  buyShopItemAt,
  canPlaceAt,
  computeSynergies,
  createInitialState,
  expandCell,
  getExpandableCells,
  moveOrMergeGridItem,
  quickBuyShopItem,
  refreshShop,
  rotateGridItem,
  sellGridItem,
  startBattle,
  stepSimulation,
  toggleShopLock,
} from './sim';

describe('Bag Fight simulation', () => {
  test('initializes 4x3 unlocked center inside 6x5 grid with starter gear', () => {
    const state = createInitialState(101);
    let unlockedCount = 0;
    for (let r = 0; r < GRID_ROWS; r++) {
      for (let c = 0; c < GRID_COLS; c++) {
        if (state.unlocked[r][c]) unlockedCount++;
      }
    }
    expect(unlockedCount).toBe(12);
    expect(state.unlocked[0][0]).toBe(false);
    expect(state.unlocked[1][1]).toBe(true);
    expect(state.unlocked[3][4]).toBe(true);
    expect(state.items.length).toBe(2);
    expect(state.shop.length).toBe(3);
  });

  test('enforces grid bounds, locked cells, and overlap checks', () => {
    const state = createInitialState(102);
    // Out of bounds
    expect(canPlaceAt(state, 'dagger', -1, 1, 0)).toBe(false);
    expect(canPlaceAt(state, 'dagger', GRID_COLS, 1, 0)).toBe(false);
    // Locked border cell
    expect(canPlaceAt(state, 'dagger', 0, 1, 0)).toBe(false);
    // Overlapping starter sword at (1,1)-(1,2)
    expect(canPlaceAt(state, 'dagger', 1, 1, 0)).toBe(false);
    expect(canPlaceAt(state, 'dagger', 1, 2, 0)).toBe(false);
    // Open unlocked cell
    expect(canPlaceAt(state, 'dagger', 3, 2, 0)).toBe(true);
    // 1x2 vertical sword at row 3 would spill into locked row 4
    expect(canPlaceAt(state, 'sword', 3, 3, 0)).toBe(false);
    // Rotated 2x1 sword at (3,3) fits inside cols 3..4, row 3
    expect(canPlaceAt(state, 'sword', 3, 3, 1)).toBe(true);
  });

  test('rotates 1x2 items to 2x1 and nudges cleanly near edges', () => {
    const state = createInitialState(103);
    // Move starter sword to (4,1) vertical (cols 4, rows 1..2)
    const sword = state.items.find((i) => i.defId === 'sword')!;
    expect(moveOrMergeGridItem(state, sword.id, 4, 1, 0)).toBe('moved');
    expect(getItemFootprint(sword.defId, sword.rotation)).toEqual({ w: 1, h: 2 });

    // Rotating at right edge (col 4) should nudge left to col 3 and become 2x1
    expect(rotateGridItem(state, sword.id)).toBe(true);
    expect(sword.rotation).toBe(1);
    expect(sword.col).toBe(3);
    expect(getItemFootprint(sword.defId, sword.rotation)).toEqual({ w: 2, h: 1 });
  });

  test('merges identical same-tier items into Tier+1 and respects MAX_TIER', () => {
    const state = createInitialState(104);
    const dagger1 = state.items.find((i) => i.defId === 'dagger')!;
    state.items.push({
      id: 'dagger_extra',
      defId: 'dagger',
      tier: 1,
      col: 3,
      row: 1,
      rotation: 0,
      cooldownTimer: 0,
      pulseTimer: 0,
      battleStat: 0,
    });

    const pwrLv1 = getItemPower('dagger', 1);
    const res = moveOrMergeGridItem(state, 'dagger_extra', dagger1.col, dagger1.row, 0);
    expect(res).toBe('merged');
    expect(dagger1.tier).toBe(2);
    expect(getItemPower('dagger', dagger1.tier)).toBeGreaterThan(pwrLv1 * 1.5);
    expect(state.items.some((i) => i.id === 'dagger_extra')).toBe(false);
    expect(state.totalMerges).toBe(1);

    // Max tier items cannot merge further
    dagger1.tier = MAX_TIER;
    state.items.push({
      id: 'dagger_max',
      defId: 'dagger',
      tier: MAX_TIER,
      col: 3,
      row: 1,
      rotation: 0,
      cooldownTimer: 0,
      pulseTimer: 0,
      battleStat: 0,
    });
    expect(moveOrMergeGridItem(state, 'dagger_max', dagger1.col, dagger1.row, 0)).toBe('invalid');
  });

  test('calculates adjacency star synergies for Haste, Forge, and Armor relics', () => {
    const state = createInitialState(105);
    state.items = [
      {
        id: 'w_sword',
        defId: 'sword', // (2,1) and (2,2)
        tier: 1,
        col: 2,
        row: 1,
        rotation: 0,
        cooldownTimer: 0,
        pulseTimer: 0,
        battleStat: 0,
      },
      {
        id: 'w_shield',
        defId: 'shield', // (2,3) and (3,3)
        tier: 1,
        col: 2,
        row: 3,
        rotation: 0,
        cooldownTimer: 0,
        pulseTimer: 0,
        battleStat: 0,
      },
      {
        id: 'r_haste',
        defId: 'haste', // adjacent to sword at (1,1)
        tier: 2,
        col: 1,
        row: 1,
        rotation: 0,
        cooldownTimer: 0,
        pulseTimer: 0,
        battleStat: 0,
      },
      {
        id: 'r_forge',
        defId: 'forge', // adjacent to sword at (3,2) and shield at (3,3)
        tier: 1,
        col: 3,
        row: 2,
        rotation: 0,
        cooldownTimer: 0,
        pulseTimer: 0,
        battleStat: 0,
      },
      {
        id: 'r_armor',
        defId: 'armor', // adjacent to shield at (1,3)
        tier: 2,
        col: 1,
        row: 3,
        rotation: 0,
        cooldownTimer: 0,
        pulseTimer: 0,
        battleStat: 0,
      },
    ];

    const syn = computeSynergies(state);
    // Haste Lv2 => +50% speed on sword; Forge Lv1 => +30% power on sword
    expect(syn.bonuses['w_sword'].speedMult).toBeCloseTo(1.5, 5);
    expect(syn.bonuses['w_sword'].powerMult).toBeCloseTo(1.3, 5);
    expect(syn.bonuses['w_sword'].starCount).toBe(2);

    // Shield gets Forge Lv1 (+30%) + Armor Lv2 (+70%) = 2.0x power
    expect(syn.bonuses['w_shield'].powerMult).toBeCloseTo(2.0, 5);
    // Armor Lv2 grants 44 battle-start shield
    expect(syn.heroStartShield).toBe(44);
    expect(syn.links.length).toBe(4);
  });

  test('supports shop economy, lock persistence, selling, and bag expansion', () => {
    const state = createInitialState(106);
    const expandable = getExpandableCells(state);
    expect(expandable.length).toBeGreaterThan(0);

    // Non-adjacent corner (0,0) cannot be expanded initially
    expect(expandCell(state, 0, 0)).toBe(false);

    // Expand an adjacent border cell
    const target = expandable[0];
    expect(expandCell(state, target.col, target.row)).toBe(true);
    expect(state.unlocked[target.row][target.col]).toBe(true);
    expect(state.expandTokens).toBe(0);
    // No tokens left
    expect(expandCell(state, expandable[1].col, expandable[1].row)).toBe(false);

    // Lock slot 0 and refresh shop
    const lockedDef = state.shop[0].defId;
    expect(toggleShopLock(state, 0)).toBe(true);
    const goldBefore = state.gold;
    expect(refreshShop(state)).toBe(true);
    expect(state.gold).toBe(goldBefore - state.refreshCost);
    expect(state.shop[0].defId).toBe(lockedDef);
    expect(state.shop[0].locked).toBe(true);

    // Buy slot 0 and then sell starter dagger
    state.gold = 30;
    const bought = buyShopItemAt(state, 0, 3, 2, 0);
    expect(bought === 'bought' || bought === 'merged').toBe(true);
    expect(state.shop[0].sold).toBe(true);

    const dagger = state.items.find((i) => i.defId === 'dagger')!;
    const expectedRefund = getItemSellValue(dagger.defId, dagger.tier);
    const gPreSell = state.gold;
    expect(sellGridItem(state, dagger.id)).toBe(expectedRefund);
    expect(state.gold).toBe(gPreSell + expectedRefund);
  });

  test('end-to-end automated bot plays and clears all 10 waves to victory', () => {
    const state = createInitialState(424242);

    for (let waveGuard = 0; waveGuard < 10; waveGuard++) {
      expect(state.phase).toBe('prep');

      // 1. Spend all expand tokens on border cells
      while (state.expandTokens > 0) {
        const candidates = getExpandableCells(state);
        if (candidates.length === 0) break;
        expandCell(state, candidates[0].col, candidates[0].row);
      }

      // 2. Smart shopping & merging loop
      let refreshesLeft = 4;
      while (true) {
        let acted = false;

        // First try to buy anything that directly merges with existing items
        for (let i = 0; i < state.shop.length; i++) {
          const slot = state.shop[i];
          if (slot.sold || state.gold < slot.cost) continue;
          const canMerge = state.items.some(
            (it) => it.defId === slot.defId && it.tier === slot.tier && it.tier < MAX_TIER,
          );
          if (canMerge && quickBuyShopItem(state, i) !== 'invalid') {
            acted = true;
          }
        }

        // Next buy any affordable item that fits in the backpack
        for (let i = 0; i < state.shop.length; i++) {
          const slot = state.shop[i];
          if (slot.sold || state.gold < slot.cost) continue;
          if (quickBuyShopItem(state, i) !== 'invalid') {
            acted = true;
          }
        }

        // Merge any duplicate items currently in the backpack
        let mergedInBag = true;
        while (mergedInBag) {
          mergedInBag = false;
          for (let a = 0; a < state.items.length && !mergedInBag; a++) {
            for (let b = a + 1; b < state.items.length && !mergedInBag; b++) {
              const ia = state.items[a];
              const ib = state.items[b];
              if (ia.defId === ib.defId && ia.tier === ib.tier && ia.tier < MAX_TIER) {
                if (moveOrMergeGridItem(state, ib.id, ia.col, ia.row, ia.rotation) === 'merged') {
                  mergedInBag = true;
                  acted = true;
                }
              }
            }
          }
        }

        if (!acted && refreshesLeft > 0 && state.gold >= state.refreshCost + 5) {
          refreshShop(state);
          refreshesLeft--;
          continue;
        }
        if (!acted) break;
      }

      // 3. Start wave and simulate combat at 50ms ticks up to 120s max
      expect(startBattle(state)).toBe(true);
      let ticks = 0;
      while (state.phase === 'battle' && ticks < 2400) {
        stepSimulation(state, 0.05);
        ticks++;
      }

      expect(state.phase).not.toBe('battle');
      expect(state.phase).not.toBe('defeat');
      if (state.phase === 'victory') break;
    }

    expect(state.phase).toBe('victory');
    expect(state.wave).toBe(10);
    expect(state.totalKills).toBeGreaterThan(40);
    expect(state.totalMerges).toBeGreaterThan(0);
    expect(state.score).toBeGreaterThan(1000);
  });
});
