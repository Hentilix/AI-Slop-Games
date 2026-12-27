import { expect, test } from 'bun:test';
import { classifyDragTargetAction } from '../src/render/gameRenderer.ts';
import { formatEnhanceButtonState } from '../src/ui/hud.ts';

test('drag targets distinguish full-tier swap, merge and vacant slots', () => {
  expect(classifyDragTargetAction(6, 6)).toBe('swap');
  expect(classifyDragTargetAction(5, 5)).toBe('merge');
  expect(classifyDragTargetAction(3, 4)).toBe('swap');
  expect(classifyDragTargetAction(6, null)).toBe('empty');
});

function pet(tier: number, enhanceCountAtTier: number, totalSuccesses: number) {
  return {
    tier, enhanceCountAtTier,
    enhancements: { attackBonus: 0, speedBonus: 0, critChanceBonus: 0, critMultiplierBonus: 0, totalSuccesses },
  };
}

test('global cap takes precedence even when the current tier is also capped', () => {
  for (const tier of [4, 5, 6]) {
    for (const count of [0, 2]) {
      const state = formatEnhanceButtonState(pet(tier, count, 8), 100, true);
      expect(state).toEqual({
        main: '✨ 总强化已达上限', sub: '总强化 8/8 · 已达全局上限', disabled: true,
      });
      expect(state.sub).not.toContain('进化后重置');
    }
  }
});

test('tier cap explains whether evolution can unlock further upgrades', () => {
  expect(formatEnhanceButtonState(pet(4, 2, 4), 100, true)).toEqual({
    main: '✨ 本阶已强化满', sub: '进度 2/2 · 进化后重置', disabled: true,
  });
  expect(formatEnhanceButtonState(pet(6, 2, 6), 100, true)).toEqual({
    main: '✨ 本阶已强化满', sub: '已达满阶满强化', disabled: true,
  });
});

test('uncapped upgrades require running state and sufficient crystals', () => {
  const p = pet(4, 1, 1);
  expect(formatEnhanceButtonState(p, 16, true)).toEqual({
    main: '✨ 随机强化 · 💎 16', sub: '成功率 85% · 本阶 1/2', disabled: false,
  });
  expect(formatEnhanceButtonState(p, 15, true).disabled).toBe(true);
  expect(formatEnhanceButtonState(p, 16, false).disabled).toBe(true);
});
