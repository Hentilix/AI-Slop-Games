import * as THREE from 'three';
import type { WeaponVisualKind } from '../config/weapons';

const goldMat = new THREE.MeshStandardMaterial({
  color: 0xfacc15,
  metalness: 0.55,
  roughness: 0.25,
});

const darkMetalMat = new THREE.MeshStandardMaterial({
  color: 0x1e293b,
  metalness: 0.65,
  roughness: 0.35,
});

const accentCyanMat = new THREE.MeshStandardMaterial({
  color: 0x22d3ee,
  emissive: 0x0891b2,
  emissiveIntensity: 0.7,
  roughness: 0.2,
});

const accentRedMat = new THREE.MeshStandardMaterial({
  color: 0xf97316,
  emissive: 0xc2410c,
  emissiveIntensity: 0.45,
  roughness: 0.3,
});

const accentMagentaMat = new THREE.MeshStandardMaterial({
  color: 0xe879f9,
  emissive: 0xa21caf,
  emissiveIntensity: 0.6,
  roughness: 0.25,
});

export function buildWeaponPreviewModel(kind: WeaponVisualKind): THREE.Group {
  const g = new THREE.Group();

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.48, 1.35), goldMat);
  g.add(body);

  if (kind === 'twin' || kind === 'rifle') {
    const barrelGeo = new THREE.CylinderGeometry(0.11, 0.11, 1.3, 10);
    barrelGeo.rotateX(Math.PI / 2);
    const offsets = kind === 'twin' ? [-0.2, 0.2] : [0];
    for (const ox of offsets) {
      const b = new THREE.Mesh(barrelGeo, darkMetalMat);
      b.position.set(ox, 0.08, -0.95);
      g.add(b);
    }
  } else if (kind === 'shotgun') {
    const barrelGeo = new THREE.CylinderGeometry(0.12, 0.12, 1.15, 10);
    barrelGeo.rotateX(Math.PI / 2);
    for (const ox of [-0.22, 0, 0.22]) {
      const b = new THREE.Mesh(barrelGeo, darkMetalMat);
      b.position.set(ox, 0.08, -0.88);
      g.add(b);
    }
    const muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.28, 0.25), accentRedMat);
    muzzle.position.set(0, 0.08, -1.35);
    g.add(muzzle);
  } else if (kind === 'railgun') {
    const railGeo = new THREE.BoxGeometry(0.12, 0.22, 1.85);
    const leftRail = new THREE.Mesh(railGeo, darkMetalMat);
    leftRail.position.set(-0.22, 0.1, -1.0);
    const rightRail = new THREE.Mesh(railGeo, darkMetalMat);
    rightRail.position.set(0.22, 0.1, -1.0);
    const core = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 1.75), accentCyanMat);
    core.position.set(0, 0.1, -0.95);
    g.add(leftRail, rightRail, core);
  } else if (kind === 'rocket') {
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.65, 1.4), darkMetalMat);
    pod.position.set(0, 0.22, -0.2);
    g.add(pod);
    const tipGeo = new THREE.ConeGeometry(0.17, 0.42, 8);
    tipGeo.rotateX(-Math.PI / 2);
    for (const [ox, oy] of [
      [-0.24, 0.36],
      [0.24, 0.36],
      [-0.24, 0.06],
      [0.24, 0.06],
    ]) {
      const tip = new THREE.Mesh(tipGeo, accentRedMat);
      tip.position.set(ox, oy, -1.05);
      g.add(tip);
    }
  } else if (kind === 'gatling') {
    const barrelGeo = new THREE.CylinderGeometry(0.075, 0.075, 1.65, 8);
    barrelGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const b = new THREE.Mesh(barrelGeo, darkMetalMat);
      b.position.set(Math.cos(a) * 0.24, Math.sin(a) * 0.24 + 0.06, -1.05);
      g.add(b);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.06, 8, 16), accentMagentaMat);
    ring.position.set(0, 0.06, -1.55);
    g.add(ring);
  }

  g.scale.setScalar(0.95);
  return g;
}
