import type { EnemyKind, LevelId, PetVariant } from '../sim/types.ts';

export type AssetKey =
  | 'mapLevel1'
  | 'mapLevel2'
  | 'mapLevel3'
  | 'petT1'
  | 'petT2'
  | 'petT3'
  | 'petT4'
  | 'petT5Safe'
  | 'petT5Mutation'
  | 'petT6'
  | 'enemyGrunt'
  | 'enemyRunner'
  | 'enemyShield'
  | 'enemyShaman'
  | 'enemyElite'
  | 'enemyBossL1'
  | 'enemyBossL2'
  | 'enemyBossL3'
  | 'petEgg';

const ASSET_MANIFEST: Record<AssetKey, { path: string; needsWhiteFlash: boolean }> = {
  mapLevel1: { path: './assets/maps/level1-woodland.webp', needsWhiteFlash: false },
  mapLevel2: { path: './assets/maps/level2-caramel.webp', needsWhiteFlash: false },
  mapLevel3: { path: './assets/maps/level3-frost.webp', needsWhiteFlash: false },
  petT1: { path: './assets/pets/pet-t1.png', needsWhiteFlash: false },
  petT2: { path: './assets/pets/pet-t2.png', needsWhiteFlash: false },
  petT3: { path: './assets/pets/pet-t3.png', needsWhiteFlash: false },
  petT4: { path: './assets/pets/pet-t4.png', needsWhiteFlash: false },
  petT5Safe: { path: './assets/pets/pet-t5-safe.png', needsWhiteFlash: false },
  petT5Mutation: { path: './assets/pets/pet-t5-mutation.png', needsWhiteFlash: false },
  petT6: { path: './assets/pets/pet-t6.png', needsWhiteFlash: false },
  enemyGrunt: { path: './assets/enemies/enemy-grunt.png', needsWhiteFlash: true },
  enemyRunner: { path: './assets/enemies/enemy-runner.png', needsWhiteFlash: true },
  enemyShield: { path: './assets/enemies/enemy-shield.png', needsWhiteFlash: true },
  enemyShaman: { path: './assets/enemies/enemy-shaman.png', needsWhiteFlash: true },
  enemyElite: { path: './assets/enemies/enemy-elite.png', needsWhiteFlash: true },
  enemyBossL1: { path: './assets/enemies/enemy-boss-l1.png', needsWhiteFlash: true },
  enemyBossL2: { path: './assets/enemies/enemy-boss-l2.png', needsWhiteFlash: true },
  enemyBossL3: { path: './assets/enemies/enemy-boss-l3.png', needsWhiteFlash: true },
  petEgg: { path: './assets/items/pet-egg.png', needsWhiteFlash: true },
};

export interface AssetAtlas {
  images: Partial<Record<AssetKey, HTMLImageElement>>;
  whiteFlashes: Partial<Record<AssetKey, HTMLCanvasElement>>;
  loadedCount: number;
  totalCount: number;
  ready: boolean;
  failedKeys: AssetKey[];
}

function buildWhiteFlashCanvas(img: HTMLImageElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.drawImage(img, 0, 0);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = 'rgba(255, 250, 232, 0.92)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'source-over';
  }
  return canvas;
}

export function createAssetAtlas(onProgress?: (atlas: AssetAtlas) => void): AssetAtlas {
  const keys = Object.keys(ASSET_MANIFEST) as AssetKey[];
  const atlas: AssetAtlas = {
    images: {},
    whiteFlashes: {},
    loadedCount: 0,
    totalCount: keys.length,
    ready: false,
    failedKeys: [],
  };

  let settled = 0;

  for (const key of keys) {
    const entry = ASSET_MANIFEST[key];
    const img = new Image();
    img.decoding = 'async';

    const finalize = () => {
      settled += 1;
      if (settled >= keys.length) {
        atlas.ready = true;
      }
      onProgress?.(atlas);
    };

    img.onload = () => {
      atlas.images[key] = img;
      if (entry.needsWhiteFlash) {
        atlas.whiteFlashes[key] = buildWhiteFlashCanvas(img);
      }
      atlas.loadedCount += 1;
      finalize();
    };

    img.onerror = () => {
      atlas.failedKeys.push(key);
      finalize();
    };

    img.src = entry.path;
  }

  return atlas;
}

export function getPetAssetKey(tier: number, variant: PetVariant): AssetKey {
  if (tier <= 1) return 'petT1';
  if (tier === 2) return 'petT2';
  if (tier === 3) return 'petT3';
  if (tier === 4) return 'petT4';
  if (tier === 5) return variant === 'mutation' ? 'petT5Mutation' : 'petT5Safe';
  return 'petT6';
}

export function getMapAssetKey(levelId: LevelId): AssetKey {
  if (levelId === 2) return 'mapLevel2';
  if (levelId === 3) return 'mapLevel3';
  return 'mapLevel1';
}

export function getEnemyAssetKey(kind: EnemyKind, levelId: LevelId = 1): AssetKey {
  switch (kind) {
    case 'grunt':
      return 'enemyGrunt';
    case 'runner':
      return 'enemyRunner';
    case 'shield':
      return 'enemyShield';
    case 'shaman':
      return 'enemyShaman';
    case 'elite':
      return 'enemyElite';
    case 'boss':
      if (levelId === 2) return 'enemyBossL2';
      if (levelId === 3) return 'enemyBossL3';
      return 'enemyBossL1';
  }
}
