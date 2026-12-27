import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WEAPONS } from '../config/weapons';
import type { Bullet } from '../sim/types';
import { createGlowDiscTexture, type DynamicLabelCanvas } from './textures';

// Takes ownership of all parts. These meshes use solid materials, without UVs.
export function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (!parts.length) throw new Error('Cannot merge an empty model');
  const normalized: THREE.BufferGeometry[] = [];
  try {
    for (const raw of parts) {
      const g = raw.index ? raw.toNonIndexed() : raw.clone();
      normalized.push(g);
      g.deleteAttribute('uv');
      if (!g.getAttribute('normal')) g.computeVertexNormals();
    }
    const merged = mergeGeometries(normalized);
    if (!merged) throw new Error('Incompatible procedural model parts');
    return merged;
  } finally {
    for (const g of normalized) g.dispose();
    for (const g of parts) g.dispose();
  }
}

export type SquadWeaponArchetype = 'rifle' | 'shotgun' | 'launcher' | 'rotary' | 'energy';

export function getSquadWeaponArchetype(weaponTier: number, overdriveLevel: number): SquadWeaponArchetype {
  if (overdriveLevel > 0) return 'energy';
  switch (WEAPONS[weaponTier].visualKind) {
    case 'rifle':
    case 'twin': return 'rifle';
    case 'shotgun': return 'shotgun';
    case 'rocket':
    case 'plasma': return 'launcher';
    case 'gatling': return 'rotary';
    case 'railgun':
    case 'tesla':
    case 'laser':
    case 'nova':
    case 'overdrive': return 'energy';
  }
}

// Soldiers face -Z. All weapons share the same grip origin and muzzle plane.
export function createSquadGeometries() {
  const body: THREE.BufferGeometry[] = [
    new THREE.CylinderGeometry(0.32, 0.21, 0.4, 6).scale(1, 1, 0.78).translate(0, 0.43, 0),
    new THREE.SphereGeometry(0.28, 10, 6).scale(1, 0.92, 1).translate(0, 0.8, 0),
    new THREE.BoxGeometry(0.36, 0.35, 0.18).translate(0, 0.44, 0.23),
  ];
  const gold: THREE.BufferGeometry[] = [
    new THREE.RingGeometry(0.43, 0.52, 6).rotateX(-Math.PI / 2).translate(0, 0.036, 0),
    new THREE.CylinderGeometry(0.25, 0.22, 0.1, 6).translate(0, 1, 0),
  ];
  for (const side of [-1, 1]) {
    body.push(new THREE.BoxGeometry(0.19, 0.3, 0.26).translate(side * 0.13, 0.17, 0),
      new THREE.BoxGeometry(0.23, 0.25, 0.38).rotateZ(-side * 0.2).translate(side * 0.31, 0.51, -0.04));
    gold.push(new THREE.BoxGeometry(0.32, 0.22, 0.47).rotateZ(-side * 0.3).translate(side * 0.33, 0.62, -0.04));
  }
  for (let i = 0; i < 6; i++) {
    gold.push(new THREE.ConeGeometry(0.11, 0.24, 4).translate(0, 1.14, 0.19).rotateY(i * Math.PI / 3));
  }
  const visor = mergeParts([
    new THREE.CylinderGeometry(0.287, 0.285, 0.105, 10).translate(0, 0.79, 0),
    new THREE.BoxGeometry(0.27, 0.08, 0.04).translate(0, 0.49, 0.33),
  ]);
  const barrel = (r: number, length: number, z: number) =>
    new THREE.CylinderGeometry(r, r, length, 8).rotateX(Math.PI / 2).translate(0, 0, z);
  const stock = () => new THREE.BoxGeometry(0.22, 0.21, 0.44).translate(0, 0, -0.14);
  const rotary: THREE.BufferGeometry[] = [barrel(0.2, 0.34, -0.14), barrel(0.18, 0.08, -0.68)];
  for (let i = 0; i < 6; i++) rotary.push(barrel(0.05, 0.6, -0.5).translate(0, 0.115, 0).rotateZ(i * Math.PI / 3));
  const weapons: Record<SquadWeaponArchetype, THREE.BufferGeometry> = {
    rifle: mergeParts([stock(), barrel(0.065, 0.5, -0.55), barrel(0.1, 0.12, -0.74)]),
    shotgun: mergeParts([stock(), barrel(0.108, 0.62, -0.49).translate(-0.11, 0, 0),
      barrel(0.108, 0.62, -0.49).translate(0.11, 0, 0)]),
    launcher: mergeParts([barrel(0.19, 0.74, -0.32), barrel(0.235, 0.17, -0.715), barrel(0.23, 0.1, 0)]),
    rotary: mergeParts(rotary),
    energy: mergeParts([stock(), new THREE.OctahedronGeometry(0.16).scale(1, 1, 2).translate(0, 0, -0.46),
      ...[-1, 1].map(side => new THREE.BoxGeometry(0.07, 0.15, 0.64)
        .rotateY(side * 0.15).translate(side * 0.16, 0, -0.48))]),
  };
  const muzzleStar = mergeParts([0, 1, 2].map(i =>
    new THREE.OctahedronGeometry(1).scale(0.34, 0.07, 0.16).rotateZ(i * Math.PI / 3)));
  return { body: mergeParts(body), visor, goldAcc: mergeParts(gold), weapons, muzzleStar };
}

export function createMobGeometries() {
  const body: THREE.BufferGeometry[] = [
    new THREE.CylinderGeometry(0.35, 0.21, 0.44, 6).scale(1, 1, 0.68).rotateX(0.16).translate(0, 0.43, 0),
  ];
  const head: THREE.BufferGeometry[] = [
    new THREE.CylinderGeometry(0.24, 0.175, 0.31, 6).rotateX(0.12).translate(0, 0.77, 0.085),
  ];
  const eyes: THREE.BufferGeometry[] = [];
  const armor: THREE.BufferGeometry[] = [
    new THREE.BoxGeometry(0.49, 0.24, 0.12).rotateX(0.2).translate(0, 0.48, 0.16),
  ];
  const heavy: THREE.BufferGeometry[] = [
    new THREE.CylinderGeometry(0.41, 0.29, 0.64, 6).scale(1, 1, 0.28).translate(0, 0.39, 0.36),
    new THREE.BoxGeometry(0.085, 0.65, 0.085).translate(0, 0.39, 0.44),
  ];
  for (const side of [-1, 1]) {
    body.push(new THREE.BoxGeometry(0.15, 0.26, 0.18).rotateZ(side * 0.12).translate(side * 0.12, 0.13, 0),
      new THREE.BoxGeometry(0.145, 0.34, 0.18).rotateX(-0.62).translate(side * 0.305, 0.45, 0.12));
    head.push(new THREE.ConeGeometry(0.07, 0.24, 4).rotateZ(-side * 0.48).translate(side * 0.17, 0.97, 0.06));
    eyes.push(new THREE.PlaneGeometry(0.126, 0.06).rotateZ(side * 0.28)
      .rotateY(side * 0.49).translate(side * 0.087, 0.81, 0.271));
    armor.push(new THREE.ConeGeometry(0.105, 0.24, 4).rotateZ(-side * 0.58).translate(side * 0.32, 0.69, 0));
    heavy.push(new THREE.ConeGeometry(0.18, 0.45, 4).rotateZ(-side * 0.64).translate(side * 0.4, 0.72, 0));
  }
  return { body: mergeParts(body), head: mergeParts(head), eyes: mergeParts(eyes),
    armor: mergeParts(armor), heavyShield: mergeParts(heavy) };
}

export interface EliteVisual {
  group: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  coreMat: THREE.MeshStandardMaterial;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  bossExtras: THREE.Group;
  bossAuraMesh: THREE.Mesh;
  bossAuraMat: THREE.MeshBasicMaterial;
  hpCanvas: DynamicLabelCanvas;
  hpSprite: THREE.Sprite;
  lastHpDrawn: number;
  lastIsBoss: boolean;
}

export function createEliteVisualFactory(): (hpCanvas: DynamicLabelCanvas) => EliteVisual {
  const steel = new THREE.MeshStandardMaterial({ color: 0x253149, metalness: 0.72, roughness: 0.32 });
  const chest = mergeParts([
    new THREE.CylinderGeometry(1, 0.6, 1.14, 6).scale(1, 1, 0.72).translate(0, 1.35, 0),
    new THREE.CylinderGeometry(0.44, 0.5, 0.68, 8).translate(0, 2.19, 0.12),
    ...[-1, 1].map(side => new THREE.DodecahedronGeometry(0.57).translate(side * 1.02, 1.77, 0)),
  ]);
  const frame = mergeParts([
    new THREE.BoxGeometry(0.82, 0.29, 0.3).translate(0, 2.19, 0.46),
    new THREE.CylinderGeometry(0.46, 0.46, 0.3, 8).rotateX(Math.PI / 2).translate(0, 1.42, 0.57),
    new THREE.BoxGeometry(1.26, 0.25, 0.9).translate(0, 0.82, 0),
  ]);
  const core = mergeParts([
    new THREE.OctahedronGeometry(0.36).translate(0, 1.42, 0.74),
    new THREE.BoxGeometry(0.7, 0.105, 0.12).translate(0, 2.2, 0.6),
  ]);
  const arm = mergeParts([
    new THREE.BoxGeometry(0.48, 0.93, 0.53).translate(0, -0.37, 0),
    new THREE.DodecahedronGeometry(0.42).translate(0, -0.8, 0.18),
  ]);
  const axe = mergeParts([
    new THREE.CylinderGeometry(0.075, 0.075, 1.68, 6).rotateX(1.28).translate(0, -0.68, 0.62),
    new THREE.OctahedronGeometry(1).scale(0.14, 0.72, 0.35).translate(0, -0.44, 1.25),
  ]);
  const leg = mergeParts([
    new THREE.BoxGeometry(0.48, 0.74, 0.5).translate(0, -0.31, 0),
    new THREE.BoxGeometry(0.58, 0.34, 0.79).translate(0, -0.64, 0.12),
  ]);
  const crown = mergeParts([
    new THREE.CylinderGeometry(0.58, 0.48, 0.24, 8).translate(0, 2.52, 0.12),
    ...[-1, 1].map(side => new THREE.ConeGeometry(0.22, 0.99, 5)
      .rotateZ(-side * 0.58).translate(side * 0.63, 2.75, 0.12)),
    ...[-2, -1, 0, 1, 2].map(i => new THREE.ConeGeometry(0.25, 1.38, 5)
      .rotateX(-0.65).rotateZ(-i * 0.42).translate(i * 0.51, 2.02, -0.61)),
  ]);
  const aura = new THREE.PlaneGeometry(5.6, 5.6).rotateX(-Math.PI / 2);
  const glow = createGlowDiscTexture();

  return hpCanvas => {
    const group = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.45, roughness: 0.31 });
    const coreMat = new THREE.MeshStandardMaterial({ color: 0xffe799, emissive: 0xff3210 });
    const torso = new THREE.Mesh(chest, bodyMat);
    torso.castShadow = true;
    group.add(torso, new THREE.Mesh(frame, steel), new THREE.Mesh(core, coreMat));
    function limb(x: number, y: number, geo: THREE.BufferGeometry): THREE.Group {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, 0);
      pivot.add(new THREE.Mesh(geo, steel));
      group.add(pivot);
      return pivot;
    }
    const leftArmPivot = limb(-1.06, 1.66, arm);
    const rightArmPivot = limb(1.06, 1.66, arm);
    rightArmPivot.add(new THREE.Mesh(axe, bodyMat));
    const leftLegPivot = limb(-0.38, 0.84, leg);
    const rightLegPivot = limb(0.38, 0.84, leg);
    const bossExtras = new THREE.Group();
    bossExtras.add(new THREE.Mesh(crown, bodyMat));
    const bossAuraMat = new THREE.MeshBasicMaterial({
      map: glow, color: 0xff541a, transparent: true, blending: THREE.AdditiveBlending,
      toneMapped: false, depthWrite: false,
    });
    const bossAuraMesh = new THREE.Mesh(aura, bossAuraMat);
    bossExtras.visible = bossAuraMesh.visible = false;
    const hpSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: hpCanvas.texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
    }));
    hpSprite.scale.set(3.2, 0.9, 1);
    hpSprite.renderOrder = 5;
    group.add(bossExtras, bossAuraMesh, hpSprite);
    return { group, bodyMat, coreMat, leftArmPivot, rightArmPivot, leftLegPivot, rightLegPivot,
      bossExtras, bossAuraMesh, bossAuraMat, hpCanvas, hpSprite, lastHpDrawn: -1, lastIsBoss: false };
  };
}

export type BulletVisualStyle = 'slug' | 'beam' | 'rocket' | 'orb';

export function classifyBulletVisual(b: Pick<Bullet, 'explosionRadius' | 'length' | 'radius'>): BulletVisualStyle {
  if (b.length >= 1.38 && b.explosionRadius < 1.5) return 'beam';
  if (b.explosionRadius >= 1.6 && b.radius >= 0.2 && b.length < 1.35) return 'rocket';
  if (b.explosionRadius >= 1) return 'orb';
  return 'slug';
}

export function createBulletGeometries(): Record<BulletVisualStyle, THREE.BufferGeometry> {
  // Yaw in syncBullets aligns local +Z with velocity.
  return {
    slug: new THREE.CylinderGeometry(0.36, 0.5, 1, 6).rotateX(Math.PI / 2),
    beam: new THREE.OctahedronGeometry(0.5).scale(0.55, 0.55, 1),
    rocket: mergeParts([
      new THREE.CylinderGeometry(0.42, 0.42, 0.66, 8).rotateX(Math.PI / 2).translate(0, 0, -0.12),
      new THREE.ConeGeometry(0.43, 0.3, 8).rotateX(Math.PI / 2).translate(0, 0, 0.35),
      new THREE.BoxGeometry(1.45, 0.14, 0.22).translate(0, 0, -0.39),
      new THREE.BoxGeometry(0.14, 1.45, 0.22).translate(0, 0, -0.39),
    ]),
    orb: new THREE.IcosahedronGeometry(0.5, 1),
  };
}
