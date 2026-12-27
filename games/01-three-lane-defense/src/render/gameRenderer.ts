import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  classifyBulletVisual, createBulletGeometries, type BulletVisualStyle,
  createEliteVisualFactory, createMobGeometries, createSquadGeometries,
  getSquadWeaponArchetype, mergeParts, type EliteVisual,
} from './unitModels';
import {
  CENTER_LANE_CENTER_X,
  CENTER_LANE_MAX_X,
  CENTER_LANE_MIN_X,
  MAX_RIGHT_CRATES,
  DEFENSE_LINE_Z,
  LEFT_BLOCKER_Z,
  LEFT_LANE_CENTER_X,
  LEFT_LANE_MAX_X,
  LEFT_LANE_MIN_X,
  MAX_BULLETS,
  MAX_ENEMIES,
  MAX_MULTIPLIER_GATES,
  MAX_REINFORCEMENT_TILES,
  MAX_VISUAL_SQUAD_UNITS,
  REINFORCEMENT_TILE_DEPTH,
  RIGHT_LANE_CENTER_X,
  RIGHT_LANE_MAX_X,
  RIGHT_LANE_MIN_X,
  WORLD_CENTER_X,
  WORLD_MAX_X,
  WORLD_MIN_X,
} from '../config/constants';
import { getOverdriveMeta, WEAPONS, type CratePreviewKind } from '../config/weapons';
import type { Enemy, SimEvent, SimState } from '../sim/types';
import {
  createConveyorTexture,
  createCrateTopTexture,
  createGlowDiscTexture,
  createSkyBackdropTexture,
  createContactShadowTexture,
  createDesertTexture,
  createDeckTexture,
  createDynamicLabelCanvas,
  createHazardStripeTexture,
  createRightLaneTexture,
  createRoadTexture,
  drawBlockerFace,
  drawCrateFace,
  drawEliteHpBar,
  getMultiplierGateTexture,
  getReinforcementTileTexture,
  type DynamicLabelCanvas,
} from './textures';
import { getCachedCratePreviewModel } from './weaponModels';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rotX: number;
  rotY: number;
  scale: number;
  age: number;
  maxAge: number;
  color: THREE.Color;
}

interface ShockwaveRing {
  core: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  maxScale: number;
  active: boolean;
}

interface CrateVisual {
  boundCrateId: number | null;
  group: THREE.Group;
  sideMat: THREE.MeshStandardMaterial;
  faceCanvas: DynamicLabelCanvas;
  previewSlot: THREE.Group;
  focusRing: THREE.Mesh;
  focusRingMat: THREE.MeshBasicMaterial;
  kind: CratePreviewKind | null;
  level: number;
  variant?: 'blast' | 'pierce';
  lastHp: number;
  lastMaxHp: number;
  lastTitle: string;
  lastTag: string;
  lastFocused: boolean;
}

interface GateVisual {
  group: THREE.Group;
  curtainMesh: THREE.Mesh;
  curtainMat: THREE.MeshBasicMaterial;
  pillarMat: THREE.MeshStandardMaterial;
  leftPillar: THREE.Mesh;
  rightPillar: THREE.Mesh;
  topBar: THREE.Mesh;
  lastMult: 2 | 3;
}

const BULLET_STYLES = ['slug', 'beam', 'rocket', 'orb'] as const;

// Pack the four unlabelled faces together, retaining BoxGeometry's top/front material slots.
function panelBox(w: number, h: number, d: number): THREE.BoxGeometry {
  const box = new THREE.BoxGeometry(w, h, d);
  const index = box.index!;
  const original = index.array.slice();
  const faces = [0, 1, 3, 5, 2, 4];
  faces.forEach((face, i) => index.array.set(original.subarray(face * 6, face * 6 + 6), i * 6));
  box.clearGroups();
  box.addGroup(0, 24, 0);
  box.addGroup(24, 6, 2);
  box.addGroup(30, 6, 4);
  return box;
}

const MAX_PARTICLES = 240;
const MAX_RINGS = 12;
const MAX_ELITES_POOL = 8;

const BASE_CAM_POS = new THREE.Vector3(WORLD_CENTER_X, 22.8, 29.2);
const BASE_CAM_LOOK = new THREE.Vector3(WORLD_CENTER_X, 0, -2.2);

export class GameRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;

  private rightConveyorTex: THREE.CanvasTexture;
  private conveyorTex: THREE.CanvasTexture;
  private hazardMat: THREE.MeshStandardMaterial;

  // Instanced pools
  private squadBodyInst: THREE.InstancedMesh;
  private squadGeos = createSquadGeometries();
  private lastOverdrive = 0;
  private overdriveColor = 0;
  private squadVisorInst: THREE.InstancedMesh;
  private squadGoldAccInst: THREE.InstancedMesh;
  private squadWeaponInst: THREE.InstancedMesh;
  private muzzleInst: THREE.InstancedMesh;
  private mobShadowInst: THREE.InstancedMesh;
  private mobBodyInst: THREE.InstancedMesh;
  private mobHeadInst: THREE.InstancedMesh;
  private mobEyesInst: THREE.InstancedMesh;
  private mobHeavyInst: THREE.InstancedMesh;
  private mobArmorInst: THREE.InstancedMesh;
  private bulletInst: Record<BulletVisualStyle, THREE.InstancedMesh>;
  private particleInst: THREE.InstancedMesh;

  // Left lane tiles & blocker
  private tilePool: THREE.Mesh[] = [];
  private blockerGroup: THREE.Group;
  private blockerFaceCanvas: DynamicLabelCanvas;
  private blockerLastHp = -1;

  // Center lane multiplier gates pool
  private gatePool: GateVisual[] = [];

  // Right lane two-choice crates + rotating 3D previews
  private cratePool: CrateVisual[];

  // Elites pool (small count, each with billboard HP bar)
  private elitePool: EliteVisual[] = [];

  // Particle & shockwave FX
  private particles: Particle[] = [];
  private rings: ShockwaveRing[] = [];
  private shakeIntensity = 0;

  // Reusable math scratch objects (zero per-frame GC)
  private dummy = new THREE.Object3D();
  private tmpColor = new THREE.Color();
  private tmpVec3 = new THREE.Vector3();
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private rayHit = new THREE.Vector3();

  private elapsedRender = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.scene.background = createSkyBackdropTexture();
    this.scene.fog = new THREE.Fog(0xffd5ac, 46, 92);
    const roomEnv = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(roomEnv).texture;
    this.scene.environmentIntensity = 0.72;
    roomEnv.dispose();
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(46, 9 / 16, 0.5, 130);
    this.camera.position.copy(BASE_CAM_POS);
    this.camera.lookAt(BASE_CAM_LOOK);

    this.setupLights();

    const { conveyorTex, rightConveyorTex, hazardMat } = this.buildEnvironment();
    this.conveyorTex = conveyorTex;
    this.rightConveyorTex = rightConveyorTex;
    this.hazardMat = hazardMat;

    const squadBodyGeo = this.squadGeos.body;
    const squadBodyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.35,
      metalness: 0.15,
    });
    this.squadBodyInst = new THREE.InstancedMesh(squadBodyGeo, squadBodyMat, MAX_VISUAL_SQUAD_UNITS);
    this.squadBodyInst.castShadow = true;
    this.squadBodyInst.receiveShadow = true;
    this.squadBodyInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.squadBodyInst.setColorAt(0, new THREE.Color(0x38bdf8));
    this.squadBodyInst.count = 0;
    this.scene.add(this.squadBodyInst);

    this.squadVisorInst = new THREE.InstancedMesh(this.squadGeos.visor,
      new THREE.MeshStandardMaterial({ color: 0x092c48, metalness: 0.78, roughness: 0.19 }),
      MAX_VISUAL_SQUAD_UNITS);
    this.squadGoldAccInst = new THREE.InstancedMesh(this.squadGeos.goldAcc,
      new THREE.MeshStandardMaterial({ color: 0xffdf62, metalness: 0.6, roughness: 0.26, emissive: 0x814200 }),
      MAX_VISUAL_SQUAD_UNITS);
    this.squadWeaponInst = new THREE.InstancedMesh(this.squadGeos.weapons.rifle,
      new THREE.MeshStandardMaterial({ metalness: 0.54, roughness: 0.28 }), MAX_VISUAL_SQUAD_UNITS);
    this.squadWeaponInst.setColorAt(0, this.tmpColor);
    for (const inst of [this.squadVisorInst, this.squadGoldAccInst, this.squadWeaponInst]) {
      inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.scene.add(inst);
    }

    const muzzleGeo = this.squadGeos.muzzleStar;
    const muzzleMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      depthWrite: false,
    });
    this.muzzleInst = new THREE.InstancedMesh(muzzleGeo, muzzleMat, MAX_VISUAL_SQUAD_UNITS);
    this.muzzleInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.muzzleInst.setColorAt(0, new THREE.Color(0xfef08a));
    this.muzzleInst.count = 0;
    this.scene.add(this.muzzleInst);

    // Mob body, face, mutually exclusive armor and ground contact pools.
    const mobGeos = createMobGeometries();
    const mobBodyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.42,
      metalness: 0.08,
    });
    this.mobBodyInst = new THREE.InstancedMesh(mobGeos.body, mobBodyMat, MAX_ENEMIES);
    this.mobBodyInst.castShadow = false;
    this.mobBodyInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mobBodyInst.setColorAt(0, new THREE.Color(0xef4444));
    this.mobBodyInst.count = 0;
    this.scene.add(this.mobBodyInst);

    const mobHeadMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.38,
      metalness: 0.12,
    });
    this.mobHeadInst = new THREE.InstancedMesh(mobGeos.head, mobHeadMat, MAX_ENEMIES);
    this.mobHeadInst.castShadow = false;
    this.mobHeadInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mobHeadInst.setColorAt(0, new THREE.Color(0x991b1b));
    this.mobHeadInst.count = 0;
    this.scene.add(this.mobHeadInst);

    const mobEyesMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.mobEyesInst = new THREE.InstancedMesh(mobGeos.eyes, mobEyesMat, MAX_ENEMIES);
    this.mobEyesInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mobEyesInst.setColorAt(0, new THREE.Color(0xfde047));
    this.mobEyesInst.count = 0;
    this.scene.add(this.mobEyesInst);

    const mobArmorMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.3,
      metalness: 0.55,
    });
    this.mobArmorInst = new THREE.InstancedMesh(mobGeos.armor, mobArmorMat, MAX_ENEMIES);
    this.mobArmorInst.castShadow = false;
    this.mobArmorInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mobArmorInst.setColorAt(0, new THREE.Color(0x475569));
    this.mobArmorInst.count = 0;
    this.scene.add(this.mobArmorInst);

    this.mobHeavyInst = new THREE.InstancedMesh(mobGeos.heavyShield, mobArmorMat, MAX_ENEMIES);
    this.mobHeavyInst.setColorAt(0, this.tmpColor);
    this.mobHeavyInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.mobHeavyInst);

    this.mobShadowInst = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1.12, 0.86).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        map: createContactShadowTexture(), color: 0x100916, opacity: 0.76,
        transparent: true, depthWrite: false,
      }),
      MAX_ENEMIES,
    );
    this.mobShadowInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mobShadowInst.count = 0;
    this.scene.add(this.mobShadowInst);

    const bulletGeos = createBulletGeometries();
    const bulletMat = new THREE.MeshBasicMaterial({ toneMapped: false });
    const makePool = (style: BulletVisualStyle) => {
      const pool = new THREE.InstancedMesh(bulletGeos[style], bulletMat, MAX_BULLETS);
      pool.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      pool.setColorAt(0, this.tmpColor);
      pool.count = 0;
      this.scene.add(pool);
      return pool;
    };
    this.bulletInst = {
      slug: makePool('slug'), beam: makePool('beam'), rocket: makePool('rocket'), orb: makePool('orb'),
    };

    // 4. Particles InstancedMesh
    const partGeo = new THREE.OctahedronGeometry(0.2);
    const partMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
    this.particleInst = new THREE.InstancedMesh(partGeo, partMat, MAX_PARTICLES);
    this.particleInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleInst.setColorAt(0, new THREE.Color(0xffffff));
    this.particleInst.count = 0;
    this.scene.add(this.particleInst);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rotX: 0,
        rotY: 0,
        scale: 1,
        age: 0,
        maxAge: 0.5,
        color: new THREE.Color(0xffffff),
      });
    }

    // 5. Shockwave rings pool
    const coreGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    const glow = createGlowDiscTexture();
    const ringGeo = new THREE.RingGeometry(0.68, 1.0, 24);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < MAX_RINGS; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      const core = new THREE.Mesh(coreGeo, new THREE.MeshBasicMaterial({
        map: glow, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending,
      }));
      mesh.visible = false;
      mesh.add(core);
      this.scene.add(mesh);
      this.rings.push({ mesh, mat, core, age: 0, maxAge: 0.35, maxScale: 2, active: false });
    }

    // Campaign/endless rewards span +1 to +8, with +1 extra on blocker break.
    for (let value = 1; value <= 9; value++) getReinforcementTileTexture(value);
    getMultiplierGateTexture(3);
    // 6. Left lane tile pool
    const tileGeo = panelBox(2.72, 0.38, REINFORCEMENT_TILE_DEPTH);
    const tileSideMat = new THREE.MeshStandardMaterial({ color: 0x0369a1, roughness: 0.35 });
    for (let i = 0; i < MAX_REINFORCEMENT_TILES; i++) {
      const faceMat = new THREE.MeshStandardMaterial({
        map: getReinforcementTileTexture(1),
        roughness: 0.25,
      });
      const mats = [tileSideMat, tileSideMat, faceMat, tileSideMat, faceMat, tileSideMat];
      const mesh = new THREE.Mesh(tileGeo, mats);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.visible = false;
      this.scene.add(mesh);
      this.tilePool.push(mesh);
    }

    // 7. Left lane blocker
    this.blockerFaceCanvas = createDynamicLabelCanvas(256, 160);
    this.blockerGroup = this.buildLeftBlocker();
    this.blockerGroup.visible = false;
    this.scene.add(this.blockerGroup);

    // 8. Right lane two-choice weapon/stat/heal crates
    const ribs: THREE.BufferGeometry[] = [];
    for (const x of [-0.97, 0.97]) {
      for (const z of [-1.03, 1.03]) {
        ribs.push(new THREE.BoxGeometry(0.13, 1.97, 0.13).translate(x, 0.99, z),
          new THREE.BoxGeometry(0.22, 0.18, 0.22).translate(x, 1.87, z));
      }
    }
    const crateBox = panelBox(2.02, 1.92, 2.15);
    const top = new THREE.MeshStandardMaterial({ map: createCrateTopTexture(), metalness: 0.37, roughness: 0.38 });
    const corners = new THREE.Mesh(mergeParts(ribs), new THREE.MeshStandardMaterial({
      color: 0xb3c2d4, metalness: 0.78, roughness: 0.26,
    }));
    const tray = new THREE.Mesh(new THREE.RingGeometry(0.66, 0.72, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: 0x59e4ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      }));
    tray.position.y = 2.04;
    this.cratePool = Array.from({ length: MAX_RIGHT_CRATES }, () => {
      const visual = this.buildChoiceCrateVisual(crateBox, top);
      visual.group.add(corners.clone(), tray.clone());
      this.scene.add(visual.group, visual.focusRing);
      return visual;
    });

    const makeElite = createEliteVisualFactory();
    for (let i = 0; i < MAX_ELITES_POOL; i++) {
      const ev = makeElite(createDynamicLabelCanvas(256, 72));
      ev.group.visible = false;
      this.scene.add(ev.group);
      this.elitePool.push(ev);
    }

    // 10. Center-lane x2 / x3 Multiplier Gates pool
    for (let i = 0; i < MAX_MULTIPLIER_GATES; i++) {
      const gv = this.buildGateVisual();
      gv.group.visible = false;
      this.scene.add(gv.group);
      this.gatePool.push(gv);
    }

    // A first frame with zero instances would cache an empty bounding sphere.
    for (const child of this.scene.children) {
      if (child instanceof THREE.InstancedMesh) child.frustumCulled = false;
    }
    this.resize();
  }

  public resize(): void {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const w = Math.max(1, parent.clientWidth);
    const h = Math.max(1, parent.clientHeight);
    this.renderer.setSize(w, h, false);

    const aspect = w / h;
    this.camera.aspect = aspect;
    // Adapt vertical FOV so full 3-lane width (with dual right-lane choice slots) stays visible on tall mobile screens
    const requiredTanV = Math.max(
      Math.tan(THREE.MathUtils.degToRad(22.5)),
      0.288 / Math.max(aspect, 0.42),
    );
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(requiredTanV));
    this.camera.updateProjectionMatrix();
  }

  /** Converts client pointer coordinates to world X on the ground plane (y=0). */
  public screenToWorldX(clientX: number, clientY: number): number | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.groundPlane, this.rayHit);
    return hit ? hit.x : null;
  }

  /** Projects a 3D world point to container-relative 2D pixel coords for floating UI text. */
  public worldToScreen(x: number, y: number, z: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    this.tmpVec3.set(x, y, z).project(this.camera);
    return {
      x: (this.tmpVec3.x * 0.5 + 0.5) * rect.width,
      y: (-this.tmpVec3.y * 0.5 + 0.5) * rect.height,
    };
  }

  public getDrawCalls(): number {
    return this.renderer.info.render.calls;
  }

  public consumeEvents(events: SimEvent[]): void {
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'enemy_kill') {
        const burstCount = ev.isElite ? 22 : (ev.value ?? 1) >= 2 ? 9 : 5;
        this.spawnBurst(ev.x, 0.6, ev.z, burstCount, ev.color ?? 0xef4444, ev.isElite ? 9 : 5.8);
        if (ev.isElite) {
          this.spawnRing(ev.x, ev.z, 3.8, 0xfacc15, 0.45);
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.55);
        }
      } else if (ev.type === 'explosion') {
        this.spawnBurst(ev.x, 0.5, ev.z, 10, 0xf97316, 7.5);
        this.spawnRing(ev.x, ev.z, ev.radius ?? 2.0, 0xf97316, 0.28);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.16);
      } else if (ev.type === 'crate_hit') {
        this.spawnBurst(ev.x, 0.9, ev.z, 2, ev.color ?? 0xfbbf24, 4.5);
      } else if (ev.type === 'crate_break') {
        this.spawnBurst(ev.x, 1.0, ev.z, 28, ev.color ?? 0xfacc15, 10);
        this.spawnRing(ev.x, ev.z, 4.2, ev.color ?? 0xfacc15, 0.5);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.48);
      } else if (ev.type === 'crate_dismiss') {
        this.spawnBurst(ev.x, 0.8, ev.z, 10, 0x94a3b8, 5.5);
      } else if (ev.type === 'heal') {
        this.spawnBurst(ev.x, 1.0, ev.z, 24, 0x22c55e, 9.5);
        this.spawnRing(ev.x, ev.z, 4.6, 0x4ade80, 0.55);
        this.spawnRing(CENTER_LANE_CENTER_X, DEFENSE_LINE_Z, 5.2, 0x22c55e, 0.45);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.3);
      } else if (ev.type === 'blocker_hit') {
        this.spawnBurst(ev.x, 0.7, ev.z, 2, 0x38bdf8, 4.0);
      } else if (ev.type === 'blocker_break') {
        this.spawnBurst(ev.x, 0.8, ev.z, 18, 0x38bdf8, 8.5);
        this.spawnRing(ev.x, ev.z, 3.2, 0x38bdf8, 0.4);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.3);
      } else if (ev.type === 'pickup') {
        this.spawnBurst(ev.x, 0.5, ev.z, 6, 0x38bdf8, 5.2);
      } else if (ev.type === 'breach') {
        this.spawnBurst(ev.x, 0.6, ev.z, 10, 0xef4444, 6.5);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.35);
      } else if (ev.type === 'gate_multiply') {
        this.spawnBurst(ev.x, 0.72, ev.z, (ev.value ?? 2) >= 4 ? 7 : 3, ev.color ?? 0x38bdf8, 5.2);
        if ((ev.value ?? 2) >= 4) {
          this.spawnRing(ev.x, ev.z, 2.2, 0xfef08a, 0.28);
        }
      } else if (ev.type === 'elite_wipe') {
        this.spawnBurst(ev.x, 1.2, ev.z, 36, 0xef4444, 12);
        this.spawnRing(ev.x, ev.z, 5.5, 0xef4444, 0.6);
        this.shakeIntensity = 0.85;
      }
    }
  }

  public render(state: SimState, dt: number): void {
    this.elapsedRender += dt;

    // 1. Scroll conveyor belt texture
    this.rightConveyorTex.offset.y = state.rightConveyorOffset * 0.25;
    this.conveyorTex.offset.y = state.conveyorOffset * 0.25;

    // 2. Pulse defense hazard line on breach or elite proximity
    const pulse =
      state.breachFlashTimer > 0
        ? 1
        : state.defenseAlertTimer > 0.1
          ? (Math.sin(this.elapsedRender * 14) * 0.5 + 0.5) * state.defenseAlertTimer
          : 0;
    this.hazardMat.emissive.setRGB(pulse * 0.9, pulse * 0.08, pulse * 0.08);

    // 3. Camera shake
    if (this.shakeIntensity > 0.001) {
      this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.6);
      const sx = (Math.random() - 0.5) * this.shakeIntensity;
      const sy = (Math.random() - 0.5) * this.shakeIntensity * 0.6;
      this.camera.position.set(BASE_CAM_POS.x + sx, BASE_CAM_POS.y + sy, BASE_CAM_POS.z);
    } else {
      this.camera.position.copy(BASE_CAM_POS);
    }
    this.camera.lookAt(BASE_CAM_LOOK);

    this.syncSquad(state);
    this.syncEnemies(state);
    this.syncBullets(state);
    this.syncLeftLane(state);
    this.syncMultiplierGates(state);
    this.syncRightCrate(state);
    this.updateParticles(dt);
    this.updateRings(dt);

    this.renderer.render(this.scene, this.camera);
  }

  private setupLights(): void {
    const hemi = new THREE.HemisphereLight(0xfff7ed, 0x475569, 0.95);
    this.scene.add(hemi);

    const dir = new THREE.DirectionalLight(0xffffff, 1.35);
    dir.position.set(5, 28, 16);
    dir.castShadow = true;
    dir.shadow.mapSize.width = 1536;
    dir.shadow.mapSize.height = 1536;
    dir.shadow.camera.near = 5;
    dir.shadow.camera.far = 75;
    dir.shadow.camera.left = -10;
    dir.shadow.camera.right = 11;
    dir.shadow.camera.top = 22;
    dir.shadow.camera.bottom = -26;
    dir.shadow.bias = -0.001;
    this.scene.add(dir);
  }

  private buildEnvironment(): {
    rightConveyorTex: THREE.CanvasTexture;
    conveyorTex: THREE.CanvasTexture;
    hazardMat: THREE.MeshStandardMaterial;
  } {
    const anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const desertTex = createDesertTexture();
    const roadTex = createRoadTexture();
    const deckTex = createDeckTexture();
    const hazardTex = createHazardStripeTexture();
    const conveyorTex = createConveyorTexture();
    const rightConveyorTex = createRightLaneTexture();
    for (const tex of [desertTex, roadTex, deckTex, hazardTex, conveyorTex, rightConveyorTex]) {
      tex.anisotropy = anisotropy;
    }

    // Outer desert floor
    const desertGeo = new THREE.PlaneGeometry(90, 120);
    desertGeo.rotateX(-Math.PI / 2);
    const desertMat = new THREE.MeshStandardMaterial({ map: desertTex, roughness: 0.95 });
    const desert = new THREE.Mesh(desertGeo, desertMat);
    desert.position.set(0, -0.08, -10);
    desert.receiveShadow = true;
    this.scene.add(desert);

    // Decorative desert rocks along the outside
    const rocks: THREE.BufferGeometry[] = [];
    const ridge: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 18; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const scale = 0.7 + ((i * 37) % 10) * 0.12;
      rocks.push(new THREE.DodecahedronGeometry(0.85)
        .scale(scale * 1.2, scale * 0.7, scale).rotateY(i * 1.1)
        .translate(side * (8.2 + ((i * 19) % 7)), scale * 0.25, -34 + i * 2.8));
      const height = 4 + (i * 7 % 9);
      ridge.push(new THREE.CylinderGeometry(2, 5, height, 6)
        .rotateY(i).translate((i - 8.5) * 4.2, height / 2 - 0.2, -50 - i % 4));
    }
    this.scene.add(
      new THREE.Mesh(mergeParts(rocks), new THREE.MeshStandardMaterial({ color: 0xb47750 })),
      new THREE.Mesh(mergeParts(ridge), new THREE.MeshStandardMaterial({ color: 0x965448, flatShading: true })),
    );

    const trackLength = 54;
    const trackCenterZ = -13;

    // Left Lane (Conveyor)
    const leftW = LEFT_LANE_MAX_X - LEFT_LANE_MIN_X;
    const leftGeo = new THREE.PlaneGeometry(leftW, trackLength);
    leftGeo.rotateX(-Math.PI / 2);
    const leftPlane = new THREE.Mesh(
      leftGeo,
      new THREE.MeshStandardMaterial({ map: conveyorTex, roughness: 0.6 }),
    );
    leftPlane.position.set(LEFT_LANE_CENTER_X, 0.01, trackCenterZ);
    leftPlane.receiveShadow = true;
    this.scene.add(leftPlane);

    // Center Lane (Main Enemy Highway)
    const centerW = CENTER_LANE_MAX_X - CENTER_LANE_MIN_X;
    const centerGeo = new THREE.PlaneGeometry(centerW, trackLength);
    centerGeo.rotateX(-Math.PI / 2);
    const centerPlane = new THREE.Mesh(
      centerGeo,
      new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.82 }),
    );
    centerPlane.position.set(CENTER_LANE_CENTER_X, 0.01, trackCenterZ);
    centerPlane.receiveShadow = true;
    this.scene.add(centerPlane);

    // Right Lane (Weapon Bay)
    const rightW = RIGHT_LANE_MAX_X - RIGHT_LANE_MIN_X;
    const rightGeo = new THREE.PlaneGeometry(rightW, trackLength);
    rightGeo.rotateX(-Math.PI / 2);
    const rightPlane = new THREE.Mesh(
      rightGeo,
      new THREE.MeshStandardMaterial({ map: rightConveyorTex, roughness: 0.65 }),
    );
    rightPlane.position.set(RIGHT_LANE_CENTER_X, 0.01, trackCenterZ);
    rightPlane.receiveShadow = true;
    this.scene.add(rightPlane);

    // Player concrete staging deck behind the defense line
    const totalW = WORLD_MAX_X - WORLD_MIN_X + 0.2;
    const deckGeo = new THREE.PlaneGeometry(totalW, 10.5);
    deckGeo.rotateX(-Math.PI / 2);
    const deckMat = new THREE.MeshStandardMaterial({ map: deckTex, roughness: 0.85 });
    const deck = new THREE.Mesh(deckGeo, deckMat);
    deck.position.set(WORLD_CENTER_X, 0.015, DEFENSE_LINE_Z + 5.2);
    deck.receiveShadow = true;
    this.scene.add(deck);

    // Guardrails dividing the 3 lanes (stopping before the defense line so player moves freely)
    const railMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.4,
      metalness: 0.25,
    });
    const rails: THREE.BufferGeometry[] = [];
    const lights: THREE.BufferGeometry[] = [];
    for (const x of [LEFT_LANE_MIN_X - 0.16, LEFT_LANE_MAX_X, CENTER_LANE_MAX_X, RIGHT_LANE_MAX_X + 0.16]) {
      const end = x < WORLD_MIN_X || x > WORLD_MAX_X ? 18 : DEFENSE_LINE_Z;
      for (const y of [0.14, 0.4]) {
        rails.push(new THREE.BoxGeometry(0.15, 0.12, end + 40).translate(x, y, (end - 40) / 2));
      }
      for (let z = end; z >= -40; z -= 3) {
        rails.push(new THREE.BoxGeometry(0.22, 0.52, 0.26).translate(x, 0.26, z));
        lights.push(new THREE.BoxGeometry(0.18, 0.07, 0.22).translate(x, 0.55, z));
      }
    }
    const steel = new THREE.Mesh(mergeParts(rails), railMat);
    steel.castShadow = steel.receiveShadow = true;
    this.scene.add(steel, new THREE.Mesh(mergeParts(lights),
      new THREE.MeshBasicMaterial({ color: 0xffad32, toneMapped: false })));

    const arch = [new THREE.BoxGeometry(3.8, 0.64, 1.2).translate(0, 4.92, 0)];
    const rift: THREE.BufferGeometry[] = [];
    // A broken, tapering seam between the steel uprights.
    for (let i = 0; i < 12; i++) {
      const y = (i + 0.5) * 0.39;
      const width = 0.28 + 0.52 * Math.sin(y * 0.66);
      rift.push(new THREE.PlaneGeometry(width, 0.56).rotateZ(Math.cos(i * 2) * 0.5)
        .translate(0.18 * Math.sin(i * 1.5), y, -0.5));
    }
    for (const side of [-1, 1]) {
      arch.push(new THREE.BoxGeometry(0.66, 4, 1.2).translate(side * 2.68, 2, 0),
        new THREE.BoxGeometry(0.7, 1.85, 1.2).rotateZ(side * 0.77).translate(side * 2.2, 4.32, 0));
      rift.push(new THREE.BoxGeometry(0.18, 3.4, 0.12).translate(side * 2.68, 2, 0.6));
    }
    const portal = new THREE.Group();
    portal.add(new THREE.Mesh(mergeParts(arch), new THREE.MeshStandardMaterial({
      color: 0x293144, metalness: 0.65, roughness: 0.36,
    })), new THREE.Mesh(mergeParts(rift), new THREE.MeshBasicMaterial({
      color: 0xff421a, toneMapped: false, fog: false,
    })));
    portal.position.set(CENTER_LANE_CENTER_X, 0, -39.5);
    this.scene.add(portal);

    // Yellow-black hazard stripe defense line across all 3 lanes
    const hazardGeo = new THREE.BoxGeometry(totalW, 0.08, 0.82);
    const hazardMat = new THREE.MeshStandardMaterial({
      map: hazardTex,
      roughness: 0.45,
      emissive: new THREE.Color(0x000000),
    });
    const hazard = new THREE.Mesh(hazardGeo, hazardMat);
    hazard.position.set(WORLD_CENTER_X, 0.04, DEFENSE_LINE_Z);
    hazard.receiveShadow = true;
    this.scene.add(hazard);

    return { conveyorTex, rightConveyorTex, hazardMat };
  }

  private buildLeftBlocker(): THREE.Group {
    const g = new THREE.Group();
    const sideMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.35 });
    const faceMat = new THREE.MeshStandardMaterial({
      map: this.blockerFaceCanvas.texture,
      roughness: 0.25,
    });
    const mesh = new THREE.Mesh(panelBox(2.96, 1.35, 1.15), [
      sideMat,
      sideMat,
      new THREE.MeshStandardMaterial({ color: 0x8aa1bd, metalness: 0.74, roughness: 0.33 }),
      sideMat,
      faceMat,
      sideMat,
    ]);
    mesh.position.y = 0.68;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const pillars: THREE.BufferGeometry[] = [];
    for (const x of [-1.43, 1.43]) {
      pillars.push(new THREE.BoxGeometry(0.21, 1.59, 1.26).translate(x, 0.8, 0),
        new THREE.BoxGeometry(0.32, 0.26, 1.38).translate(x, 0.15, 0));
    }
    g.add(mesh, new THREE.Mesh(mergeParts(pillars), mesh.material[2]));
    g.position.set(LEFT_LANE_CENTER_X, 0, LEFT_BLOCKER_Z);
    return g;
  }

  private buildChoiceCrateVisual(geometry: THREE.BoxGeometry, top: THREE.MeshStandardMaterial): CrateVisual {
    const g = new THREE.Group();
    const faceCanvas = createDynamicLabelCanvas(256, 256);
    const sideMat = new THREE.MeshStandardMaterial({
      color: 0x1e1b4b,
      roughness: 0.35,
      metalness: 0.3,
    });
    const faceMat = new THREE.MeshStandardMaterial({
      map: faceCanvas.texture,
      roughness: 0.25,
    });
    const box = new THREE.Mesh(geometry, [
      sideMat,
      sideMat,
      top,
      sideMat,
      faceMat,
      sideMat,
    ]);
    box.position.y = 0.98;
    box.castShadow = true;
    box.receiveShadow = true;
    g.add(box);

    const previewSlot = new THREE.Group();
    previewSlot.position.set(0, 2.72, 0);
    g.add(previewSlot);
    g.visible = false;

    // Glowing floor target-lock ring so player always knows which choice crate is targeted
    const ringGeo = new THREE.RingGeometry(1.18, 1.44, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const focusRingMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const focusRing = new THREE.Mesh(ringGeo, focusRingMat);
    focusRing.visible = false;

    return {
      boundCrateId: null,
      group: g,
      sideMat,
      faceCanvas,
      previewSlot,
      focusRing,
      focusRingMat,
      kind: null,
      level: 0,
      lastHp: -1,
      lastMaxHp: -1,
      lastTitle: '',
      lastTag: '',
      lastFocused: false,
    };
  }

  private buildGateVisual(): GateVisual {
    const group = new THREE.Group();

    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0369a1,
      emissiveIntensity: 0.75,
      roughness: 0.25,
      metalness: 0.55,
    });
    const pillarGeo = new THREE.BoxGeometry(0.22, 1.95, 0.3);
    const leftPillar = new THREE.Mesh(pillarGeo, pillarMat);
    leftPillar.position.set(-1.05, 0.98, 0);
    const rightPillar = new THREE.Mesh(pillarGeo, pillarMat);
    rightPillar.position.set(1.05, 0.98, 0);

    const topBar = new THREE.Mesh(new THREE.BoxGeometry(2.34, 0.2, 0.28), pillarMat);
    topBar.position.set(0, 1.96, 0);

    const curtainMat = new THREE.MeshBasicMaterial({
      map: getMultiplierGateTexture(2),
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const curtainMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 1.65), curtainMat);
    curtainMesh.position.set(0, 0.96, 0);

    group.add(leftPillar, rightPillar, topBar, curtainMesh);
    return {
      group,
      curtainMesh,
      curtainMat,
      pillarMat,
      leftPillar,
      rightPillar,
      topBar,
      lastMult: 2,
    };
  }

  private syncSquad(state: SimState): void {
    const slots = state.squadSlots;
    const glow = state.upgradeGlowTimer > 0 ? Math.sin(this.elapsedRender * 28) * 0.5 + 0.5 : 0;

    const kind = getSquadWeaponArchetype(state.weaponTier, state.overdriveLevel);
    this.squadWeaponInst.geometry = this.squadGeos.weapons[kind];
    if (this.lastOverdrive !== state.overdriveLevel) {
      this.lastOverdrive = state.overdriveLevel;
      if (this.lastOverdrive > 0) this.overdriveColor = getOverdriveMeta(this.lastOverdrive).color;
    }
    const accent = state.overdriveLevel > 0 ? this.overdriveColor : WEAPONS[state.weaponTier].bulletColor;
    this.squadBodyInst.count = this.squadVisorInst.count = this.squadWeaponInst.count = slots.length;
    let goldCount = 0;
    let muzzleCount = 0;
    const tilt = state.playerTilt * 0.45;
    const formationScale = Math.max(0.57, 1 - (slots.length - 1) * 0.036);
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const scale = slot.isGold ? Math.max(0.91, formationScale * 1.22) : formationScale;
      const pitch = slot.recoil * 0.2;
      this.dummy.position.set(slot.x, 0, slot.z + pitch * 0.4);
      this.dummy.rotation.set(pitch * 0.32, 0, tilt);
      this.dummy.scale.setScalar(scale);
      this.dummy.updateMatrix();
      this.squadBodyInst.setMatrixAt(i, this.dummy.matrix);
      this.squadVisorInst.setMatrixAt(i, this.dummy.matrix);
      if (slot.isGold) this.squadGoldAccInst.setMatrixAt(goldCount++, this.dummy.matrix);
      this.tmpColor.setHex(glow > 0.35 ? 0xfef08a : slot.isGold ? 0xf59e0b : 0x199cf5);
      this.squadBodyInst.setColorAt(i, this.tmpColor);

      this.dummy.position.set(slot.x + (0.26 - tilt * 0.56) * scale, 0.59 * scale, slot.z - 0.16 * scale + pitch * 0.7);
      this.dummy.rotation.set(pitch, 0, tilt);
      this.dummy.updateMatrix();
      this.squadWeaponInst.setMatrixAt(i, this.dummy.matrix);
      this.tmpColor.setHex(kind === 'rifle' ? 0x243549 : accent);
      this.squadWeaponInst.setColorAt(i, this.tmpColor);

      if (slot.recoil > 0.72 && state.phase === 'playing' && !state.paused) {
        const flashScale = (0.55 + (slot.recoil - 0.72) * 3.2) * scale;
        this.dummy.position.set(0, 0, -0.84).applyMatrix4(this.dummy.matrix);
        this.dummy.rotation.set(-0.55, 0, this.elapsedRender * 25 + i);
        this.dummy.scale.set(flashScale, flashScale, flashScale * 1.45);
        this.dummy.updateMatrix();
        this.muzzleInst.setMatrixAt(muzzleCount, this.dummy.matrix);
        this.tmpColor.setHex(state.weaponTier >= 3 ? accent : 0xfef08a);
        this.muzzleInst.setColorAt(muzzleCount++, this.tmpColor);
      }
    }
    this.squadGoldAccInst.count = goldCount;
    this.muzzleInst.count = muzzleCount;
    this.squadBodyInst.instanceMatrix.needsUpdate = true;
    this.squadVisorInst.instanceMatrix.needsUpdate = true;
    this.squadGoldAccInst.instanceMatrix.needsUpdate = true;
    this.squadWeaponInst.instanceMatrix.needsUpdate = true;
    this.muzzleInst.instanceMatrix.needsUpdate = true;
    this.squadBodyInst.instanceColor!.needsUpdate = true;
    this.squadWeaponInst.instanceColor!.needsUpdate = true;
    this.muzzleInst.instanceColor!.needsUpdate = true;
  }

  private syncEnemies(state: SimState): void {
    let mobCount = 0;
    let armorCount = 0;
    let eliteCount = 0;
    let heavyCount = 0;

    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (e.kind !== 'mob') {
        if (eliteCount < this.elitePool.length) this.syncElite(this.elitePool[eliteCount++], e);
        continue;
      }

      if (mobCount >= MAX_ENEMIES) continue;
      const tier = e.mobTier ?? 0;
      const isHeavy = Boolean(e.isHeavy);
      const bob = Math.abs(Math.sin(e.wobblePhase)) * (isHeavy ? 0.08 : 0.12);
      const tilt = Math.sin(e.wobblePhase) * (isHeavy ? 0.09 : 0.14);
      const hitSquash = e.hitFlash > 0 ? 1.16 : 1.0;
      const baseScale = (1.0 + tier * 0.065) * (isHeavy ? 1.24 : 1.0);
      const sx = baseScale * hitSquash * (isHeavy ? 1.06 : 1.0);
      const sy = baseScale / hitSquash;
      const sz = baseScale * hitSquash;

      this.dummy.position.set(e.x, bob, e.z);
      this.dummy.rotation.set(0, 0, tilt);
      this.dummy.scale.set(sx, sy, sz);
      this.dummy.updateMatrix();

      this.mobBodyInst.setMatrixAt(mobCount, this.dummy.matrix);
      this.mobHeadInst.setMatrixAt(mobCount, this.dummy.matrix);
      this.mobEyesInst.setMatrixAt(mobCount, this.dummy.matrix);

      // Damaged visual feedback: wounded multi-HP mobs heat up toward bright fiery red-orange
      const hpRatio = e.hp / Math.max(1, e.maxHp);
      const woundHeat = hpRatio < 0.85 ? (0.85 - hpRatio) * 0.45 : 0;

      if (e.hitFlash > 0) {
        this.tmpColor.setHex(0xffffff);
        this.mobBodyInst.setColorAt(mobCount, this.tmpColor);
        this.mobHeadInst.setColorAt(mobCount, this.tmpColor);
        this.mobEyesInst.setColorAt(mobCount, this.tmpColor);
      } else {
        const shade = (e.id % 3) * 0.04;
        // Body color evolves by wave tier (Crimson -> Deep Ruby -> Dark Violet-Red -> Obsidian)
        if (tier === 0) {
          this.tmpColor.setRGB(Math.min(1, 0.9 - shade + woundHeat), 0.15 + woundHeat * 0.4, 0.16);
        } else if (tier === 1) {
          this.tmpColor.setRGB(Math.min(1, 0.78 - shade + woundHeat), 0.1 + woundHeat * 0.35, 0.22);
        } else if (tier === 2) {
          this.tmpColor.setRGB(Math.min(1, 0.56 - shade + woundHeat), 0.11 + woundHeat * 0.3, 0.42);
        } else {
          this.tmpColor.setRGB(Math.min(1, 0.34 + woundHeat * 0.9), 0.09 + woundHeat * 0.28, 0.28);
        }
        this.mobBodyInst.setColorAt(mobCount, this.tmpColor);

        // Darker contrasted helmet/head
        if (isHeavy) {
          this.tmpColor.setHex(tier >= 3 ? 0x1e1b4b : 0x334155);
        } else if (tier >= 3) {
          this.tmpColor.setHex(0x1f1635);
        } else if (tier === 2) {
          this.tmpColor.setHex(0x4c1d95);
        } else {
          this.tmpColor.setHex(0x7f1d1d);
        }
        this.mobHeadInst.setColorAt(mobCount, this.tmpColor);

        // Fierce glowing eyes
        const eyeHex = isHeavy
          ? 0xfef08a
          : tier >= 3
            ? 0xf97316
            : tier === 2
              ? 0x38bdf8
              : 0xfde047;
        this.tmpColor.setHex(eyeHex);
        this.mobEyesInst.setColorAt(mobCount, this.tmpColor);
      }

      if (isHeavy || tier >= 1) {
        const pool = isHeavy ? this.mobHeavyInst : this.mobArmorInst;
        const index = isHeavy ? heavyCount++ : armorCount++;
        pool.setMatrixAt(index, this.dummy.matrix);
        if (e.hitFlash > 0) {
          this.tmpColor.setHex(0xffffff);
        } else if (isHeavy) {
          this.tmpColor.setHex(tier >= 3 ? 0xf59e0b : 0xd97706);
        } else if (tier === 1) {
          this.tmpColor.setHex(0x475569);
        } else if (tier === 2) {
          this.tmpColor.setHex(0x64748b);
        } else {
          this.tmpColor.setHex(0x312e81);
        }
        pool.setColorAt(index, this.tmpColor);
      }

      this.dummy.position.set(e.x, 0.025, e.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(sx, 1, sz);
      this.dummy.updateMatrix();
      this.mobShadowInst.setMatrixAt(mobCount, this.dummy.matrix);
      mobCount++;
    }

    this.mobShadowInst.count = mobCount;
    this.mobShadowInst.instanceMatrix.needsUpdate = true;
    this.mobBodyInst.count = mobCount;
    this.mobBodyInst.instanceMatrix.needsUpdate = true;
    if (this.mobBodyInst.instanceColor) this.mobBodyInst.instanceColor.needsUpdate = true;

    this.mobHeadInst.count = mobCount;
    this.mobHeadInst.instanceMatrix.needsUpdate = true;
    if (this.mobHeadInst.instanceColor) this.mobHeadInst.instanceColor.needsUpdate = true;

    this.mobEyesInst.count = mobCount;
    this.mobEyesInst.instanceMatrix.needsUpdate = true;
    if (this.mobEyesInst.instanceColor) this.mobEyesInst.instanceColor.needsUpdate = true;

    this.mobArmorInst.count = armorCount;
    this.mobArmorInst.instanceMatrix.needsUpdate = true;
    if (this.mobArmorInst.instanceColor) this.mobArmorInst.instanceColor.needsUpdate = true;

    this.mobHeavyInst.count = heavyCount;
    this.mobHeavyInst.instanceMatrix.needsUpdate = true;
    this.mobHeavyInst.instanceColor!.needsUpdate = true;
    for (let i = eliteCount; i < this.elitePool.length; i++) this.elitePool[i].group.visible = false;
  }

  private syncElite(vis: EliteVisual, e: Enemy): void {
    vis.group.visible = true;
    const isBoss = e.kind === 'boss';
    const baseScale = isBoss ? 1.38 : 0.98;
    const stride = Math.sin(e.wobblePhase);
    const stomp = Math.abs(stride) * 0.085;
    vis.group.position.set(e.x, stomp, e.z);
    vis.group.scale.setScalar(baseScale);
    vis.leftLegPivot.rotation.x = stride * 0.49;
    vis.rightLegPivot.rotation.x = -stride * 0.49;
    vis.leftArmPivot.rotation.x = -0.22 - stride * 0.4;
    vis.rightArmPivot.rotation.x = -0.22 + stride * 0.4;
    vis.bossExtras.visible = vis.bossAuraMesh.visible = isBoss;
    vis.hpSprite.position.y = isBoss ? 3.86 : 3.16;
    if (isBoss) {
      vis.bossExtras.rotation.y = stride * 0.09;
      vis.bossAuraMesh.position.y = (0.05 - stomp) / baseScale;
      vis.bossAuraMesh.rotation.y = this.elapsedRender * 1.3;
      vis.bossAuraMesh.scale.set(1.12, 1, 0.88);
      vis.bossAuraMat.opacity = 0.8 + 0.2 * Math.sin(this.elapsedRender * 5);
    }
    vis.coreMat.emissiveIntensity = e.hp <= e.maxHp * 0.35 ? 2.5 + 2 * Math.sin(this.elapsedRender * 16) : 0.9;

    if (e.hitFlash > 0) {
      vis.bodyMat.color.setHex(0xffffff);
      vis.bodyMat.emissive.setHex(0x666666);
    } else {
      const hpRatio = e.hp / Math.max(1, e.maxHp);
      vis.bodyMat.color.setHex(isBoss ? 0xf97316 : 0xfacc15);
      if (hpRatio <= 0.35) {
        // Low-HP enrage crimson pulse
        const rage = 0.25 + 0.55 * (Math.sin(this.elapsedRender * 16) * 0.5 + 0.5);
        vis.bodyMat.emissive.setRGB(rage, rage * 0.14, 0.04);
      } else {
        vis.bodyMat.emissive.setHex(0x000000);
      }
    }

    const hpInt = Math.ceil(e.hp);
    if (hpInt !== vis.lastHpDrawn || isBoss !== vis.lastIsBoss) {
      vis.lastHpDrawn = hpInt;
      vis.lastIsBoss = isBoss;
      drawEliteHpBar(vis.hpCanvas, e.hp, e.maxHp, isBoss);
    }
  }

  private syncBullets(state: SimState): void {
    const count = Math.min(state.bullets.length, MAX_BULLETS);
    for (const style of BULLET_STYLES) this.bulletInst[style].count = 0;

    for (let i = 0; i < count; i++) {
      const b = state.bullets[i];
      const yaw = Math.atan2(b.vx, b.vz);
      this.dummy.position.set(b.x, 0.56, b.z);
      this.dummy.rotation.set(0, yaw, 0);
      const style = classifyBulletVisual(b);
      const pool = this.bulletInst[style];
      if (style === 'orb') this.dummy.scale.setScalar(b.radius * 3.4);
      else this.dummy.scale.set(b.radius * 2, b.radius * 1.6, b.length);
      this.dummy.updateMatrix();
      pool.setMatrixAt(pool.count, this.dummy.matrix);
      this.tmpColor.setHex(b.color);
      pool.setColorAt(pool.count++, this.tmpColor);
    }
    for (const style of BULLET_STYLES) {
      const pool = this.bulletInst[style];
      if (!pool.count) continue;
      pool.instanceMatrix.needsUpdate = true;
      pool.instanceColor!.needsUpdate = true;
    }
  }

  private syncLeftLane(state: SimState): void {
    const tiles = state.reinforcementTiles;
    for (let i = 0; i < this.tilePool.length; i++) {
      const mesh = this.tilePool[i];
      const tile = tiles[i];
      if (!tile) {
        mesh.visible = false;
        continue;
      }
      mesh.visible = true;
      mesh.position.set(tile.x, 0.22, tile.z);
      const tex = getReinforcementTileTexture(tile.value);
      const mats = mesh.material as THREE.MeshStandardMaterial[];
      if (mats[2].map !== tex) {
        mats[2].map = tex;
        mats[4].map = tex;
      }
    }

    const b = state.leftBlocker;
    this.blockerGroup.visible = b.active;
    if (b.active) {
      const shakeX = b.shake > 0 ? Math.sin(this.elapsedRender * 65) * b.shake * 0.18 : 0;
      this.blockerGroup.position.set(b.x + shakeX, 0, b.z);
      if (b.hp !== this.blockerLastHp) {
        this.blockerLastHp = b.hp;
        drawBlockerFace(this.blockerFaceCanvas, b.hp, b.maxHp);
      }
    } else {
      this.blockerLastHp = -1;
    }
  }

  private syncMultiplierGates(state: SimState): void {
    const gates = state.multiplierGates;
    for (let i = 0; i < this.gatePool.length; i++) {
      const vis = this.gatePool[i];
      const gate = gates[i];
      if (!gate) {
        vis.group.visible = false;
        continue;
      }
      vis.group.visible = true;

      if (vis.lastMult !== gate.multiplier) {
        vis.lastMult = gate.multiplier;
        vis.curtainMat.map = getMultiplierGateTexture(gate.multiplier);
        vis.curtainMat.needsUpdate = true;
      }

      const isGold = gate.multiplier === 3;
      const pulse = gate.pulseTimer > 0 ? gate.pulseTimer / 0.22 : 0;
      // Gentle blink warning in final 1.6s before gate rotates out
      const expiringBlink =
        gate.remainingTime < 1.6 ? 0.55 + 0.45 * Math.sin(this.elapsedRender * 22) : 1.0;
      const spawnAge = gate.maxTime - gate.remainingTime;
      const popScale = spawnAge < 0.22 ? 0.45 + (spawnAge / 0.22) * 0.55 : 1.0;

      vis.group.position.set(gate.x, 0, gate.z);
      vis.group.scale.set(
        (gate.halfW / 1.05) * (1 + pulse * 0.06) * popScale,
        (1 + pulse * 0.08) * popScale,
        1,
      );

      vis.pillarMat.color.setHex(pulse > 0.25 ? 0xffffff : isGold ? 0xf59e0b : 0x0ea5e9);
      vis.pillarMat.emissive.setHex(isGold ? 0xd97706 : 0x0284c7);
      vis.pillarMat.emissiveIntensity = 0.7 + pulse * 1.4;
      vis.curtainMat.opacity = Math.min(1, (0.82 + pulse * 0.18) * expiringBlink);
    }
  }

  private syncRightCrate(state: SimState): void {
    for (const vis of this.cratePool) {
      if (vis.boundCrateId === null) continue;
      let present = false;
      for (const crate of state.crates) {
        if (crate.id === vis.boundCrateId) {
          present = true;
          break;
        }
      }
      if (!present) {
        vis.boundCrateId = null;
        vis.group.visible = vis.focusRing.visible = false;
      }
    }
    for (const crate of state.crates) {
      let vis: CrateVisual | undefined;
      for (const candidate of this.cratePool) {
        if (candidate.boundCrateId === crate.id) {
          vis = candidate;
          break;
        }
        if (!vis && candidate.boundCrateId === null) vis = candidate;
      }
      if (!vis) throw new Error('Crate visual pool exhausted');
      vis.boundCrateId = crate.id;
      vis.group.visible = true;
      vis.focusRing.position.set(crate.x, 0.14, crate.z);
      const isFocused = state.activeCrateId === crate.id && crate.dropY <= 0.6;
      const i = crate.id;
      const shakeX = crate.shake > 0 ? Math.sin(this.elapsedRender * 70 + i * 2) * crate.shake * 0.18 : 0;
      const focusBoost = isFocused ? 1.04 : 1.0;
      const squash = crate.hitFlash > 0 ? 1.05 : 1.0;

      vis.group.position.set(crate.x + shakeX, crate.dropY, crate.z);
      vis.group.scale.set(squash * focusBoost, (1 / squash) * focusBoost, squash * focusBoost);

      // Tint crate sides cleanly by category
      const sideHex =
        crate.rewardKind === 'heal'
          ? 0x064e3b
          : crate.rewardKind === 'stat'
            ? 0x78350f
            : crate.isOverdrive
              ? 0x713f12
              : 0x1e1b4b;
      vis.sideMat.color.setHex(sideHex);

      // Focus ring pulse under whichever choice crate the player is locked onto
      vis.focusRing.visible = isFocused;
      if (isFocused) {
        const ringPulse = 1 + Math.sin(this.elapsedRender * 12) * 0.06;
        vis.focusRing.scale.setScalar(ringPulse);
        vis.focusRingMat.color.setHex(crate.accentColor);
      }

      // Rotate 3D preview model floating above crate
      vis.previewSlot.rotation.y = this.elapsedRender * 2.1 + i * 1.1;
      vis.previewSlot.position.y = 2.72 + Math.sin(this.elapsedRender * 4.2 + i * 1.4) * 0.14;

      const changed = vis.kind !== crate.visualKind || vis.level !== crate.overdriveLevel
        || vis.variant !== crate.overdriveVariant;
      if (changed) {
        vis.kind = crate.visualKind;
        vis.level = crate.overdriveLevel;
        vis.variant = crate.overdriveVariant;
        vis.previewSlot.clear();
        vis.previewSlot.add(getCachedCratePreviewModel(vis.kind, vis.level, vis.variant));
      }

      const hpInt = Math.ceil(crate.hp);
      if (changed || hpInt !== vis.lastHp || crate.maxHp !== vis.lastMaxHp || isFocused !== vis.lastFocused
        || crate.title !== vis.lastTitle || crate.tag !== vis.lastTag) {
        vis.lastHp = hpInt;
        vis.lastMaxHp = crate.maxHp;
        vis.lastTitle = crate.title;
        vis.lastTag = crate.tag;
        vis.lastFocused = isFocused;
        drawCrateFace(
          vis.faceCanvas,
          crate.hp,
          crate.maxHp,
          crate.tag,
          crate.title,
          crate.rewardKind,
          crate.isOverdrive,
          isFocused,
        );
      }
    }
  }

  private spawnBurst(x: number, y: number, z: number, count: number, colorHex: number, speed: number): void {
    let spawned = 0;
    for (let i = 0; i < this.particles.length && spawned < count; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.x = x;
      p.y = y;
      p.z = z;
      const angle = Math.random() * Math.PI * 2;
      const horiz = (0.35 + Math.random() * 0.65) * speed;
      p.vx = Math.cos(angle) * horiz;
      p.vz = Math.sin(angle) * horiz;
      p.vy = 2.8 + Math.random() * speed * 0.7;
      p.rotX = Math.random() * 6;
      p.rotY = Math.random() * 6;
      p.scale = 0.65 + Math.random() * 0.85;
      p.age = 0;
      p.maxAge = 0.35 + Math.random() * 0.3;
      p.color.setHex(colorHex);
      spawned++;
    }
  }

  private spawnRing(x: number, z: number, maxScale: number, colorHex: number, maxAge: number): void {
    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i];
      if (r.active) continue;
      r.active = true;
      r.age = 0;
      r.maxAge = maxAge;
      r.maxScale = maxScale;
      r.mat.color.setHex(colorHex);
      r.mat.opacity = 0.9;
      r.core.material.color.copy(r.mat.color).multiplyScalar(2.4);
      r.core.material.opacity = 1;
      r.mesh.position.set(x, 0.16, z);
      r.mesh.scale.setScalar(0.2);
      r.mesh.visible = true;
      return;
    }
  }

  private updateParticles(dt: number): void {
    let activeCount = 0;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        continue;
      }

      p.vy -= 22 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.12) {
        p.y = 0.12;
        p.vy *= -0.45;
        p.vx *= 0.75;
        p.vz *= 0.75;
      }
      p.rotX += dt * 9;
      p.rotY += dt * 7;

      const s = p.scale * (1 - p.age / p.maxAge);
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(p.rotX, p.rotY, 0);
      this.dummy.scale.setScalar(Math.max(0.01, s));
      this.dummy.updateMatrix();
      this.particleInst.setMatrixAt(activeCount, this.dummy.matrix);
      this.particleInst.setColorAt(activeCount, p.color);
      activeCount++;
    }

    this.particleInst.count = activeCount;
    this.particleInst.instanceMatrix.needsUpdate = true;
    if (this.particleInst.instanceColor) this.particleInst.instanceColor.needsUpdate = true;
  }

  private updateRings(dt: number): void {
    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i];
      if (!r.active) continue;
      r.age += dt;
      if (r.age >= r.maxAge) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const t = r.age / r.maxAge;
      const eased = 1 - Math.pow(1 - t, 3);
      r.mesh.scale.setScalar(0.2 + eased * r.maxScale);
      r.mat.opacity = (1 - t) * 0.85;
      r.core.material.opacity = (1 - t) ** 2;
    }
  }
}
