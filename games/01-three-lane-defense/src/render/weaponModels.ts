import * as THREE from 'three';
import type { CratePreviewKind, WeaponVisualKind } from '../config/weapons';
import { mergeParts } from './unitModels';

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

const steelMat = new THREE.MeshStandardMaterial({
  color: 0x94a3b8,
  metalness: 0.7,
  roughness: 0.28,
});

const copperMat = new THREE.MeshStandardMaterial({
  color: 0xd97706,
  metalness: 0.65,
  roughness: 0.3,
});

const accentCyanMat = new THREE.MeshStandardMaterial({
  color: 0x22d3ee,
  emissive: 0x0891b2,
  emissiveIntensity: 0.75,
  roughness: 0.2,
});

const accentRedMat = new THREE.MeshStandardMaterial({
  color: 0xf97316,
  emissive: 0xc2410c,
  emissiveIntensity: 0.5,
  roughness: 0.3,
});

const accentMagentaMat = new THREE.MeshStandardMaterial({
  color: 0xe879f9,
  emissive: 0xa21caf,
  emissiveIntensity: 0.65,
  roughness: 0.25,
});

const accentGreenMat = new THREE.MeshStandardMaterial({
  color: 0x4ade80,
  emissive: 0x15803d,
  emissiveIntensity: 0.75,
  roughness: 0.22,
});

const accentCrimsonMat = new THREE.MeshStandardMaterial({
  color: 0xf43f5e,
  emissive: 0xbe123c,
  emissiveIntensity: 0.85,
  roughness: 0.2,
});

const accentNovaMat = new THREE.MeshStandardMaterial({
  color: 0xfef08a,
  emissive: 0xeab308,
  emissiveIntensity: 0.9,
  roughness: 0.18,
});

interface OverdrivePalette {
  hull: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  glow: THREE.MeshStandardMaterial;
}

const OVERDRIVE_PALETTES: readonly OverdrivePalette[] = [
  // 1. Solar Gold + Molten Orange
  {
    hull: goldMat,
    trim: darkMetalMat,
    glow: accentRedMat,
  },
  // 2. Arctic Steel + Electric Cyan
  {
    hull: steelMat,
    trim: darkMetalMat,
    glow: accentCyanMat,
  },
  // 3. Obsidian + Crimson Laser
  {
    hull: darkMetalMat,
    trim: steelMat,
    glow: accentCrimsonMat,
  },
  // 4. Titanium + Emerald Plasma
  {
    hull: steelMat,
    trim: copperMat,
    glow: accentGreenMat,
  },
  // 5. Deep Violet + Neon Magenta
  {
    hull: new THREE.MeshStandardMaterial({ color: 0x4c1d95, metalness: 0.6, roughness: 0.28 }),
    trim: goldMat,
    glow: accentMagentaMat,
  },
  // 6. Pearl Prism + Radiant Gold
  {
    hull: new THREE.MeshStandardMaterial({ color: 0xf1f5f9, metalness: 0.5, roughness: 0.2 }),
    trim: accentCyanMat,
    glow: accentNovaMat,
  },
];

function buildOverdriveEvolutionModel(level: number): THREE.Group {
  const g = new THREE.Group();
  const safeLevel = Math.max(1, Math.floor(level));
  const palette = OVERDRIVE_PALETTES[(safeLevel - 1) % OVERDRIVE_PALETTES.length];
  const archetype = (safeLevel - 1) % 5;

  // Base sculpted hull
  const hull = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.56, 1.48), palette.hull);
  g.add(hull);

  // Archetype-specific main weapon silhouette (cycles mod 5 vs palette mod 6 => 30 unique combos)
  if (archetype === 0) {
    // Dual Rotary Twin-Core Cannon
    const barrelGeo = new THREE.CylinderGeometry(0.065, 0.065, 1.7, 8);
    barrelGeo.rotateX(Math.PI / 2);
    for (const side of [-0.34, 0.34]) {
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const b = new THREE.Mesh(barrelGeo, palette.trim);
        b.position.set(side + Math.cos(a) * 0.13, 0.08 + Math.sin(a) * 0.13, -1.12);
        g.add(b);
      }
      const muzzle = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.045, 8, 14), palette.glow);
      muzzle.position.set(side, 0.08, -1.78);
      g.add(muzzle);
    }
  } else if (archetype === 1) {
    // Triple-Prong Orbital Rail-Lance
    const railGeo = new THREE.BoxGeometry(0.12, 0.2, 2.2);
    for (const [ox, oy] of [
      [-0.32, 0.05],
      [0.32, 0.05],
      [0, 0.34],
    ]) {
      const rail = new THREE.Mesh(railGeo, palette.trim);
      rail.position.set(ox, oy, -1.12);
      g.add(rail);
    }
    const beamCore = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 2.05, 10), palette.glow);
    beamCore.rotation.x = Math.PI / 2;
    beamCore.position.set(0, 0.14, -1.08);
    g.add(beamCore);
  } else if (archetype === 2) {
    // Hex-Pod Heavy Missile-Plasma Battery
    const pod = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.72, 1.35), palette.trim);
    pod.position.set(0, 0.22, -0.28);
    g.add(pod);
    const tipGeo = new THREE.ConeGeometry(0.15, 0.44, 8);
    tipGeo.rotateX(-Math.PI / 2);
    for (const ox of [-0.36, 0, 0.36]) {
      for (const oy of [0.06, 0.38]) {
        const tip = new THREE.Mesh(tipGeo, palette.glow);
        tip.position.set(ox, oy, -1.14);
        g.add(tip);
      }
    }
  } else if (archetype === 3) {
    // Swept-Wing Star-Core Dreadnought Cannon
    const coreOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 1), palette.glow);
    coreOrb.position.set(0, 0.26, -0.88);
    g.add(coreOrb);
    const barrelGeo = new THREE.BoxGeometry(0.16, 0.26, 1.75);
    for (const side of [-0.42, 0.42]) {
      const b = new THREE.Mesh(barrelGeo, palette.trim);
      b.position.set(side, 0.14, -0.95);
      g.add(b);
    }
  } else {
    // Floating Quad-Coil Tesla Spire
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.18, 2.0, 10), palette.trim);
    spire.rotation.x = Math.PI / 2;
    spire.position.set(0, 0.16, -1.05);
    g.add(spire);
    for (let k = 0; k < 4; k++) {
      const coil = new THREE.Mesh(
        new THREE.TorusGeometry(0.34 - k * 0.04, 0.048, 8, 16),
        palette.glow,
      );
      coil.position.set(0, 0.16, -0.55 - k * 0.38);
      g.add(coil);
    }
    const tipOrb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 12), palette.glow);
    tipOrb.position.set(0, 0.16, -2.05);
    g.add(tipOrb);
  }

  // Progressive modular evolution attachments unlocked by overdrive level
  if (safeLevel >= 1) {
    // Gyro energy ring #1
    const gyro1 = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.055, 8, 22), palette.glow);
    gyro1.position.set(0, 0.2, -0.35);
    gyro1.rotation.set(Math.PI / 4, Math.PI / 6, 0);
    g.add(gyro1);
  }

  if (safeLevel >= 2) {
    // Swept dorsal wing blades
    const wingGeo = new THREE.BoxGeometry(0.75, 0.1, 0.9);
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(wingGeo, palette.hull);
      wing.position.set(side * 0.72, 0.24, 0.1);
      wing.rotation.set(0, side * -0.32, side * 0.35);
      g.add(wing);
    }
  }

  if (safeLevel >= 3) {
    // Counter-tilted orthogonal gyro ring #2
    const gyro2 = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.048, 8, 24), palette.trim);
    gyro2.position.set(0, 0.2, -0.35);
    gyro2.rotation.set(-Math.PI / 3, -Math.PI / 4, 0);
    g.add(gyro2);
  }

  if (safeLevel >= 4) {
    // Twin shoulder-mounted auxiliary micro-turrets
    const podGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.95, 8);
    podGeo.rotateX(Math.PI / 2);
    for (const side of [-0.66, 0.66]) {
      const aux = new THREE.Mesh(podGeo, palette.glow);
      aux.position.set(side, 0.54, -0.45);
      g.add(aux);
    }
  }

  if (safeLevel >= 5) {
    // Levitating crystal crown spires above the chassis
    const crystalCount = Math.min(6, 3 + (safeLevel - 5));
    const crystalGeo = new THREE.OctahedronGeometry(0.15, 0);
    for (let c = 0; c < crystalCount; c++) {
      const a = (c / crystalCount) * Math.PI * 2;
      const crystal = new THREE.Mesh(crystalGeo, palette.glow);
      crystal.position.set(Math.cos(a) * 0.56, 0.88, -0.2 + Math.sin(a) * 0.42);
      g.add(crystal);
    }
  }

  g.scale.setScalar(0.92);
  return g;
}

export function buildWeaponPreviewModel(kind: WeaponVisualKind, overdriveLevel = 0): THREE.Group {
  if (kind === 'overdrive' || overdriveLevel > 0) {
    return buildOverdriveEvolutionModel(Math.max(1, overdriveLevel));
  }

  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.48, 1.35), goldMat);
  g.add(body);
  const fittings = [
    new THREE.BoxGeometry(0.25, 0.46, 0.26).rotateX(-0.24).translate(0, -0.4, 0.28),
    new THREE.BoxGeometry(0.21, 0.1, 0.82).translate(0, 0.27, 0.16),
  ];
  for (const x of [-0.35, 0.35]) {
    for (let z = -0.48; z <= 0.2; z += 0.16) {
      fittings.push(new THREE.BoxGeometry(0.04, 0.24, 0.07).rotateX(0.32).translate(x, 0, z));
    }
  }
  g.add(new THREE.Mesh(mergeParts(fittings), darkMetalMat));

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
  } else if (kind === 'tesla') {
    // T6: Electric induction coil cannon with glowing arc orb
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.16, 1.8, 10), copperMat);
    spire.rotation.x = Math.PI / 2;
    spire.position.set(0, 0.14, -1.0);
    g.add(spire);
    for (let i = 0; i < 3; i++) {
      const coil = new THREE.Mesh(
        new THREE.TorusGeometry(0.34 - i * 0.05, 0.055, 8, 16),
        accentCyanMat,
      );
      coil.position.set(0, 0.14, -0.58 - i * 0.42);
      g.add(coil);
    }
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 12), accentCyanMat);
    orb.position.set(0, 0.14, -1.9);
    g.add(orb);
  } else if (kind === 'plasma') {
    // T7: Twin armored heavy plasma cannons with neon-green energy cores
    const cannonGeo = new THREE.BoxGeometry(0.32, 0.38, 1.65);
    const cellGeo = new THREE.CylinderGeometry(0.11, 0.11, 1.25, 10);
    cellGeo.rotateX(Math.PI / 2);
    for (const side of [-0.36, 0.36]) {
      const cannon = new THREE.Mesh(cannonGeo, darkMetalMat);
      cannon.position.set(side, 0.16, -0.82);
      const cell = new THREE.Mesh(cellGeo, accentGreenMat);
      cell.position.set(side, 0.34, -0.78);
      g.add(cannon, cell);
    }
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.24, 0.45), steelMat);
    bridge.position.set(0, 0.2, -0.2);
    g.add(bridge);
  } else if (kind === 'laser') {
    // T8: Sleek tri-fin orbital beam lance with crimson focusing prisms
    const mainBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 2.2, 10), steelMat);
    mainBarrel.rotation.x = Math.PI / 2;
    mainBarrel.position.set(0, 0.14, -1.15);
    g.add(mainBarrel);

    const beamCore = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 2.3), accentCrimsonMat);
    beamCore.position.set(0, 0.26, -1.18);
    g.add(beamCore);

    const finGeo = new THREE.BoxGeometry(0.65, 0.08, 1.05);
    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(finGeo, darkMetalMat);
      fin.position.set(side * 0.54, 0.12, -0.45);
      fin.rotation.z = side * 0.42;
      g.add(fin);
    }
    const prism = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), accentCrimsonMat);
    prism.position.set(0, 0.16, -2.18);
    g.add(prism);
  } else if (kind === 'nova') {
    // T9: Star-core dreadnought cannon with floating gyro ring & golden delta wings
    const wingGeo = new THREE.BoxGeometry(0.88, 0.1, 1.1);
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(wingGeo, goldMat);
      wing.position.set(side * 0.68, 0.18, -0.15);
      wing.rotation.set(0, side * -0.35, side * 0.28);
      g.add(wing);
    }
    const railGeo = new THREE.BoxGeometry(0.16, 0.26, 1.9);
    for (const side of [-0.34, 0.34]) {
      const rail = new THREE.Mesh(railGeo, darkMetalMat);
      rail.position.set(side, 0.14, -1.0);
      g.add(rail);
    }
    const starCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 1), accentNovaMat);
    starCore.position.set(0, 0.2, -1.25);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.055, 8, 22), accentMagentaMat);
    halo.position.set(0, 0.2, -1.25);
    halo.rotation.set(Math.PI / 3, Math.PI / 5, 0);
    g.add(starCore, halo);
  }

  g.scale.setScalar(0.95);
  return g;
}

const squadBlueMat = new THREE.MeshStandardMaterial({
  color: 0x38bdf8,
  emissive: 0x0284c7,
  emissiveIntensity: 0.45,
  roughness: 0.25,
});

const healCrossMat = new THREE.MeshStandardMaterial({
  color: 0x22c55e,
  emissive: 0x16a34a,
  emissiveIntensity: 0.85,
  roughness: 0.2,
});

const whiteGlossMat = new THREE.MeshStandardMaterial({
  color: 0xf8fafc,
  roughness: 0.2,
  metalness: 0.15,
});

/** Builds rotating 3D preview models for right-lane two-choice crates (weapons, stats, or heal). */
export function buildCratePreviewModel(
  kind: CratePreviewKind,
  overdriveLevel = 0,
  variant?: 'blast' | 'pierce',
): THREE.Group {
  if (kind === 'stat_damage') {
    const g = new THREE.Group();
    // Crossed radiant golden blades + molten power core
    const bladeGeo = new THREE.BoxGeometry(0.18, 1.35, 0.08);
    const bladeA = new THREE.Mesh(bladeGeo, goldMat);
    bladeA.rotation.z = 0.48;
    const bladeB = new THREE.Mesh(bladeGeo, goldMat);
    bladeB.rotation.z = -0.48;
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.34, 0), accentRedMat);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.05, 8, 20), goldMat);
    g.add(bladeA, bladeB, core, ring);
    g.scale.setScalar(0.88);
    return g;
  }

  if (kind === 'stat_firerate') {
    const g = new THREE.Group();
    // Rapid-fire twin energy turbines + glowing speed chevrons
    const ringA = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.065, 8, 20), accentCyanMat);
    const ringB = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.055, 8, 16), goldMat);
    ringB.rotation.x = Math.PI / 2;
    const bolt1 = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.72, 6), accentNovaMat);
    bolt1.position.set(0, 0.22, 0);
    const bolt2 = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.72, 6), accentNovaMat);
    bolt2.rotation.z = Math.PI;
    bolt2.position.set(0, -0.22, 0);
    g.add(ringA, ringB, bolt1, bolt2);
    g.scale.setScalar(0.88);
    return g;
  }

  if (kind === 'stat_pierce') {
    const g = new THREE.Group();
    // Piercing cyan rail-lance arrow threading through two focus rings
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.5, 8), steelMat);
    shaft.rotation.x = Math.PI / 2;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.62, 6), accentCyanMat);
    tip.rotation.x = -Math.PI / 2;
    tip.position.set(0, 0, -0.92);
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.05, 8, 18), accentCyanMat);
    ring1.position.set(0, 0, -0.35);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.05, 8, 18), accentMagentaMat);
    ring2.position.set(0, 0, 0.25);
    g.add(shaft, tip, ring1, ring2);
    g.scale.setScalar(0.92);
    return g;
  }

  if (kind === 'stat_squad') {
    const g = new THREE.Group();
    // Mini 3-soldier reinforcement formation on glowing pedestal disc
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.72, 0.14, 16), accentCyanMat);
    base.position.y = -0.35;
    g.add(base);
    const unitPositions: Array<[number, number, boolean]> = [
      [0, -0.18, true],
      [-0.36, 0.16, false],
      [0.36, 0.16, false],
    ];
    for (const [ux, uz, isCmd] of unitPositions) {
      const mat = isCmd ? goldMat : squadBlueMat;
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.32), mat);
      body.position.set(ux, -0.05, uz);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 10), mat);
      head.position.set(ux, 0.26, uz);
      g.add(body, head);
    }
    g.scale.setScalar(0.95);
    return g;
  }

  if (kind === 'heal_wall') {
    const g = new THREE.Group();
    // Glowing 3D emerald medical cross framed inside a shield ring
    const shield = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.075, 10, 24), whiteGlossMat);
    const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.88, 0.22), healCrossMat);
    const hBar = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.26, 0.22), healCrossMat);
    g.add(shield, vBar, hBar);
    g.scale.setScalar(0.9);
    return g;
  }

  const effectiveOd =
    kind === 'overdrive'
      ? Math.max(1, overdriveLevel + (variant === 'pierce' ? 1 : 0))
      : overdriveLevel;
  const weaponGroup = buildWeaponPreviewModel(kind, effectiveOd);
  weaponGroup.scale.setScalar(0.76);
  return weaponGroup;
}

const previewCache = new Map<string, THREE.Group>();

export function getCachedCratePreviewModel(
  kind: CratePreviewKind,
  overdriveLevel = 0,
  variant?: 'blast' | 'pierce',
): THREE.Group {
  const key = `${kind}:${overdriveLevel}:${variant ?? ''}`;
  let proto = previewCache.get(key);
  if (!proto) {
    proto = buildCratePreviewModel(kind, overdriveLevel, variant);
    previewCache.set(key, proto);
  }
  return proto.clone(true);
}

export function getCratePreviewCacheSize(): number {
  return previewCache.size;
}
