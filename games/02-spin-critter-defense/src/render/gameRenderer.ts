import { BENCH_Y, getPetTierSpec, VIEWBOX_HEIGHT, VIEWBOX_WIDTH } from '../config/constants.ts';
import type { GameEvent, GameState, LevelConfig, Pet, Point } from '../sim/types.ts';
import {
  buildCarrotCastle,
  buildEnemyGraphic,
  buildPetGraphic,
  buildResourceGraphic,
  buildSawtoothSpikes,
  buildSharedDefs,
  INK,
  svgEl,
} from './sprites.ts';

interface PetNode {
  root: SVGGElement;
  blades: SVGGElement;
  body: SVGGElement;
  tier: number;
  variant: Pet['variant'];
}

interface EnemyNode {
  root: SVGGElement;
  graphic: SVGGElement;
  hpFill: SVGRectElement;
  freezeRing: SVGCircleElement;
  radius: number;
}

interface ResourceNode {
  root: SVGGElement;
  hpGroup: SVGGElement;
  hpFill: SVGRectElement;
  crack1?: SVGPathElement;
  crack2?: SVGPathElement;
}

interface FloatingFx {
  el: SVGGElement;
  age: number;
  duration: number;
  x: number;
  y: number;
  vy: number;
}

interface RingFx {
  el: SVGCircleElement;
  age: number;
  duration: number;
  maxRadius: number;
}

export interface DragState {
  petId: number;
  petTier: number;
  petVariant: Pet['variant'];
  pointerPos: Point;
  hoverSlotId: number | null;
}

const THEME_PALETTE = {
  cedar: {
    bg: '#c7e89e',
    bgAccent: '#b4db87',
    pathOuter: '#8d6e4c',
    pathInner: '#f4dfb8',
    pathDash: '#d5b581',
    beltOuter: '#5b3a24',
    beltInner: '#a76f45',
    beltSlat: '#eab97f',
    slotFill: '#fef9e7',
    slotStroke: '#8d6e4c',
  },
  caramel: {
    bg: '#f7ddb0',
    bgAccent: '#ecc98e',
    pathOuter: '#6e3f23',
    pathInner: '#d99a5b',
    pathDash: '#f4ce97',
    beltOuter: '#4c2614',
    beltInner: '#9e5028',
    beltSlat: '#fbbf24',
    slotFill: '#fffbeb',
    slotStroke: '#92400e',
  },
  frost: {
    bg: '#cdeefb',
    bgAccent: '#b4e1f7',
    pathOuter: '#3b5c7d',
    pathInner: '#98c1dc',
    pathDash: '#dff4ff',
    beltOuter: '#273b5c',
    beltInner: '#4c71a1',
    beltSlat: '#7dd3fc',
    slotFill: '#f0f9ff',
    slotStroke: '#3b82f6',
  },
} as const;

function pointsToPathD(points: Point[]): string {
  return points.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
}

export class GameRenderer {
  private readonly svg: SVGSVGElement;
  private level: LevelConfig | null = null;

  private readonly staticLayer: SVGGElement;
  private readonly slotLayer: SVGGElement;
  private readonly resourceLayer: SVGGElement;
  private readonly enemyLayer: SVGGElement;
  private readonly petLayer: SVGGElement;
  private readonly dragLayer: SVGGElement;
  private readonly fxLayer: SVGGElement;
  private readonly overlayLayer: SVGGElement;

  private beltSlatPaths: SVGPathElement[] = [];
  private spikeBlades: SVGGElement[] = [];
  private castleGroup: SVGGElement | null = null;
  private castleShake = 0;

  private slotCircles: SVGCircleElement[] = [];
  private slotHighlightRings: SVGCircleElement[] = [];
  private benchEmptyHint: SVGTextElement | null = null;

  private readonly petPool = new Map<number, PetNode>();
  private readonly enemyPool = new Map<number, EnemyNode>();
  private readonly resourcePool = new Map<number, ResourceNode>();

  // Drag & meteor preview nodes (reused, never recreated per frame)
  private readonly dragRangeCircle: SVGCircleElement;
  private readonly dragGhostGroup: SVGGElement;
  private dragGhostSignature = '';

  private readonly meteorAimGroup: SVGGElement;
  private readonly meteorAimCircle: SVGCircleElement;
  private readonly freezeOverlay: SVGRectElement;
  private readonly beltStopBadge: SVGGElement;

  private floatingFx: FloatingFx[] = [];
  private ringFx: RingFx[] = [];
  private beltAnimOffset = 0;
  private spikeAngle = 0;

  constructor(svg: SVGSVGElement) {
    this.svg = svg;
    this.svg.setAttribute('viewBox', `0 0 ${VIEWBOX_WIDTH} ${VIEWBOX_HEIGHT}`);
    this.svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    this.svg.innerHTML = '';

    this.svg.appendChild(buildSharedDefs());

    this.staticLayer = svgEl('g', { id: 'layer-static' });
    this.slotLayer = svgEl('g', { id: 'layer-slots' });
    this.resourceLayer = svgEl('g', { id: 'layer-resources' });
    this.enemyLayer = svgEl('g', { id: 'layer-enemies' });
    this.petLayer = svgEl('g', { id: 'layer-pets' });
    this.dragLayer = svgEl('g', { id: 'layer-drag', 'pointer-events': 'none' });
    this.fxLayer = svgEl('g', { id: 'layer-fx', 'pointer-events': 'none' });
    this.overlayLayer = svgEl('g', { id: 'layer-status', 'pointer-events': 'none' });

    this.svg.append(
      this.staticLayer,
      this.slotLayer,
      this.resourceLayer,
      this.enemyLayer,
      this.petLayer,
      this.dragLayer,
      this.fxLayer,
      this.overlayLayer,
    );

    // Pre-built reusable drag preview elements
    this.dragRangeCircle = svgEl('circle', {
      cx: 0,
      cy: 0,
      r: 76,
      fill: 'rgba(56, 189, 248, 0.14)',
      stroke: '#0284c7',
      'stroke-width': 2.5,
      'stroke-dasharray': '7 5',
      display: 'none',
    });
    this.dragGhostGroup = svgEl('g', { opacity: 0.85, display: 'none' });
    this.dragLayer.append(this.dragRangeCircle, this.dragGhostGroup);

    // Pre-built meteor aiming reticle
    this.meteorAimCircle = svgEl('circle', {
      cx: 0,
      cy: 0,
      r: 120,
      fill: 'rgba(239, 68, 68, 0.18)',
      stroke: '#ef4444',
      'stroke-width': 3,
      'stroke-dasharray': '10 6',
    });
    const crosshair = svgEl('path', {
      d: 'M -18 0 L 18 0 M 0 -18 L 0 18',
      stroke: '#fef08a',
      'stroke-width': 3,
      'stroke-linecap': 'round',
    });
    this.meteorAimGroup = svgEl('g', { display: 'none' }, [this.meteorAimCircle, crosshair]);
    this.dragLayer.appendChild(this.meteorAimGroup);

    // Status overlays
    this.freezeOverlay = svgEl('rect', {
      x: 0,
      y: 0,
      width: VIEWBOX_WIDTH,
      height: 722,
      fill: 'rgba(125, 211, 252, 0.16)',
      stroke: '#38bdf8',
      'stroke-width': 8,
      display: 'none',
    });
    this.beltStopBadge = svgEl('g', { transform: 'translate(300, 36)', display: 'none' }, [
      svgEl('rect', { x: -72, y: -15, width: 144, height: 30, rx: 15, fill: '#f59e0b', stroke: INK, 'stroke-width': 2.4 }),
      (() => {
        const t = svgEl('text', {
          x: 0,
          y: 5,
          'text-anchor': 'middle',
          fill: INK,
          'font-size': 13,
          'font-weight': 800,
        });
        t.textContent = '⛔ 输送带急停中';
        return t;
      })(),
    ]);
    this.overlayLayer.append(this.freezeOverlay, this.beltStopBadge);
  }

  public loadLevel(level: LevelConfig): void {
    this.level = level;
    this.clearDynamicPools();
    this.buildStaticMap(level);
  }

  private clearDynamicPools(): void {
    for (const node of this.petPool.values()) node.root.remove();
    this.petPool.clear();
    for (const node of this.enemyPool.values()) node.root.remove();
    this.enemyPool.clear();
    for (const node of this.resourcePool.values()) node.root.remove();
    this.resourcePool.clear();
    for (const fx of this.floatingFx) fx.el.remove();
    this.floatingFx = [];
    for (const fx of this.ringFx) fx.el.remove();
    this.ringFx = [];
    this.castleShake = 0;
  }

  /**
   * Static terrain, tracks, decorative props, deployment pads, castle, spikes, and bench frame
   * are constructed ONCE per level load (zero per-frame rebuild).
   */
  private buildStaticMap(level: LevelConfig): void {
    const pal = THEME_PALETTE[level.theme];
    this.staticLayer.innerHTML = '';
    this.slotLayer.innerHTML = '';
    this.beltSlatPaths = [];
    this.spikeBlades = [];
    this.slotCircles = [];
    this.slotHighlightRings = [];

    // 1. Playfield background
    this.staticLayer.appendChild(
      svgEl('rect', { x: 0, y: 0, width: VIEWBOX_WIDTH, height: 724, fill: pal.bg }),
    );

    // Subtle hand-drawn turf patches
    const patches: [number, number, number][] = [
      [68, 52, 26],
      [538, 60, 22],
      [56, 360, 20],
      [548, 560, 26],
      [110, 660, 28],
      [300, 44, 18],
    ];
    for (const [cx, cy, r] of patches) {
      this.staticLayer.appendChild(
        svgEl('circle', { cx, cy, r, fill: pal.bgAccent, opacity: 0.7 }),
      );
    }

    // Theme corner decorations (pines / biscuits / frost crystals)
    this.buildThemeDecor(level.theme);

    // 2. Conveyor belts (drawn underneath enemy overpass on Level 2)
    for (const belt of level.belts) {
      const d = pointsToPathD(belt);
      this.staticLayer.appendChild(
        svgEl('path', {
          d,
          fill: 'none',
          stroke: INK,
          'stroke-width': 38,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
      );
      this.staticLayer.appendChild(
        svgEl('path', {
          d,
          fill: 'none',
          stroke: pal.beltOuter,
          'stroke-width': 32,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
      );
      this.staticLayer.appendChild(
        svgEl('path', {
          d,
          fill: 'none',
          stroke: pal.beltInner,
          'stroke-width': 24,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
      );
      const slats = svgEl('path', {
        d,
        fill: 'none',
        stroke: pal.beltSlat,
        'stroke-width': 16,
        'stroke-dasharray': '7 15',
        'stroke-linecap': 'butt',
        'stroke-linejoin': 'round',
      });
      this.staticLayer.appendChild(slats);
      this.beltSlatPaths.push(slats);

      // Belt dispenser hatch at start
      const start = belt[0];
      this.staticLayer.appendChild(
        svgEl('circle', { cx: start.x, cy: start.y, r: 19, fill: '#334155', stroke: INK, 'stroke-width': 2.8 }),
      );
      this.staticLayer.appendChild(
        svgEl('circle', { cx: start.x, cy: start.y, r: 10, fill: '#38bdf8', stroke: INK, 'stroke-width': 2 }),
      );

      // Spinning sawtooth spikes at belt end
      const end = belt[belt.length - 1];
      const spike = buildSawtoothSpikes(end.x, end.y);
      this.staticLayer.appendChild(spike.root);
      this.spikeBlades.push(spike.blade);
    }

    // 3. Enemy path
    const enemyD = pointsToPathD(level.enemyPath);
    this.staticLayer.appendChild(
      svgEl('path', {
        d: enemyD,
        fill: 'none',
        stroke: INK,
        'stroke-width': 44,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
    );
    this.staticLayer.appendChild(
      svgEl('path', {
        d: enemyD,
        fill: 'none',
        stroke: pal.pathOuter,
        'stroke-width': 38,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
    );
    this.staticLayer.appendChild(
      svgEl('path', {
        d: enemyD,
        fill: 'none',
        stroke: pal.pathInner,
        'stroke-width': 30,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
    );
    this.staticLayer.appendChild(
      svgEl('path', {
        d: enemyD,
        fill: 'none',
        stroke: pal.pathDash,
        'stroke-width': 4,
        'stroke-dasharray': '10 14',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
    );

    // Enemy spawn portal
    const spawnPt = level.enemyPath[0];
    this.staticLayer.appendChild(
      svgEl('circle', { cx: spawnPt.x, cy: spawnPt.y, r: 22, fill: '#7e22ce', stroke: INK, 'stroke-width': 3 }),
    );
    this.staticLayer.appendChild(
      svgEl('circle', { cx: spawnPt.x, cy: spawnPt.y, r: 12, fill: '#e879f9', stroke: INK, 'stroke-width': 2 }),
    );

    // Carrot Castle at end of enemy path
    const endPt = level.enemyPath[level.enemyPath.length - 1];
    this.castleGroup = buildCarrotCastle(endPt.x, endPt.y);
    this.staticLayer.appendChild(this.castleGroup);

    // 4. Deployment slot pads (pre-created once)
    level.slots.forEach((slot, idx) => {
      const group = svgEl('g', { transform: `translate(${slot.x}, ${slot.y})`, 'data-slot-id': idx });
      const base = svgEl('circle', {
        cx: 0,
        cy: 0,
        r: 26,
        fill: pal.slotFill,
        stroke: pal.slotStroke,
        'stroke-width': 3,
        'stroke-dasharray': '6 4',
      });
      const inner = svgEl('circle', {
        cx: 0,
        cy: 0,
        r: 18,
        fill: 'rgba(255,255,255,0.55)',
      });
      const plus = svgEl('path', {
        d: 'M -6 0 L 6 0 M 0 -6 L 0 6',
        stroke: pal.slotStroke,
        'stroke-width': 2.2,
        'stroke-linecap': 'round',
        opacity: 0.45,
      });
      const highlight = svgEl('circle', {
        cx: 0,
        cy: 0,
        r: 32,
        fill: 'none',
        stroke: 'transparent',
        'stroke-width': 4,
        'stroke-dasharray': '8 4',
      });
      group.append(base, inner, plus, highlight);
      this.slotLayer.appendChild(group);
      this.slotCircles.push(base);
      this.slotHighlightRings.push(highlight);
    });

    // 5. Hand-drawn Wooden Bench Bar (待命栏) inside SVG at y=724..840
    this.staticLayer.appendChild(
      svgEl('rect', {
        x: 0,
        y: 724,
        width: VIEWBOX_WIDTH,
        height: VIEWBOX_HEIGHT - 724,
        fill: '#5c3d28',
      }),
    );
    this.staticLayer.appendChild(
      svgEl('line', { x1: 0, y1: 724, x2: VIEWBOX_WIDTH, y2: 724, stroke: INK, 'stroke-width': 4 }),
    );
    this.staticLayer.appendChild(
      svgEl('rect', {
        x: 16,
        y: 740,
        width: VIEWBOX_WIDTH - 32,
        height: 84,
        rx: 18,
        fill: '#8a5a3b',
        stroke: INK,
        'stroke-width': 3,
      }),
    );
    const benchLabel = svgEl('text', {
      x: 34,
      y: 757,
      fill: '#fef3c7',
      'font-size': 12,
      'font-weight': 800,
    });
    benchLabel.textContent = '待命栏 · 满场蛋落此，拖到场上换位或合成';
    this.staticLayer.appendChild(benchLabel);

    this.benchEmptyHint = svgEl('text', {
      x: VIEWBOX_WIDTH / 2,
      y: 794,
      'text-anchor': 'middle',
      fill: 'rgba(254, 243, 199, 0.55)',
      'font-size': 14,
      'font-weight': 700,
    });
    this.benchEmptyHint.textContent = '暂无待命宠物（拖拽场上同阶宠物即可合成升阶！）';
    this.staticLayer.appendChild(this.benchEmptyHint);
  }

  private buildThemeDecor(theme: LevelConfig['theme']): void {
    if (theme === 'cedar') {
      const trees: [number, number][] = [
        [44, 185],
        [554, 285],
        [50, 610],
        [555, 650],
      ];
      for (const [x, y] of trees) {
        const tree = svgEl('g', { transform: `translate(${x}, ${y})` }, [
          svgEl('rect', { x: -4, y: 12, width: 8, height: 12, fill: '#78350f', stroke: INK, 'stroke-width': 2 }),
          svgEl('polygon', { points: '0,-24 18,8 -18,8', fill: '#15803d', stroke: INK, 'stroke-width': 2.5, 'stroke-linejoin': 'round' }),
          svgEl('polygon', { points: '0,-28 13,-4 -13,-4', fill: '#22c55e', stroke: INK, 'stroke-width': 2.3, 'stroke-linejoin': 'round' }),
          svgEl('polygon', { points: '0,-28 6,-16 -6,-16', fill: '#f8fafc' }),
        ]);
        this.staticLayer.appendChild(tree);
      }
    } else if (theme === 'caramel') {
      const sweets: [number, number][] = [
        [52, 625],
        [545, 645],
        [545, 76],
      ];
      for (const [x, y] of sweets) {
        const biscuit = svgEl('g', { transform: `translate(${x}, ${y})` }, [
          svgEl('rect', { x: -16, y: -16, width: 32, height: 32, rx: 7, fill: '#d97706', stroke: INK, 'stroke-width': 2.5 }),
          svgEl('circle', { cx: -6, cy: -6, r: 2.2, fill: '#78350f' }),
          svgEl('circle', { cx: 6, cy: -6, r: 2.2, fill: '#78350f' }),
          svgEl('circle', { cx: -6, cy: 6, r: 2.2, fill: '#78350f' }),
          svgEl('circle', { cx: 6, cy: 6, r: 2.2, fill: '#78350f' }),
        ]);
        this.staticLayer.appendChild(biscuit);
      }
    } else {
      const shards: [number, number][] = [
        [300, 360],
        [34, 676],
        [566, 66],
      ];
      for (const [x, y] of shards) {
        const shard = svgEl('g', { transform: `translate(${x}, ${y})`, opacity: 0.7 }, [
          svgEl('polygon', { points: '0,-16 10,0 0,16 -10,0', fill: '#e0f2fe', stroke: '#0284c7', 'stroke-width': 2 }),
        ]);
        this.staticLayer.appendChild(shard);
      }
    }
  }

  public getBenchSpacing(totalBench: number): number {
    const count = Math.max(1, totalBench);
    return Math.min(68, (VIEWBOX_WIDTH - 96) / count);
  }

  public getBenchScale(totalBench: number): number {
    const spacing = this.getBenchSpacing(totalBench);
    return Math.max(0.45, Math.min(0.86, spacing / 52));
  }

  public getBenchPetPosition(benchIndex: number, totalBench: number): Point {
    const count = Math.max(1, totalBench);
    const spacing = this.getBenchSpacing(count);
    const startX = VIEWBOX_WIDTH / 2 - ((count - 1) * spacing) / 2;
    return { x: startX + benchIndex * spacing, y: BENCH_Y + 6 };
  }

  public screenToWorld(clientX: number, clientY: number): Point | null {
    const ctm = this.svg.getScreenCTM();
    if (!ctm) return null;
    const pt = this.svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const transformed = pt.matrixTransform(ctm.inverse());
    return { x: transformed.x, y: transformed.y };
  }

  public findSlotAt(world: Point, snapRadius = 46): number | null {
    if (!this.level) return null;
    let bestIdx: number | null = null;
    let bestDist = snapRadius;
    for (let i = 0; i < this.level.slots.length; i += 1) {
      const s = this.level.slots[i];
      const d = Math.hypot(world.x - s.x, world.y - s.y);
      if (d <= bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  public findPetAt(state: Readonly<GameState>, world: Point, hitRadius = 36): Pet | null {
    if (!this.level) return null;

    // Pick strictly nearest board pet within hitRadius
    let bestBoardPet: Pet | null = null;
    let bestBoardDist = hitRadius;
    for (const pet of state.pets) {
      if (pet.slotId !== null) {
        const pos = this.level.slots[pet.slotId];
        const d = Math.hypot(world.x - pos.x, world.y - pos.y);
        if (d <= bestBoardDist) {
          bestBoardDist = d;
          bestBoardPet = pet;
        }
      }
    }
    if (bestBoardPet) return bestBoardPet;

    // Pick strictly nearest bench pet within adaptive bench hit radius
    const benchPets = state.pets.filter((p) => p.slotId === null);
    if (benchPets.length === 0) return null;

    const spacing = this.getBenchSpacing(benchPets.length);
    const benchHitRadius = Math.max(16, Math.min(hitRadius, Math.max(spacing * 0.65, 22)));
    let bestBenchPet: Pet | null = null;
    let bestBenchDist = benchHitRadius;
    for (let i = 0; i < benchPets.length; i += 1) {
      const pos = this.getBenchPetPosition(i, benchPets.length);
      const d = Math.hypot(world.x - pos.x, world.y - pos.y);
      if (d <= bestBenchDist) {
        bestBenchDist = d;
        bestBenchPet = benchPets[i];
      }
    }
    return bestBenchPet;
  }

  public ingestEvents(events: GameEvent[]): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'bladeHit':
          this.spawnRing(ev.x, ev.y, 16, '#fef08a', 0.16);
          break;
        case 'enemyKilled':
          this.spawnFloatingText(ev.x, ev.y - 12, `+${ev.reward}💎`, '#38bdf8', 0.75);
          this.spawnRing(ev.x, ev.y, 28, '#f8fafc', 0.25);
          break;
        case 'crystalBroken':
          this.spawnFloatingText(ev.x, ev.y - 12, `+${ev.amount}💎`, '#7dd3fc', 0.9);
          this.spawnRing(ev.x, ev.y, 34, '#38bdf8', 0.3);
          break;
        case 'eggHatched':
          this.spawnFloatingText(ev.x, ev.y - 14, ev.slotId === null ? '待命+1!' : '孵出葱猫!', '#4ade80', 1.0);
          this.spawnRing(ev.x, ev.y, 38, '#fef08a', 0.35);
          break;
        case 'resourceDestroyed':
          this.spawnRing(ev.x, ev.y, 26, '#ef4444', 0.28);
          break;
        case 'petMerged':
          this.spawnFloatingText(ev.x, ev.y - 26, `合成 T${ev.tier}!`, '#fbbf24', 1.0);
          this.spawnRing(ev.x, ev.y, 58, '#fbbf24', 0.42);
          break;
        case 'evolutionResolved': {
          const msg =
            ev.outcome === 'mutation_success'
              ? '🔥 陨炎暴龙降临!'
              : ev.outcome === 'safe'
                ? '🌿 翡翠巨灵觉醒!'
                : `降阶 T${ev.tier} +${ev.refund}💎`;
          const color =
            ev.outcome === 'mutation_success'
              ? '#fb923c'
              : ev.outcome === 'safe'
                ? '#34d399'
                : '#facc15';
          this.spawnFloatingText(ev.x, ev.y - 30, msg, color, 1.35);
          this.spawnRing(ev.x, ev.y, 82, color, 0.55);
          break;
        }
        case 'skillCast':
          if (ev.skill === 'meteor' && ev.x !== undefined && ev.y !== undefined) {
            this.spawnRing(ev.x, ev.y, ev.radius ?? 120, '#f97316', 0.5);
            this.spawnFloatingText(ev.x, ev.y - 16, `☄ 轰击 ×${ev.hits ?? 0}`, '#fde047', 1.0);
          }
          break;
        case 'baseHit':
          this.castleShake = 0.35;
          this.spawnFloatingText(ev.x, ev.y - 26, `-${ev.damage} ❤`, '#ef4444', 0.95);
          break;
        case 'bossSpawned':
          this.spawnFloatingText(VIEWBOX_WIDTH / 2, 120, `⚠ BOSS: ${ev.name}`, '#f87171', 2.0);
          break;
      }
    }
  }

  private spawnFloatingText(x: number, y: number, text: string, color: string, duration: number): void {
    const g = svgEl('g', { transform: `translate(${x}, ${y})` });
    const t = svgEl('text', {
      x: 0,
      y: 0,
      'text-anchor': 'middle',
      fill: color,
      stroke: INK,
      'stroke-width': 3.5,
      'paint-order': 'stroke',
      'font-size': 15,
      'font-weight': 900,
      'font-family': 'system-ui, sans-serif',
    });
    t.textContent = text;
    g.appendChild(t);
    this.fxLayer.appendChild(g);
    this.floatingFx.push({ el: g, age: 0, duration, x, y, vy: -36 });
  }

  private spawnRing(x: number, y: number, maxRadius: number, color: string, duration: number): void {
    const c = svgEl('circle', {
      cx: x,
      cy: y,
      r: 8,
      fill: 'none',
      stroke: color,
      'stroke-width': 4,
      opacity: 0.95,
    });
    this.fxLayer.appendChild(c);
    this.ringFx.push({ el: c, age: 0, duration, maxRadius });
  }

  public render(
    state: Readonly<GameState>,
    frameDt: number,
    drag: DragState | null,
    meteorAim: Point | null,
  ): void {
    if (!this.level) return;

    // 1. Animate belt slats & sawtooth spikes (frozen when paused / evolving / beltStop)
    const beltsMoving = state.phase === 'running' && state.activeEffects.beltStopRemaining <= 0;
    if (beltsMoving) {
      this.beltAnimOffset = (this.beltAnimOffset - this.level.beltSpeed * frameDt) % 22;
      this.spikeAngle = (this.spikeAngle + 240 * frameDt) % 360;
      for (const path of this.beltSlatPaths) {
        path.setAttribute('stroke-dashoffset', this.beltAnimOffset.toFixed(1));
      }
      for (const blade of this.spikeBlades) {
        blade.setAttribute('transform', `rotate(${this.spikeAngle.toFixed(1)})`);
      }
    }

    // Castle damage shake
    if (this.castleGroup) {
      const endPt = this.level.enemyPath[this.level.enemyPath.length - 1];
      if (this.castleShake > 0) {
        this.castleShake = Math.max(0, this.castleShake - frameDt);
        const jitterX = Math.sin(this.castleShake * 55) * 5;
        this.castleGroup.setAttribute('transform', `translate(${(endPt.x + jitterX).toFixed(1)}, ${endPt.y})`);
      } else {
        this.castleGroup.setAttribute('transform', `translate(${endPt.x}, ${endPt.y})`);
      }
    }

    // Status overlays
    this.freezeOverlay.setAttribute('display', state.activeEffects.freezeRemaining > 0 ? 'inline' : 'none');
    this.beltStopBadge.setAttribute('display', state.activeEffects.beltStopRemaining > 0 ? 'inline' : 'none');

    // 2. Sync pooled resources
    this.syncResources(state);

    // 3. Sync pooled enemies
    this.syncEnemies(state);

    // 4. Sync pooled pets (board + bench)
    this.syncPets(state, drag);

    // 5. Slot highlights & drag ghost preview
    this.syncDragAndAim(state, drag, meteorAim);

    // 6. Step transient visual FX
    this.stepFx(frameDt);
  }

  private syncResources(state: Readonly<GameState>): void {
    const aliveIds = new Set<number>();
    for (const res of state.resources) {
      aliveIds.add(res.id);
      let node = this.resourcePool.get(res.id);
      if (!node) {
        const root = svgEl('g');
        const built = buildResourceGraphic(res.kind, res.radius);
        const hpGroup = svgEl('g', { transform: `translate(0, ${-res.radius - 10})` });
        hpGroup.appendChild(svgEl('rect', { x: -16, y: 0, width: 32, height: 5, rx: 2.5, fill: '#1e293b', stroke: INK, 'stroke-width': 1.2 }));
        const hpFill = svgEl('rect', { x: -15, y: 1, width: 30, height: 3, rx: 1.5, fill: res.kind === 'egg' ? '#4ade80' : '#38bdf8' });
        hpGroup.appendChild(hpFill);
        root.append(built.root, hpGroup);
        this.resourceLayer.appendChild(root);
        node = { root, hpGroup, hpFill, crack1: built.crack1, crack2: built.crack2 };
        this.resourcePool.set(res.id, node);
      }

      const ratio = Math.max(0, res.hp / res.maxHp);
      node.root.setAttribute('transform', `translate(${res.x.toFixed(1)}, ${res.y.toFixed(1)})`);
      node.root.setAttribute('opacity', res.hitFlash > 0 ? '0.72' : '1');
      node.hpGroup.setAttribute('display', ratio < 0.99 ? 'inline' : 'none');
      node.hpFill.setAttribute('width', (30 * ratio).toFixed(1));

      if (node.crack1) node.crack1.setAttribute('opacity', ratio <= 0.72 ? '1' : '0');
      if (node.crack2) node.crack2.setAttribute('opacity', ratio <= 0.42 ? '1' : '0');
    }

    for (const [id, node] of this.resourcePool) {
      if (!aliveIds.has(id)) {
        node.root.remove();
        this.resourcePool.delete(id);
      }
    }
  }

  private syncEnemies(state: Readonly<GameState>): void {
    const aliveIds = new Set<number>();
    const isFrozen = state.activeEffects.freezeRemaining > 0;

    for (const enemy of state.enemies) {
      aliveIds.add(enemy.id);
      let node = this.enemyPool.get(enemy.id);
      if (!node) {
        const root = svgEl('g');
        const graphic = buildEnemyGraphic(enemy.kind, state.levelId);
        const barW = enemy.kind === 'boss' ? 58 : enemy.kind === 'elite' ? 40 : 30;
        const hpBg = svgEl('rect', {
          x: -barW / 2,
          y: -enemy.radius - 13,
          width: barW,
          height: enemy.kind === 'boss' ? 7 : 5,
          rx: 3,
          fill: '#1e293b',
          stroke: INK,
          'stroke-width': 1.2,
        });
        const hpFill = svgEl('rect', {
          x: -barW / 2 + 1,
          y: -enemy.radius - 12,
          width: barW - 2,
          height: enemy.kind === 'boss' ? 5 : 3,
          rx: 2,
          fill: enemy.kind === 'boss' ? '#f43f5e' : '#ef4444',
        });
        const freezeRing = svgEl('circle', {
          cx: 0,
          cy: 0,
          r: enemy.radius + 4,
          fill: 'rgba(125, 211, 252, 0.35)',
          stroke: '#38bdf8',
          'stroke-width': 2.5,
          display: 'none',
        });
        root.append(graphic, freezeRing, hpBg, hpFill);
        this.enemyLayer.appendChild(root);
        node = { root, graphic, hpFill, freezeRing, radius: barW - 2 };
        this.enemyPool.set(enemy.id, node);
      }

      const ratio = Math.max(0, enemy.hp / enemy.maxHp);
      node.root.setAttribute('transform', `translate(${enemy.x.toFixed(1)}, ${enemy.y.toFixed(1)})`);
      node.graphic.setAttribute('opacity', enemy.hitFlash > 0 ? '0.68' : '1');
      node.hpFill.setAttribute('width', (node.radius * ratio).toFixed(1));
      node.freezeRing.setAttribute('display', isFrozen ? 'inline' : 'none');
    }

    for (const [id, node] of this.enemyPool) {
      if (!aliveIds.has(id)) {
        node.root.remove();
        this.enemyPool.delete(id);
      }
    }
  }

  private syncPets(state: Readonly<GameState>, drag: DragState | null): void {
    if (!this.level) return;
    const aliveIds = new Set<number>();
    const benchPets = state.pets.filter((p) => p.slotId === null);
    const benchIndexById = new Map<number, number>();
    benchPets.forEach((p, idx) => benchIndexById.set(p.id, idx));

    if (this.benchEmptyHint) {
      this.benchEmptyHint.setAttribute('display', benchPets.length === 0 ? 'inline' : 'none');
    }

    for (const pet of state.pets) {
      aliveIds.add(pet.id);
      let node = this.petPool.get(pet.id);

      // Rebuild node graphic ONLY when pet is newly created OR changed tier/variant
      if (!node || node.tier !== pet.tier || node.variant !== pet.variant) {
        if (node) node.root.remove();
        const root = svgEl('g', { style: 'cursor: grab;' });
        const built = buildPetGraphic(pet.tier, pet.variant);
        root.append(built.blades, built.body);
        this.petLayer.appendChild(root);
        node = {
          root,
          blades: built.blades,
          body: built.body,
          tier: pet.tier,
          variant: pet.variant,
        };
        this.petPool.set(pet.id, node);
      }

      const isDragged = drag !== null && drag.petId === pet.id;
      node.root.setAttribute('opacity', isDragged ? '0.32' : '1');

      if (pet.slotId !== null) {
        const slot = this.level.slots[pet.slotId];
        node.root.setAttribute('transform', `translate(${slot.x}, ${slot.y})`);
        node.blades.setAttribute('display', 'inline');
        const deg = (pet.angle * 180) / Math.PI;
        node.blades.setAttribute('transform', `rotate(${deg.toFixed(1)})`);
      } else {
        const idx = benchIndexById.get(pet.id) ?? 0;
        const pos = this.getBenchPetPosition(idx, benchPets.length);
        const scale = this.getBenchScale(benchPets.length).toFixed(2);
        node.root.setAttribute('transform', `translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}) scale(${scale})`);
        node.blades.setAttribute('display', 'none');
      }
    }

    for (const [id, node] of this.petPool) {
      if (!aliveIds.has(id)) {
        node.root.remove();
        this.petPool.delete(id);
      }
    }
  }

  private syncDragAndAim(state: Readonly<GameState>, drag: DragState | null, meteorAim: Point | null): void {
    if (!this.level) return;

    if (drag) {
      const petBySlot = new Map<number, Pet>();
      for (const p of state.pets) {
        if (p.slotId !== null) petBySlot.set(p.slotId, p);
      }

      for (let i = 0; i < this.level.slots.length; i += 1) {
        const ring = this.slotHighlightRings[i];
        const occupant = petBySlot.get(i);
        const isHovered = drag.hoverSlotId === i;

        if (occupant && occupant.id === drag.petId) {
          ring.setAttribute('stroke', 'transparent');
          ring.removeAttribute('filter');
        } else if (occupant && occupant.tier === drag.petTier) {
          // Same-tier merge target -> bright golden highlight!
          ring.setAttribute('stroke', drag.petTier >= 4 ? '#f97316' : '#fbbf24');
          ring.setAttribute('stroke-width', isHovered ? '6' : '4.5');
          ring.setAttribute('filter', 'url(#gold-glow)');
        } else if (!occupant) {
          ring.setAttribute('stroke', isHovered ? '#10b981' : 'rgba(16, 185, 129, 0.55)');
          ring.setAttribute('stroke-width', isHovered ? '5' : '3');
          ring.removeAttribute('filter');
        } else {
          // Different tier swap target
          ring.setAttribute('stroke', isHovered ? '#38bdf8' : 'rgba(56, 189, 248, 0.45)');
          ring.setAttribute('stroke-width', isHovered ? '5' : '2.8');
          ring.removeAttribute('filter');
        }
      }

      const previewPos =
        drag.hoverSlotId !== null ? this.level.slots[drag.hoverSlotId] : drag.pointerPos;
      const spec = getPetTierSpec(drag.petTier, drag.petVariant);
      this.dragRangeCircle.setAttribute('display', 'inline');
      this.dragRangeCircle.setAttribute('cx', previewPos.x.toFixed(1));
      this.dragRangeCircle.setAttribute('cy', previewPos.y.toFixed(1));
      this.dragRangeCircle.setAttribute('r', String(spec.orbitRadius));

      const sig = `${drag.petTier}:${drag.petVariant}`;
      if (this.dragGhostSignature !== sig) {
        this.dragGhostSignature = sig;
        this.dragGhostGroup.innerHTML = '';
        const built = buildPetGraphic(drag.petTier, drag.petVariant);
        this.dragGhostGroup.appendChild(built.body);
      }
      this.dragGhostGroup.setAttribute('display', 'inline');
      this.dragGhostGroup.setAttribute(
        'transform',
        `translate(${drag.pointerPos.x.toFixed(1)}, ${drag.pointerPos.y.toFixed(1)}) scale(1.08)`,
      );
    } else {
      for (const ring of this.slotHighlightRings) {
        ring.setAttribute('stroke', 'transparent');
        ring.removeAttribute('filter');
      }
      this.dragRangeCircle.setAttribute('display', 'none');
      this.dragGhostGroup.setAttribute('display', 'none');
    }

    if (meteorAim) {
      this.meteorAimGroup.setAttribute('display', 'inline');
      this.meteorAimGroup.setAttribute(
        'transform',
        `translate(${meteorAim.x.toFixed(1)}, ${meteorAim.y.toFixed(1)})`,
      );
    } else {
      this.meteorAimGroup.setAttribute('display', 'none');
    }
  }

  private stepFx(dt: number): void {
    const nextFloat: FloatingFx[] = [];
    for (const fx of this.floatingFx) {
      fx.age += dt;
      if (fx.age >= fx.duration) {
        fx.el.remove();
        continue;
      }
      fx.y += fx.vy * dt;
      const progress = fx.age / fx.duration;
      fx.el.setAttribute('transform', `translate(${fx.x.toFixed(1)}, ${fx.y.toFixed(1)})`);
      fx.el.setAttribute('opacity', (1 - progress * progress).toFixed(2));
      nextFloat.push(fx);
    }
    this.floatingFx = nextFloat;

    const nextRings: RingFx[] = [];
    for (const fx of this.ringFx) {
      fx.age += dt;
      if (fx.age >= fx.duration) {
        fx.el.remove();
        continue;
      }
      const p = fx.age / fx.duration;
      const r = 8 + (fx.maxRadius - 8) * (1 - Math.pow(1 - p, 2));
      fx.el.setAttribute('r', r.toFixed(1));
      fx.el.setAttribute('opacity', (1 - p).toFixed(2));
      nextRings.push(fx);
    }
    this.ringFx = nextRings;
  }
}
