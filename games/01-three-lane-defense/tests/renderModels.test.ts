import { expect, test } from 'bun:test';
import * as THREE from 'three';
import { WEAPONS } from '../src/config/weapons';
import { GameSimulation } from '../src/sim/simulation';
import type { DynamicLabelCanvas } from '../src/render/textures';
import {
  classifyBulletVisual, createBulletGeometries, createEliteVisualFactory, createMobGeometries,
  createSquadGeometries, getSquadWeaponArchetype, mergeParts,
} from '../src/render/unitModels';
import { getCachedCratePreviewModel, getCratePreviewCacheSize } from '../src/render/weaponModels';

function checkGeometry(g: THREE.BufferGeometry): number {
  const position = g.getAttribute('position');
  const normal = g.getAttribute('normal');
  expect(position.count).toBeGreaterThan(0);
  expect(normal.count).toBe(position.count);
  expect(normal.itemSize).toBe(3);
  expect(position.array.every(Number.isFinite)).toBe(true);
  expect(normal.array.every(Number.isFinite)).toBe(true);
  return (g.index?.count ?? position.count) / 3;
}

test('mergeParts normalizes indexed and raw triangles and releases inputs', () => {
  const box = new THREE.BoxGeometry();
  const raw = new THREE.BufferGeometry();
  raw.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  let disposed = 0;
  for (const part of [box, raw]) part.addEventListener('dispose', () => disposed++);
  expect(checkGeometry(mergeParts([box, raw]))).toBe(13);
  expect(disposed).toBe(2);
  expect(() => mergeParts([])).toThrow();
});

test('squad geometry and all five loadouts have finite vertices and normals', () => {
  const { body, visor, goldAcc, weapons, muzzleStar } = createSquadGeometries();
  expect(Object.keys(weapons).sort()).toEqual(['energy', 'launcher', 'rifle', 'rotary', 'shotgun']);
  for (const g of [body, visor, goldAcc, muzzleStar, ...Object.values(weapons)]) checkGeometry(g);
});

test('weapon branches follow visual kind, overdrive always uses energy', () => {
  const expected = ['rifle', 'rifle', 'shotgun', 'energy', 'launcher', 'rotary', 'energy', 'launcher', 'energy', 'energy'] as const;
  expect(WEAPONS.length).toBe(expected.length);
  for (const tier of WEAPONS.keys()) {
    for (const od of [0, 1, 5]) {
      expect(getSquadWeaponArchetype(tier, od)).toBe(od ? 'energy' : expected[tier]);
    }
  }
});

test('all five mob parts combined fit the 220 triangle budget', () => {
  const parts = createMobGeometries();
  const triangles = [parts.body, parts.head, parts.eyes, parts.armor, parts.heavyShield]
    .map(checkGeometry).reduce((sum, n) => sum + n);
  expect(triangles).toBeLessThanOrEqual(220);
});

test('elite pool shares meshes’ geometry but isolates animation and hit flash', () => {
  const make = createEliteVisualFactory();
  const label = { texture: new THREE.Texture() } as DynamicLabelCanvas;
  const a = make(label);
  const b = make(label);
  expect(a.bossExtras.visible).toBe(false);
  expect(a.bossAuraMesh.visible).toBe(false);
  expect(a.bossExtras.children.length).toBeGreaterThan(0);
  for (const pivot of [a.leftArmPivot, a.rightArmPivot, a.leftLegPivot, a.rightLegPivot]) {
    expect(pivot.parent).toBe(a.group);
    expect(pivot.children.length).toBeGreaterThan(0);
  }
  expect(a.coreMat).not.toBe(b.coreMat);
  expect(a.bossAuraMat).not.toBe(b.bossAuraMat);
  const initial = b.bodyMat.color.getHex();
  a.bodyMat.color.setHex(0x123456);
  expect(b.bodyMat.color.getHex()).toBe(initial);
  const meshes = (group: THREE.Group) => {
    const list: THREE.Mesh[] = [];
    group.traverse(node => { if (node instanceof THREE.Mesh) list.push(node); });
    return list;
  };
  const other = meshes(b.group);
  for (const [i, mesh] of meshes(a.group).entries()) {
    checkGeometry(mesh.geometry);
    expect(mesh.geometry).toBe(other[i].geometry);
    if (![a.bodyMat, a.coreMat, a.bossAuraMat].includes(mesh.material as THREE.MeshStandardMaterial)) {
      expect(mesh.material).toBe(other[i].material);
    }
  }
});

test('base weapon dimensions retain their style under gate scaling and pierce depletion', () => {
  const geometries = createBulletGeometries();
  for (const g of Object.values(geometries)) checkGeometry(g);
  const styles = ['slug', 'slug', 'slug', 'beam', 'rocket', 'slug', 'beam', 'orb', 'beam', 'orb'] as const;
  for (const [tier, weapon] of WEAPONS.entries()) {
    for (const scaled of [false, true]) {
      const bullet = {
        explosionRadius: weapon.explosionRadius,
        radius: weapon.bulletRadius * (scaled ? 1.12 : 1),
        length: weapon.bulletLength * (scaled ? 1.08 : 1),
        pierceLeft: weapon.pierce,
      };
      for (; bullet.pierceLeft >= 0; bullet.pierceLeft--) {
        expect(classifyBulletVisual(bullet)).toBe(styles[tier]);
        expect(geometries[styles[tier]]).toBeInstanceOf(THREE.BufferGeometry);
      }
    }
  }
});

test('bullet thresholds use current dimensions, including real amplified plasma rounds', () => {
  const classify = (length: number, explosionRadius: number, radius = 0.2) =>
    classifyBulletVisual({ length, explosionRadius, radius });
  expect(classify(1.38, 1.49)).toBe('beam');
  expect(classify(1.38, 1.5)).toBe('orb');
  expect(classify(1.34, 1.6)).toBe('rocket');
  expect(classify(1.35, 1.6)).toBe('orb');
  expect(classify(1.34, 1.6, 0.19)).toBe('orb');
  expect(classify(1, 1)).toBe('orb');
  expect(classify(1, 0.99)).toBe('slug');

  // The simulation scales length before the gate, so plasma crosses the beam threshold.
  const sim = new GameSimulation(42, 'gates');
  sim.startGame();
  sim.state.weaponTier = WEAPONS.findIndex(w => w.visualKind === 'plasma');
  sim.step(1 / 60);
  const b = sim.state.bullets[0];
  expect(classifyBulletVisual(b)).toBe('orb');
  sim.state.multiplierGates = [{
    id: 777, x: b.x, z: b.z, halfW: 1.05, multiplier: 2, vx: 0, minX: -1.6, maxX: 1,
    pulseTimer: 0, remainingTime: 8, maxTime: 8, triggersCount: 0,
  }];
  sim.step(1 / 60);
  expect(b.amplifiedMult).toBe(2);
  expect(b.length).toBeGreaterThanOrEqual(1.38);
  expect(classifyBulletVisual(b)).toBe('beam');
});

test('cache keys distinguish levels and variants, repeated switches share GPU resources', () => {
  const before = getCratePreviewCacheSize();
  const a = getCachedCratePreviewModel('overdrive', 2, 'blast');
  const first = a.children[0] as THREE.Mesh;
  expect(first).toBeInstanceOf(THREE.Mesh);
  for (let i = 0; i < 20; i++) {
    getCachedCratePreviewModel('overdrive', 2, 'pierce');
    getCachedCratePreviewModel('overdrive', 3, 'blast');
    getCachedCratePreviewModel('rifle');
    const b = getCachedCratePreviewModel('overdrive', 2, 'blast');
    expect(b).not.toBe(a);
    const clone = b.children[0] as THREE.Mesh;
    expect(clone).not.toBe(first);
    expect(clone.geometry).toBe(first.geometry);
    expect(clone.material).toBe(first.material);
  }
  expect(getCratePreviewCacheSize()).toBe(before + 4);
});
