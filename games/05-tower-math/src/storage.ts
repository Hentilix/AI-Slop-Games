import type { CampaignSave } from './types';

const STORAGE_KEY = 'tower-math-save-v1';

const DEFAULT_SAVE: CampaignSave = {
  stars: {},
  bestPower: {},
  endlessBestStage: 0,
  muted: false,
};

export function loadSave(): CampaignSave {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SAVE, stars: {}, bestPower: {} };
    const parsed = JSON.parse(raw) as Partial<CampaignSave>;
    return {
      stars: parsed.stars && typeof parsed.stars === 'object' ? { ...parsed.stars } : {},
      bestPower: parsed.bestPower && typeof parsed.bestPower === 'object' ? { ...parsed.bestPower } : {},
      endlessBestStage: typeof parsed.endlessBestStage === 'number' ? parsed.endlessBestStage : 0,
      muted: Boolean(parsed.muted),
    };
  } catch {
    return { ...DEFAULT_SAVE, stars: {}, bestPower: {} };
  }
}

export function persistSave(save: CampaignSave): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Ignore storage quota / private mode errors
  }
}
