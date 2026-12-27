import {
  BENCH_Y,
  BLADE_INNER_RADIUS,
  ELITE_REVIVE_TICKS,
  getPetEffectiveStats,
  MAP_HEIGHT,
  MAX_PET_TIER,
  SHAMAN_BIND_DURATION_TICKS,
  SKILL_SPECS,
  VIEWBOX_HEIGHT,
  VIEWBOX_WIDTH,
} from '../config/constants.ts';
import type {
  Elevation,
  Enemy,
  GameEvent,
  GameState,
  LevelConfig,
  PathWaypoint,
  Pet,
  PetEgg,
  PetVariant,
  PlateauConfig,
  Point,
  RouteId,
} from '../sim/types.ts';
import {
  createAssetAtlas,
  getEnemyAssetKey,
  getMapAssetKey,
  getPetAssetKey,
  type AssetAtlas,
} from './assetLoader.ts';

export interface DragState {
  petId: number;
  petTier: number;
  petVariant: PetVariant;
  pointerPos: Point;
  hoverSlotId: number | null;
}

interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  stroke: string;
  size: number;
  age: number;
  ttl: number;
  isCrit: boolean;
}

interface BurstEffect {
  kind:
    | 'meteor'
    | 'knockback'
    | 'merge'
    | 'eggHatch'
    | 'eggMiss'
    | 'critSpark'
    | 'enhanceOk'
    | 'enhanceMut'
    | 'enhanceFail'
    | 'vineBind'
    | 'revivePulse'
    | 'reviveBurst';
  x: number;
  y: number;
  radius: number;
  age: number;
  ttl: number;
}

interface PolySegment {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  startDist: number;
  endDist: number;
  dx: number;
}

const BENCH_SLOT_Y = BENCH_Y;
const SLOT_HIT_PADDING = 20;

function isPointOnPlateau(x: number, y: number, plateau: PlateauConfig): boolean {
  return (
    x >= plateau.x &&
    x <= plateau.x + plateau.width &&
    y >= plateau.y &&
    y <= plateau.y + plateau.height
  );
}

export class GameRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly atlas: AssetAtlas;

  private level: LevelConfig | null = null;
  private pathSegmentsByRoute: Record<RouteId, PolySegment[]> = { upper: [], lower: [] };
  private proceduralMapCanvas: HTMLCanvasElement | null = null;
  private proceduralMapLevelId: number | null = null;

  private floatingTexts: FloatingText[] = [];
  private bursts: BurstEffect[] = [];
  private animTime = 0;

  private cssWidth = VIEWBOX_WIDTH;
  private cssHeight = VIEWBOX_HEIGHT;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Failed to initialize Canvas 2D context');
    }
    this.ctx = context;
    this.atlas = createAssetAtlas();
    this.syncCanvasSize();
  }

  public syncCanvasSize(): void {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const targetAspect = VIEWBOX_WIDTH / VIEWBOX_HEIGHT;
    const parentAspect = rect.width / rect.height;

    let drawW: number;
    let drawH: number;
    if (parentAspect > targetAspect) {
      drawH = rect.height;
      drawW = drawH * targetAspect;
    } else {
      drawW = rect.width;
      drawH = drawW / targetAspect;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pxW = Math.max(1, Math.round(drawW * dpr));
    const pxH = Math.max(1, Math.round(drawH * dpr));

    if (
      this.canvas.width !== pxW ||
      this.canvas.height !== pxH ||
      Math.abs(this.cssWidth - drawW) > 0.5 ||
      Math.abs(this.cssHeight - drawH) > 0.5
    ) {
      this.cssWidth = drawW;
      this.cssHeight = drawH;
      this.canvas.style.width = `${drawW}px`;
      this.canvas.style.height = `${drawH}px`;
      this.canvas.width = pxW;
      this.canvas.height = pxH;
    }
  }

  public loadLevel(level: LevelConfig): void {
    this.level = level;
    this.floatingTexts = [];
    this.bursts = [];
    this.pathSegmentsByRoute = {
      upper: this.buildPathSegments(level.routes.upper),
      lower: this.buildPathSegments(level.routes.lower),
    };

    if (this.proceduralMapLevelId !== level.id) {
      this.proceduralMapCanvas = null;
      this.proceduralMapLevelId = null;
    }
  }

  public clientToWorld(clientX: number, clientY: number): Point | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = ((clientX - rect.left) / rect.width) * VIEWBOX_WIDTH;
    const y = ((clientY - rect.top) / rect.height) * VIEWBOX_HEIGHT;
    return { x, y };
  }

  public hitTestSlot(world: Point): number | null {
    if (!this.level) return null;
    const maxRadius = this.level.slotRadius + SLOT_HIT_PADDING;
    let bestId: number | null = null;
    let bestDist = maxRadius;

    for (let i = 0; i < this.level.slots.length; i += 1) {
      const slot = this.level.slots[i];
      const d = Math.hypot(world.x - slot.x, world.y - slot.y);
      if (d <= bestDist) {
        bestDist = d;
        bestId = i;
      }
    }
    return bestId;
  }

  public hitTestPet(state: Readonly<GameState>, world: Point): Pet | null {
    if (!this.level) return null;

    // 1. Deployed board pets (nearest within 36px)
    let bestBoard: Pet | null = null;
    let bestBoardDist = 36;
    for (const pet of state.pets) {
      if (pet.slotId === null) continue;
      const slot = this.level.slots[pet.slotId];
      const d = Math.hypot(world.x - slot.x, world.y - slot.y);
      if (d <= bestBoardDist) {
        bestBoardDist = d;
        bestBoard = pet;
      }
    }
    if (bestBoard) return bestBoard;

    // 2. Bench pets (nearest neighbor within 42px)
    const benchPets = state.pets.filter((p) => p.slotId === null);
    if (benchPets.length === 0 || world.y < MAP_HEIGHT - 12) return null;

    const positions = this.computeBenchPositions(benchPets.length);
    let bestBench: Pet | null = null;
    let bestBenchDist = 42;
    for (let i = 0; i < benchPets.length; i += 1) {
      const pos = positions[i];
      const d = Math.hypot(world.x - pos.x, world.y - pos.y);
      if (d <= bestBenchDist) {
        bestBenchDist = d;
        bestBench = benchPets[i];
      }
    }
    return bestBench;
  }

  public ingestEvents(events: readonly GameEvent[]): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'bladeHit':
          if (ev.isCrit) {
            this.pushText({
              x: ev.x,
              y: ev.y - 22,
              vy: -56,
              text: `CRIT! ${ev.damage}`,
              color: '#fef08a',
              stroke: '#991b1b',
              size: 19,
              ttl: 0.78,
              isCrit: true,
            });
            this.bursts.push({
              kind: 'critSpark',
              x: ev.x,
              y: ev.y,
              radius: 26,
              age: 0,
              ttl: 0.28,
            });
          } else {
            this.pushText({
              x: ev.x + ((ev.targetId % 3) - 1) * 7,
              y: ev.y - 16,
              vy: -36,
              text: `${ev.damage}`,
              color: '#fffbeb',
              stroke: '#3b2414',
              size: 13,
              ttl: 0.45,
              isCrit: false,
            });
          }
          break;

        case 'enemyKilled':
          if (ev.reward > 0) {
            this.pushText({
              x: ev.x,
              y: ev.y - 28,
              vy: -42,
              text: `+${ev.reward}💎`,
              color: '#7dd3fc',
              stroke: '#0c4a6e',
              size: ev.kind === 'boss' ? 20 : 15,
              ttl: 0.95,
              isCrit: ev.kind === 'boss',
            });
          }
          break;

        case 'waveCleared':
          this.pushText({
            x: VIEWBOX_WIDTH * 0.5,
            y: 120,
            vy: -24,
            text: `第 ${ev.wave} 波清空 +${ev.reward}💎`,
            color: '#fef08a',
            stroke: '#451a03',
            size: 19,
            ttl: 1.45,
            isCrit: true,
          });
          break;

        case 'towerBound':
          this.bursts.push({
            kind: 'vineBind',
            x: ev.x,
            y: ev.y,
            radius: 44,
            age: 0,
            ttl: 0.55,
          });
          this.pushText({
            x: ev.x,
            y: ev.y - 34,
            vy: -32,
            text: '🌿 藤蔓捆绑!',
            color: '#d8b4fe',
            stroke: '#14532d',
            size: 14,
            ttl: 0.95,
            isCrit: false,
          });
          break;

        case 'towerUnbound':
          this.pushText({
            x: ev.x,
            y: ev.y - 30,
            vy: -36,
            text: ev.reason === 'caster_killed' ? '✨ 斩杀解绑!' : '🌿 捆绑解除',
            color: '#bbf7d0',
            stroke: '#14532d',
            size: 14,
            ttl: 0.85,
            isCrit: false,
          });
          break;

        case 'enemyReviving':
          this.bursts.push({
            kind: 'revivePulse',
            x: ev.x,
            y: ev.y,
            radius: 48,
            age: 0,
            ttl: 0.78,
          });
          this.pushText({
            x: ev.x,
            y: ev.y - 34,
            vy: -26,
            text: '🔮 冥符复活中…',
            color: '#e9d5ff',
            stroke: '#3b0764',
            size: 14,
            ttl: 0.95,
            isCrit: false,
          });
          break;

        case 'enemyRevived':
          this.bursts.push({
            kind: 'reviveBurst',
            x: ev.x,
            y: ev.y,
            radius: 56,
            age: 0,
            ttl: 0.62,
          });
          this.pushText({
            x: ev.x,
            y: ev.y - 36,
            vy: -40,
            text: '⚡ 复活狂暴!',
            color: '#f5d0fe',
            stroke: '#581c87',
            size: 16,
            ttl: 1.05,
            isCrit: true,
          });
          break;

        case 'eggHatched':
          this.bursts.push({
            kind: 'eggHatch',
            x: ev.x,
            y: ev.y,
            radius: 42,
            age: 0,
            ttl: 0.55,
          });
          this.pushText({
            x: ev.x,
            y: ev.y - 24,
            vy: -44,
            text: ev.slotId === null ? '孵化入台!' : '孵化参战!',
            color: '#fef08a',
            stroke: '#713f12',
            size: 15,
            ttl: 0.95,
            isCrit: false,
          });
          break;

        case 'eggMissed':
          this.bursts.push({
            kind: 'eggMiss',
            x: ev.x,
            y: ev.y,
            radius: 30,
            age: 0,
            ttl: 0.45,
          });
          this.pushText({
            x: ev.x,
            y: ev.y - 18,
            vy: -32,
            text: '蛋碎了',
            color: '#e2e8f0',
            stroke: '#334155',
            size: 13,
            ttl: 0.7,
            isCrit: false,
          });
          break;

        case 'petMerged':
          this.bursts.push({
            kind: 'merge',
            x: ev.x,
            y: ev.y,
            radius: 48,
            age: 0,
            ttl: 0.5,
          });
          this.pushText({
            x: ev.x,
            y: ev.y - 28,
            vy: -38,
            text: `合成 T${ev.tier}!`,
            color: '#fde047',
            stroke: '#78350f',
            size: 16,
            ttl: 0.95,
            isCrit: false,
          });
          break;

        case 'evolutionResolved':
          this.bursts.push({
            kind: ev.outcome === 'mutation_fail' ? 'enhanceFail' : 'enhanceMut',
            x: ev.x,
            y: ev.y,
            radius: 62,
            age: 0,
            ttl: 0.75,
          });
          this.pushText({
            x: ev.x,
            y: ev.y - 34,
            vy: -40,
            text:
              ev.outcome === 'mutation_success'
                ? `🔥 浮空变异 T${ev.tier}!`
                : ev.outcome === 'safe'
                  ? `🌿 稳健进化 T${ev.tier}!`
                  : `💨 变异失败 +${ev.refund}💎`,
            color: ev.outcome === 'mutation_fail' ? '#cbd5e1' : '#fef08a',
            stroke: '#3b1d0c',
            size: 16,
            ttl: 1.2,
            isCrit: ev.outcome === 'mutation_success',
          });
          break;

        case 'petEnhanced':
          this.bursts.push({
            kind: ev.success ? (ev.mutated ? 'enhanceMut' : 'enhanceOk') : 'enhanceFail',
            x: ev.x,
            y: ev.y,
            radius: ev.mutated ? 64 : 50,
            age: 0,
            ttl: ev.success ? 0.75 : 0.55,
          });
          this.pushText({
            x: ev.x,
            y: ev.y - 32,
            vy: -36,
            text: ev.success ? (ev.mutated ? '🌟 符文变异!' : '✨ 强化成功!') : '💨 强化失败',
            color: ev.success ? (ev.mutated ? '#f5d0fe' : '#fef08a') : '#cbd5e1',
            stroke: ev.mutated ? '#581c87' : '#3b2414',
            size: ev.mutated ? 18 : 15,
            ttl: 1.15,
            isCrit: ev.mutated,
          });
          break;

        case 'skillCast':
          if (ev.skill === 'meteor' && ev.x !== undefined && ev.y !== undefined) {
            this.bursts.push({
              kind: 'meteor',
              x: ev.x,
              y: ev.y,
              radius: ev.radius ?? SKILL_SPECS.meteor.radius!,
              age: 0,
              ttl: 0.65,
            });
          } else if (ev.skill === 'knockback') {
            this.bursts.push({
              kind: 'knockback',
              x: VIEWBOX_WIDTH * 0.5,
              y: MAP_HEIGHT * 0.5,
              radius: 340,
              age: 0,
              ttl: 0.52,
            });
          }
          break;

        case 'baseHit':
          this.pushText({
            x: ev.x,
            y: ev.y - 24,
            vy: -40,
            text: `-${ev.damage} HP`,
            color: '#fecaca',
            stroke: '#7f1d1d',
            size: 16,
            ttl: 0.9,
            isCrit: false,
          });
          break;
      }
    }
  }

  public render(
    state: Readonly<GameState>,
    frameDt: number,
    drag: DragState | null,
    meteorAim: Point | null,
    selectedPetId: number | null,
  ): void {
    this.syncCanvasSize();
    this.animTime += frameDt;
    this.updateTransientVfx(frameDt);

    const ctx = this.ctx;
    const scaleX = this.canvas.width / VIEWBOX_WIDTH;
    const scaleY = this.canvas.height / VIEWBOX_HEIGHT;

    ctx.save();
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    ctx.clearRect(0, 0, VIEWBOX_WIDTH, VIEWBOX_HEIGHT);

    // Layer 1: Map background (0..600 x 0..750)
    this.drawMapLayer(ctx);

    // Layer 2: Slot elevation badges, drag targets, and elevation-aware range rings
    this.drawSlotInteractionLayer(ctx, state, drag, selectedPetId);

    // Layer 3: Ground status effects (slow frost, frenzy aura, shaman vine tethers)
    this.drawGroundEffectsLayer(ctx, state);

    // Layer 4: Wooden fantasy bench deck (0..600 x 750..860)
    this.drawBenchLayer(ctx, state, drag, selectedPetId);

    // Layer 5: Entities, bound thorns, reviving circles & spinning blades
    this.drawEntitiesAndBladesLayer(ctx, state, drag);

    // Layer 5.5: Lightweight deterministic ambient particles (L2 embers / L3 snow)
    this.drawAmbientParticlesLayer(ctx);

    // Layer 6: Active drag ghost & meteor aiming reticle
    this.drawOverlayInteractionLayer(ctx, state, drag, meteorAim);

    // Layer 7: Bursts, crit sparks, and floating texts
    this.drawVfxAndTextsLayer(ctx);

    ctx.restore();
  }

  private pushText(t: Omit<FloatingText, 'age'>): void {
    this.floatingTexts.push({ ...t, age: 0 });
    if (this.floatingTexts.length > 64) {
      this.floatingTexts.splice(0, this.floatingTexts.length - 64);
    }
  }

  private updateTransientVfx(dt: number): void {
    for (const t of this.floatingTexts) {
      t.age += dt;
      t.y += t.vy * dt;
      t.vy *= 0.94;
    }
    this.floatingTexts = this.floatingTexts.filter((t) => t.age < t.ttl);

    for (const b of this.bursts) {
      b.age += dt;
    }
    this.bursts = this.bursts.filter((b) => b.age < b.ttl);
  }

  private ensureProceduralMap(level: LevelConfig): HTMLCanvasElement {
    if (!this.proceduralMapCanvas || this.proceduralMapLevelId !== level.id) {
      this.proceduralMapCanvas = this.renderProceduralMap(level);
      this.proceduralMapLevelId = level.id;
    }
    return this.proceduralMapCanvas;
  }

  private drawMapLayer(ctx: CanvasRenderingContext2D): void {
    if (!this.level) return;

    if (this.level.hasHandPaintedMap) {
      const mapImg = this.atlas.images[getMapAssetKey(this.level.id)];
      if (mapImg) {
        ctx.drawImage(mapImg, 0, 0, VIEWBOX_WIDTH, MAP_HEIGHT);
        return;
      }
      ctx.drawImage(this.ensureProceduralMap(this.level), 0, 0, VIEWBOX_WIDTH, MAP_HEIGHT);
      ctx.fillStyle = 'rgba(43, 29, 17, 0.78)';
      ctx.beginPath();
      ctx.roundRect(190, 345, 220, 44, 14);
      ctx.fill();
      ctx.fillStyle = '#fef3c7';
      ctx.font = '700 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        `加载手绘战场 (${this.atlas.loadedCount}/${this.atlas.totalCount})…`,
        300,
        367,
      );
      return;
    }

    ctx.drawImage(this.ensureProceduralMap(this.level), 0, 0, VIEWBOX_WIDTH, MAP_HEIGHT);
  }

  private drawAmbientParticlesLayer(ctx: CanvasRenderingContext2D): void {
    if (!this.level || this.level.theme === 'woodland') return;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, VIEWBOX_WIDTH, MAP_HEIGHT);
    ctx.clip();

    const t = this.animTime;
    if (this.level.theme === 'caramel') {
      for (let i = 0; i < 20; i += 1) {
        const speedY = 24 + (i % 5) * 9;
        const baseX = ((i * 89 + 37) % (VIEWBOX_WIDTH - 24)) + 12;
        const baseY = (i * 113 + 41) % MAP_HEIGHT;
        const y = MAP_HEIGHT - (((baseY + t * speedY) % (MAP_HEIGHT + 16)) - 8);
        const x = baseX + Math.sin(t * (1.3 + (i % 4) * 0.35) + i * 1.7) * (10 + (i % 3) * 5);
        const r = 1.6 + (i % 5) * 0.4;
        const pulse = 0.5 + 0.5 * Math.sin(t * 3.8 + i * 2.1);
        const alpha = 0.25 + pulse * 0.35;
        ctx.fillStyle =
          i % 3 === 0
            ? `rgba(254, 240, 138, ${alpha.toFixed(3)})`
            : i % 3 === 1
              ? `rgba(251, 146, 60, ${alpha.toFixed(3)})`
              : `rgba(249, 115, 22, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (this.level.theme === 'frost') {
      for (let i = 0; i < 24; i += 1) {
        const speedY = 26 + (i % 4) * 10;
        const speedX = 11 + (i % 3) * 5;
        const baseX = (i * 73 + 19) % VIEWBOX_WIDTH;
        const baseY = (i * 107 + 29) % MAP_HEIGHT;
        const x = (baseX + t * speedX + Math.sin(t * 1.4 + i) * 8 + VIEWBOX_WIDTH) % VIEWBOX_WIDTH;
        const y = (baseY + t * speedY) % MAP_HEIGHT;
        const r = 1.6 + (i % 5) * 0.4;
        const pulse = 0.5 + 0.5 * Math.sin(t * 2.6 + i * 1.9);
        const alpha = 0.28 + pulse * 0.34;
        ctx.fillStyle =
          i % 2 === 0
            ? `rgba(240, 249, 255, ${alpha.toFixed(3)})`
            : `rgba(224, 242, 254, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  private drawElevationAwareRangeRing(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    slotElevation: Elevation,
    orbitRadius: number,
    canCrossElevation: boolean,
  ): void {
    if (!this.level) return;

    if (canCrossElevation) {
      // Floating cross-elevation pet (T5 mutation / T6): radiant violet-gold dual penetrating halo
      ctx.save();
      const grad = ctx.createRadialGradient(cx, cy, 16, cx, cy, orbitRadius);
      grad.addColorStop(0, 'rgba(250, 204, 21, 0.05)');
      grad.addColorStop(0.75, 'rgba(192, 132, 252, 0.14)');
      grad.addColorStop(1, 'rgba(250, 204, 21, 0.22)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, orbitRadius, 0, Math.PI * 2);
      ctx.fill();

      // Outer solid warm-gold ring
      ctx.beginPath();
      ctx.arc(cx, cy, orbitRadius, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.92)';
      ctx.lineWidth = 2.6;
      ctx.stroke();

      // Inner rotating violet dashed penetrating ring
      ctx.beginPath();
      ctx.arc(cx, cy, orbitRadius - 5, 0, Math.PI * 2);
      ctx.setLineDash([9, 5]);
      ctx.lineDashOffset = -this.animTime * 28;
      ctx.strokeStyle = 'rgba(216, 180, 254, 0.92)';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.setLineDash([]);

      // Small floating cross-elevation callout pill
      const ly = Math.max(20, cy - orbitRadius - 10);
      ctx.font = '800 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#3b0764';
      ctx.strokeText('🪽 浮空跨层 · 双路通吃', cx, ly);
      ctx.fillStyle = '#f5d0fe';
      ctx.fillText('🪽 浮空跨层 · 双路通吃', cx, ly);
      ctx.restore();
      return;
    }

    // Same-elevation pet: split range perimeter into reachable solid gold arcs vs cross-elevation dashed blind arcs
    const plateau = this.level.plateau;
    const samples = 96;
    const step = (Math.PI * 2) / samples;
    let blindSumX = 0;
    let blindSumY = 0;
    let blindCount = 0;

    ctx.save();
    // Subtle same-elevation fill clipped to plateau or non-plateau
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, orbitRadius, 0, Math.PI * 2);
    ctx.clip();

    if (slotElevation === 1) {
      // Opposite elevation (e0 valley) blind fill across whole circle, then overwrite plateau with warm gold
      ctx.fillStyle = 'rgba(239, 68, 68, 0.11)';
      ctx.fillRect(cx - orbitRadius, cy - orbitRadius, orbitRadius * 2, orbitRadius * 2);
      ctx.clearRect(0, 0, 0, 0);
      ctx.fillStyle = 'rgba(250, 204, 21, 0.14)';
      ctx.fillRect(plateau.x, plateau.y, plateau.width, plateau.height);
    } else {
      ctx.fillStyle = 'rgba(250, 204, 21, 0.10)';
      ctx.fillRect(cx - orbitRadius, cy - orbitRadius, orbitRadius * 2, orbitRadius * 2);
      ctx.fillStyle = 'rgba(239, 68, 68, 0.14)';
      ctx.fillRect(plateau.x, plateau.y, plateau.width, plateau.height);
    }
    ctx.restore();

    // Draw perimeter arcs classified by elevation match
    for (let i = 0; i < samples; i += 1) {
      const a0 = i * step;
      const a1 = (i + 1) * step;
      const aMid = (a0 + a1) * 0.5;
      const mx = cx + Math.cos(aMid) * orbitRadius;
      const my = cy + Math.sin(aMid) * orbitRadius;
      const ptElev: Elevation = isPointOnPlateau(mx, my, plateau) ? 1 : 0;
      const reachable = ptElev === slotElevation;

      ctx.beginPath();
      ctx.arc(cx, cy, orbitRadius, a0, a1 + 0.012);
      if (reachable) {
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(253, 224, 71, 0.9)';
        ctx.lineWidth = 2.6;
      } else {
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = 'rgba(248, 113, 113, 0.85)';
        ctx.lineWidth = 2.2;
        blindSumX += mx;
        blindSumY += my;
        blindCount += 1;
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);

    if (blindCount >= 6) {
      const bx = Math.max(46, Math.min(VIEWBOX_WIDTH - 46, blindSumX / blindCount));
      const by = Math.max(20, Math.min(MAP_HEIGHT - 16, blindSumY / blindCount));
      ctx.font = '800 10.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#450a0a';
      ctx.strokeText('跨层盲区', bx, by);
      ctx.fillStyle = '#fecaca';
      ctx.fillText('跨层盲区', bx, by);
    }

    ctx.restore();
  }

  private drawSlotInteractionLayer(
    ctx: CanvasRenderingContext2D,
    state: Readonly<GameState>,
    drag: DragState | null,
    selectedPetId: number | null,
  ): void {
    if (!this.level) return;

    const frenzyActive = state.activeEffects.frenzyTicks > 0;
    const draggedPet = drag ? state.pets.find((p) => p.id === drag.petId) ?? null : null;

    for (let i = 0; i < this.level.slots.length; i += 1) {
      const slot = this.level.slots[i];
      const occupant = state.pets.find((p) => p.slotId === i) ?? null;
      const isSelected = occupant !== null && occupant.id === selectedPetId;
      const isHovered = drag !== null && drag.hoverSlotId === i;
      const isOccupantBound = occupant !== null && occupant.boundTicks > 0;

      // Subtle elevation indicator micro-badge at bottom rim of each stone pad
      ctx.save();
      const isHigh = slot.elevation === 1;
      const badgeY = slot.y + this.level.slotRadius + 2;
      ctx.fillStyle = isHigh ? 'rgba(120, 53, 15, 0.78)' : 'rgba(30, 58, 95, 0.72)';
      ctx.strokeStyle = isHigh ? '#fde68a' : '#bae6fd';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(slot.x - 13, badgeY - 7, 26, 13, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isHigh ? '#fef08a' : '#e0f2fe';
      ctx.font = '900 8.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(isHigh ? '▲高' : '▼谷', slot.x, badgeY);
      ctx.restore();

      // Subtle golden sheen on empty slots
      if (!occupant) {
        const pulse = 0.22 + 0.1 * Math.sin(this.animTime * 2.4 + i);
        ctx.save();
        ctx.beginPath();
        ctx.arc(slot.x, slot.y, this.level.slotRadius - 1, 0, Math.PI * 2);
        ctx.strokeStyle = isHigh
          ? `rgba(254, 240, 138, ${(pulse + 0.08).toFixed(3)})`
          : `rgba(186, 230, 253, ${pulse.toFixed(3)})`;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }

      // Selected pet elevation-aware range ring & highlight halo
      if (isSelected && occupant && !drag) {
        const stats = getPetEffectiveStats(occupant, frenzyActive);
        this.drawElevationAwareRangeRing(
          ctx,
          slot.x,
          slot.y,
          slot.elevation,
          stats.orbitRadius,
          stats.canCrossElevation,
        );
        ctx.save();
        ctx.beginPath();
        ctx.arc(slot.x, slot.y, this.level.slotRadius + 5, 0, Math.PI * 2);
        ctx.strokeStyle = stats.canCrossElevation ? '#e879f9' : '#fde047';
        ctx.lineWidth = 3.2;
        ctx.stroke();
        ctx.restore();
      }

      // Drag target highlight (red forbidden on bound slot / green empty / gold merge / sky swap)
      if (drag && draggedPet && draggedPet.slotId !== i) {
        if (isOccupantBound) {
          if (isHovered) {
            ctx.save();
            ctx.beginPath();
            ctx.arc(slot.x, slot.y, this.level.slotRadius + 7, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(220, 38, 38, 0.28)';
            ctx.fill();
            ctx.strokeStyle = '#ef4444';
            ctx.lineWidth = 3.8;
            ctx.stroke();
            // Red forbidden slash icon
            ctx.beginPath();
            ctx.arc(slot.x, slot.y, 16, 0, Math.PI * 2);
            ctx.moveTo(slot.x - 11, slot.y - 11);
            ctx.lineTo(slot.x + 11, slot.y + 11);
            ctx.strokeStyle = '#fca5a5';
            ctx.lineWidth = 3.2;
            ctx.stroke();
            ctx.restore();
          }
          continue;
        }

        const isSameTier = occupant !== null && occupant.tier === draggedPet.tier && draggedPet.tier < MAX_PET_TIER;
        const isSwap = occupant !== null && occupant.tier !== draggedPet.tier;
        let strokeColor = 'rgba(74, 222, 128, 0.65)';
        let fillColor = 'rgba(74, 222, 128, 0.14)';

        if (isSameTier) {
          strokeColor = draggedPet.tier >= 4 ? '#f472b6' : '#facc15';
          fillColor = draggedPet.tier >= 4 ? 'rgba(244, 114, 182, 0.22)' : 'rgba(250, 204, 21, 0.22)';
        } else if (isSwap) {
          strokeColor = 'rgba(56, 189, 248, 0.72)';
          fillColor = 'rgba(56, 189, 248, 0.14)';
        }

        if (isHovered) {
          const previewStats = getPetEffectiveStats(draggedPet, frenzyActive);
          this.drawElevationAwareRangeRing(
            ctx,
            slot.x,
            slot.y,
            slot.elevation,
            previewStats.orbitRadius,
            previewStats.canCrossElevation,
          );
        }

        if (isHovered || isSameTier) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(
            slot.x,
            slot.y,
            this.level.slotRadius + (isHovered ? 7 : 3),
            0,
            Math.PI * 2,
          );
          ctx.fillStyle = fillColor;
          ctx.fill();
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = isHovered ? 3.8 : 2.2;
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  }

  private drawGroundEffectsLayer(ctx: CanvasRenderingContext2D, state: Readonly<GameState>): void {
    if (!this.level) return;

    // 1. Slow frost atmospheric tint + drifting ice crystals
    if (state.activeEffects.slowTicks > 0) {
      ctx.save();
      const grad = ctx.createRadialGradient(300, 375, 160, 300, 375, 470);
      grad.addColorStop(0, 'rgba(186, 230, 253, 0.04)');
      grad.addColorStop(1, 'rgba(56, 189, 248, 0.26)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, VIEWBOX_WIDTH, MAP_HEIGHT);

      ctx.strokeStyle = 'rgba(224, 242, 254, 0.75)';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 14; i += 1) {
        const fx = ((i * 97 + this.animTime * 24) % (VIEWBOX_WIDTH - 40)) + 20;
        const fy = ((i * 131 + this.animTime * 36) % (MAP_HEIGHT - 40)) + 20;
        const r = 5 + (i % 3) * 2;
        ctx.beginPath();
        ctx.moveTo(fx - r, fy);
        ctx.lineTo(fx + r, fy);
        ctx.moveTo(fx, fy - r);
        ctx.lineTo(fx, fy + r);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 2. Frenzy war-banner golden pulsing rings under active deployed pets
    if (state.activeEffects.frenzyTicks > 0) {
      ctx.save();
      const pulse = 0.55 + 0.35 * Math.sin(this.animTime * 11);
      for (const pet of state.pets) {
        if (pet.slotId === null || pet.boundTicks > 0) continue;
        const slot = this.level.slots[pet.slotId];
        const r = this.level.slotRadius + 8 + Math.sin(this.animTime * 9 + pet.id) * 3;
        const ringGrad = ctx.createRadialGradient(slot.x, slot.y, 6, slot.x, slot.y, r + 10);
        ringGrad.addColorStop(0, 'rgba(251, 146, 60, 0.08)');
        ringGrad.addColorStop(0.7, `rgba(250, 204, 21, ${(0.34 * pulse).toFixed(3)})`);
        ringGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');
        ctx.fillStyle = ringGrad;
        ctx.beginPath();
        ctx.arc(slot.x, slot.y, r + 10, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(253, 224, 71, ${(0.85 * pulse).toFixed(3)})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(slot.x, slot.y, r, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.strokeStyle = `rgba(251, 191, 36, ${(0.45 * pulse).toFixed(3)})`;
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, VIEWBOX_WIDTH - 6, MAP_HEIGHT - 6);
      ctx.restore();
    }

    // 3. Shaman green-purple vine tether beams linking active shaman casters to bound towers
    for (const pet of state.pets) {
      if (pet.slotId === null || pet.boundTicks <= 0 || pet.boundByEnemyId === null) continue;
      const caster = state.enemies.find((e) => e.id === pet.boundByEnemyId);
      if (!caster) continue;
      const slot = this.level.slots[pet.slotId];
      this.drawVineTether(ctx, caster.x, caster.y - 6, slot.x, slot.y);
    }
  }

  private drawVineTether(
    ctx: CanvasRenderingContext2D,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.max(1, Math.hypot(dx, dy));
    const nx = -dy / len;
    const ny = dx / len;
    const wave = Math.sin(this.animTime * 7) * 10;

    const cx = (x0 + x1) * 0.5 + nx * wave;
    const cy = (y0 + y1) * 0.5 + ny * wave;

    ctx.save();
    // Outer arcane violet glow
    ctx.strokeStyle = 'rgba(168, 85, 247, 0.55)';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx, cy, x1, y1);
    ctx.stroke();

    // Inner dark emerald thorny vine
    ctx.strokeStyle = '#15803d';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx, cy, x1, y1);
    ctx.stroke();

    // Flowing glowing rune pulses along tether
    ctx.setLineDash([7, 11]);
    ctx.lineDashOffset = -this.animTime * 42;
    ctx.strokeStyle = '#86efac';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx, cy, x1, y1);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  private drawBenchLayer(
    ctx: CanvasRenderingContext2D,
    state: Readonly<GameState>,
    drag: DragState | null,
    selectedPetId: number | null,
  ): void {
    ctx.save();
    const woodGrad = ctx.createLinearGradient(0, MAP_HEIGHT, 0, VIEWBOX_HEIGHT);
    woodGrad.addColorStop(0, '#5c3c24');
    woodGrad.addColorStop(0.12, '#4c301c');
    woodGrad.addColorStop(1, '#342012');
    ctx.fillStyle = woodGrad;
    ctx.fillRect(0, MAP_HEIGHT, VIEWBOX_WIDTH, VIEWBOX_HEIGHT - MAP_HEIGHT);

    ctx.strokeStyle = 'rgba(28, 16, 8, 0.45)';
    ctx.lineWidth = 1.5;
    for (const y of [768, 796, 826, 850]) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(VIEWBOX_WIDTH, y);
      ctx.stroke();
    }

    ctx.fillStyle = '#2a180d';
    ctx.fillRect(0, MAP_HEIGHT, VIEWBOX_WIDTH, 5);
    ctx.fillStyle = '#d9a441';
    ctx.fillRect(0, MAP_HEIGHT + 4, VIEWBOX_WIDTH, 2.5);

    ctx.fillStyle = 'rgba(26, 15, 8, 0.42)';
    ctx.strokeStyle = '#8b5e34';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(18, MAP_HEIGHT + 14, VIEWBOX_WIDTH - 36, 84, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#e6b85c';
    for (const [rx, ry] of [
      [28, MAP_HEIGHT + 24],
      [VIEWBOX_WIDTH - 28, MAP_HEIGHT + 24],
      [28, VIEWBOX_HEIGHT - 20],
      [VIEWBOX_WIDTH - 28, VIEWBOX_HEIGHT - 20],
    ]) {
      ctx.beginPath();
      ctx.arc(rx, ry, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    const benchPets = state.pets.filter((p) => p.slotId === null);
    if (benchPets.length === 0) {
      ctx.fillStyle = 'rgba(254, 243, 199, 0.52)';
      ctx.font = '700 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('破蛋孵出的宠物落在此处，拖上战场部署或合成升阶', VIEWBOX_WIDTH * 0.5, BENCH_SLOT_Y);
    } else {
      const positions = this.computeBenchPositions(benchPets.length);
      for (let i = 0; i < benchPets.length; i += 1) {
        const pet = benchPets[i];
        const pos = positions[i];
        const isDraggingThis = drag?.petId === pet.id;
        const isSelected = pet.id === selectedPetId;

        ctx.fillStyle = isSelected ? 'rgba(250, 204, 21, 0.25)' : 'rgba(255, 244, 214, 0.08)';
        ctx.strokeStyle = isSelected ? '#fde047' : 'rgba(217, 164, 65, 0.45)';
        ctx.lineWidth = isSelected ? 2.6 : 1.5;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 27, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.save();
        if (isDraggingThis) ctx.globalAlpha = 0.32;
        this.drawPetSprite(ctx, pet, pos.x, pos.y, 54);
        ctx.restore();
      }
    }

    ctx.restore();
  }

  private drawEntitiesAndBladesLayer(
    ctx: CanvasRenderingContext2D,
    state: Readonly<GameState>,
    drag: DragState | null,
  ): void {
    if (!this.level) return;
    const frenzyActive = state.activeEffects.frenzyTicks > 0;
    const slowActive = state.activeEffects.slowTicks > 0;

    // 1. Pet eggs on both tracks
    for (const egg of state.eggs) {
      this.drawEgg(ctx, egg);
    }

    // 2. Enemies sorted back-to-front by elevation then Y for natural depth overlap
    const sortedEnemies = [...state.enemies].sort((a, b) => a.elevation - b.elevation || a.y - b.y);
    for (const enemy of sortedEnemies) {
      this.drawEnemy(ctx, enemy, slowActive);
    }

    // 3. Deployed pets (bodies + bound vines, then blades & arcs on top)
    const deployedPets = state.pets.filter((p) => p.slotId !== null);
    for (const pet of deployedPets) {
      const slot = this.level.slots[pet.slotId!];
      const isDraggingThis = drag?.petId === pet.id;
      ctx.save();
      if (isDraggingThis) ctx.globalAlpha = 0.32;
      this.drawPetSprite(ctx, pet, slot.x, slot.y, pet.tier >= 5 ? 64 : 56);
      if (pet.boundTicks > 0) {
        this.drawBoundVineOverlay(ctx, pet, slot.x, slot.y);
      }
      ctx.restore();
    }

    for (const pet of deployedPets) {
      const slot = this.level.slots[pet.slotId!];
      const isDraggingThis = drag?.petId === pet.id;
      ctx.save();
      if (isDraggingThis) ctx.globalAlpha = 0.25;
      else if (pet.boundTicks > 0) ctx.globalAlpha = 0.42;
      this.drawSpinningBlades(ctx, pet, slot.x, slot.y, frenzyActive && pet.boundTicks === 0);
      ctx.restore();
    }
  }

  private drawBoundVineOverlay(
    ctx: CanvasRenderingContext2D,
    pet: Pet,
    cx: number,
    cy: number,
  ): void {
    const ratio = Math.max(0, Math.min(1, pet.boundTicks / SHAMAN_BIND_DURATION_TICKS));
    const ringR = 29;

    ctx.save();
    // Dark green-purple thorny entanglement arcs wrapping the tower
    ctx.strokeStyle = '#14532d';
    ctx.lineWidth = 4.2;
    for (const offset of [-10, 0, 10]) {
      ctx.beginPath();
      ctx.moveTo(cx - 22, cy + offset - 6);
      ctx.quadraticCurveTo(cx, cy + offset + 10, cx + 22, cy + offset - 4);
      ctx.stroke();
    }
    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 1.6;
    for (const offset of [-10, 0, 10]) {
      ctx.beginPath();
      ctx.moveTo(cx - 20, cy + offset - 6);
      ctx.quadraticCurveTo(cx, cy + offset + 8, cx + 20, cy + offset - 4);
      ctx.stroke();
    }

    // Countdown lock ring
    ctx.beginPath();
    ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(20, 83, 45, 0.55)';
    ctx.lineWidth = 4.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, ringR, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * ratio);
    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Crisp remaining seconds lock pill above tower
    const secText = `🔒 ${(pet.boundTicks / 60).toFixed(1)}s`;
    ctx.font = '900 10.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#14532d';
    ctx.strokeText(secText, cx, cy - 34);
    ctx.fillStyle = '#e9d5ff';
    ctx.fillText(secText, cx, cy - 34);
    ctx.restore();
  }

  private drawEgg(ctx: CanvasRenderingContext2D, egg: PetEgg): void {
    const wobble =
      Math.sin(this.animTime * 6 + egg.id) * 0.08 +
      (egg.hitFlash > 0 ? Math.sin(this.animTime * 48) * 0.16 : 0);
    const size = 44;

    ctx.save();
    ctx.fillStyle = 'rgba(30, 20, 10, 0.32)';
    ctx.beginPath();
    ctx.ellipse(egg.x, egg.y + 15, 15, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(egg.x, egg.y);
    ctx.rotate(wobble);

    const img = this.atlas.images.petEgg;
    if (img) {
      ctx.drawImage(img, -size * 0.5, -size * 0.54, size, size);
      if (egg.hitFlash > 0 && this.atlas.whiteFlashes.petEgg) {
        ctx.globalAlpha = Math.min(1, egg.hitFlash / 0.14);
        ctx.drawImage(this.atlas.whiteFlashes.petEgg, -size * 0.5, -size * 0.54, size, size);
        ctx.globalAlpha = 1;
      }
    } else {
      ctx.fillStyle = '#fef3c7';
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, 14, 18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    const hpRatio = egg.hp / Math.max(1, egg.maxHp);
    if (hpRatio < 0.78) {
      ctx.strokeStyle = hpRatio < 0.35 ? '#fde047' : '#3b2414';
      ctx.lineWidth = hpRatio < 0.35 ? 2.4 : 1.8;
      ctx.beginPath();
      ctx.moveTo(-4, -9);
      ctx.lineTo(1, -2);
      ctx.lineTo(-3, 4);
      ctx.stroke();
    }
    if (hpRatio < 0.45) {
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(6, -6);
      ctx.lineTo(1, 1);
      ctx.lineTo(6, 7);
      ctx.stroke();
    }

    ctx.restore();

    this.drawHealthBar(ctx, egg.x, egg.y - 25, 34, 5, hpRatio, '#facc15', '#451a03');
  }

  private drawEnemy(ctx: CanvasRenderingContext2D, enemy: Enemy, slowActive: boolean): void {
    const key = getEnemyAssetKey(enemy.kind, this.level?.id ?? 1);
    const img = this.atlas.images[key];
    const flashCanvas = this.atlas.whiteFlashes[key];
    const facing = this.getPathHorizontalDir(enemy.routeId, enemy.distance);
    const isReviving = enemy.reviveState === 'reviving';
    const isRevived = enemy.reviveState === 'revived';
    const walkFreq = isReviving ? 0 : slowActive ? 4.5 : enemy.kind === 'runner' || isRevived ? 13 : 8.5;
    const bob =
      isReviving
        ? 0
        : Math.abs(Math.sin(this.animTime * walkFreq + enemy.id * 1.3)) * (enemy.kind === 'boss' ? 3 : 2.5);
    const size =
      enemy.kind === 'boss'
        ? 82
        : enemy.kind === 'elite'
          ? 64
          : enemy.kind === 'shield'
            ? 56
            : enemy.kind === 'shaman'
              ? 56
              : enemy.kind === 'runner'
                ? 52
                : 48;

    // Reviving 48-tick arcane purple ritual circle & progress ring UNDER the elite
    if (isReviving) {
      const prog = 1 - Math.max(0, Math.min(1, enemy.reviveTicks / ELITE_REVIVE_TICKS));
      ctx.save();
      const aura = ctx.createRadialGradient(enemy.x, enemy.y, 4, enemy.x, enemy.y, 38);
      aura.addColorStop(0, 'rgba(216, 180, 254, 0.55)');
      aura.addColorStop(0.7, 'rgba(147, 51, 234, 0.35)');
      aura.addColorStop(1, 'rgba(88, 28, 135, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(enemy.x, enemy.y, 38, 0, Math.PI * 2);
      ctx.fill();

      // Rotating arcane rune ring
      ctx.translate(enemy.x, enemy.y + 8);
      ctx.scale(1, 0.52);
      ctx.rotate(this.animTime * 4.2);
      ctx.strokeStyle = '#e879f9';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, 30, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 6; i += 1) {
        const ang = (i * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * 14, Math.sin(ang) * 14);
        ctx.lineTo(Math.cos(ang) * 30, Math.sin(ang) * 30);
        ctx.stroke();
      }
      ctx.restore();

      // Circular charge progress ring around elite
      ctx.save();
      ctx.beginPath();
      ctx.arc(enemy.x, enemy.y, 31, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * prog);
      ctx.strokeStyle = '#f0abfc';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    }

    // Revived second-form purple flame aura
    if (isRevived) {
      ctx.save();
      const pulse = 0.65 + 0.35 * Math.sin(this.animTime * 14 + enemy.id);
      const flameGrad = ctx.createRadialGradient(enemy.x, enemy.y - 4, 6, enemy.x, enemy.y - 4, size * 0.62);
      flameGrad.addColorStop(0, `rgba(240, 171, 252, ${(0.5 * pulse).toFixed(3)})`);
      flameGrad.addColorStop(0.6, `rgba(147, 51, 234, ${(0.38 * pulse).toFixed(3)})`);
      flameGrad.addColorStop(1, 'rgba(88, 28, 135, 0)');
      ctx.fillStyle = flameGrad;
      ctx.beginPath();
      ctx.arc(enemy.x, enemy.y - 4, size * 0.62, 0, Math.PI * 2);
      ctx.fill();

      // Dancing violet flame wisps
      ctx.fillStyle = 'rgba(232, 121, 249, 0.78)';
      for (let i = 0; i < 4; i += 1) {
        const ang = this.animTime * 5 + i * (Math.PI * 0.5);
        const fx = enemy.x + Math.cos(ang) * 18;
        const fy = enemy.y - 8 + Math.sin(ang * 1.4) * 12;
        ctx.beginPath();
        ctx.arc(fx, fy, 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.save();
    ctx.fillStyle = 'rgba(24, 16, 10, 0.36)';
    ctx.beginPath();
    ctx.ellipse(
      enemy.x,
      enemy.y + size * 0.32,
      enemy.radius * 0.95,
      enemy.radius * 0.38,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();

    ctx.translate(enemy.x, enemy.y - bob);
    if (facing < 0) {
      ctx.scale(-1, 1);
    }
    if (isReviving) {
      ctx.globalAlpha = 0.58 + 0.25 * Math.sin(this.animTime * 22);
    }

    if (img) {
      ctx.drawImage(img, -size * 0.5, -size * 0.54, size, size);
      if (enemy.hitFlash > 0 && flashCanvas && !isReviving) {
        ctx.globalAlpha = Math.min(1, enemy.hitFlash / 0.14);
        ctx.drawImage(flashCanvas, -size * 0.5, -size * 0.54, size, size);
        ctx.globalAlpha = 1;
      }
      if (slowActive && !isReviving) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
        ctx.beginPath();
        ctx.arc(0, 0, size * 0.36, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.fillStyle = enemy.kind === 'boss' ? '#7c2d12' : '#ef4444';
      ctx.beginPath();
      ctx.arc(0, 0, enemy.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Armor badge for shielded / armored enemies
    if (enemy.armor > 0 && !isReviving) {
      const bx = enemy.x + size * 0.32;
      const by = enemy.y - size * 0.22;
      ctx.save();
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(bx, by, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 9.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${enemy.armor}`, bx, by + 0.5);
      ctx.restore();
    }

    // Revive-ready purple rune sigil badge on unrevived elites
    if (enemy.reviveState === 'ready') {
      const rx = enemy.x - size * 0.32;
      const ry = enemy.y - size * 0.26;
      ctx.save();
      ctx.fillStyle = '#581c87';
      ctx.strokeStyle = '#f0abfc';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(rx, ry, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fae8ff';
      ctx.font = '900 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('✦', rx, ry + 0.5);
      ctx.restore();
    }

    // Health bar or Reviving status label
    if (isReviving) {
      ctx.save();
      ctx.font = '900 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#3b0764';
      ctx.strokeText('冥符复活…', enemy.x, enemy.y - size * 0.56);
      ctx.fillStyle = '#f5d0fe';
      ctx.fillText('冥符复活…', enemy.x, enemy.y - size * 0.56);
      ctx.restore();
      return;
    }

    const hpRatio = enemy.hp / Math.max(1, enemy.maxHp);
    if (enemy.kind === 'boss') {
      this.drawHealthBar(ctx, enemy.x, enemy.y - 46, 72, 8, hpRatio, '#f59e0b', '#271306');
      ctx.save();
      ctx.font = '800 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#271306';
      ctx.strokeText(`👑 ${enemy.name}`, enemy.x, enemy.y - 54);
      ctx.fillStyle = '#fef08a';
      ctx.fillText(`👑 ${enemy.name}`, enemy.x, enemy.y - 54);
      ctx.restore();
    } else {
      const barW = enemy.kind === 'elite' ? 46 : 34;
      const barColor =
        enemy.kind === 'elite'
          ? isRevived
            ? '#e879f9'
            : '#c084fc'
          : enemy.kind === 'shaman'
            ? '#34d399'
            : '#ef4444';
      this.drawHealthBar(ctx, enemy.x, enemy.y - size * 0.52, barW, 5, hpRatio, barColor, '#271306');
    }
  }

  private drawPetSprite(
    ctx: CanvasRenderingContext2D,
    pet: Pet,
    x: number,
    y: number,
    size: number,
  ): void {
    const key = getPetAssetKey(pet.tier, pet.variant);
    const img = this.atlas.images[key];
    const hasEnhance = pet.enhancements.totalSuccesses > 0;
    const isFloating = pet.tier >= 6 || (pet.tier === 5 && pet.variant === 'mutation');
    const isHighEnhance = pet.enhancements.totalSuccesses >= 2 || isFloating;
    const floatBob = isFloating && pet.boundTicks === 0 ? Math.sin(this.animTime * 4.5 + pet.id) * 3.5 - 3 : 0;

    ctx.save();
    if (isHighEnhance) {
      const auraR = size * 0.56 + Math.sin(this.animTime * 5 + pet.id) * 2.5;
      const aura = ctx.createRadialGradient(x, y + floatBob, size * 0.16, x, y + floatBob, auraR);
      aura.addColorStop(0, 'rgba(216, 180, 254, 0.10)');
      aura.addColorStop(0.68, isFloating ? 'rgba(232, 121, 249, 0.42)' : 'rgba(192, 132, 252, 0.36)');
      aura.addColorStop(1, 'rgba(250, 204, 21, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(x, y + floatBob, auraR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Contact shadow (smaller/softer when floating)
    ctx.fillStyle = isFloating ? 'rgba(24, 15, 8, 0.24)' : 'rgba(24, 15, 8, 0.34)';
    ctx.beginPath();
    ctx.ellipse(
      x,
      y + size * 0.34,
      size * (isFloating ? 0.27 : 0.34),
      size * 0.12,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();

    if (img) {
      ctx.drawImage(img, x - size * 0.5, y - size * 0.52 + floatBob, size, size);
    } else {
      ctx.fillStyle = '#fde68a';
      ctx.strokeStyle = '#3b2414';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(x, y + floatBob, size * 0.36, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Floating cross-elevation wing emblem (top-left)
    if (isFloating) {
      const wx = x - size * 0.34;
      const wy = y - size * 0.24 + floatBob;
      ctx.fillStyle = '#6b21a8';
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(wx, wy, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.font = '900 9.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('翼', wx, wy + 0.5);
    }

    // Tier badge (bottom-right of pet)
    const bx = x + size * 0.32;
    const by = y + size * 0.24;
    ctx.fillStyle = pet.variant === 'mutation' ? '#9333ea' : pet.tier >= 5 ? '#047857' : '#78350f';
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(bx, by, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fffbeb';
    ctx.font = '900 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${pet.tier}`, bx, by + 0.5);

    // Enhancement rune stars badge (top-center)
    if (hasEnhance) {
      const starsText =
        pet.enhancements.totalSuccesses <= 3
          ? '★'.repeat(pet.enhancements.totalSuccesses)
          : `★×${pet.enhancements.totalSuccesses}`;
      ctx.font = '900 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#3b1d0c';
      ctx.strokeText(starsText, x, y - size * 0.52 + floatBob);
      ctx.fillStyle = isHighEnhance ? '#f5d0fe' : '#fde047';
      ctx.fillText(starsText, x, y - size * 0.52 + floatBob);
    }

    ctx.restore();
  }

  private drawSpinningBlades(
    ctx: CanvasRenderingContext2D,
    pet: Pet,
    cx: number,
    cy: number,
    frenzyActive: boolean,
  ): void {
    const stats = getPetEffectiveStats(pet, frenzyActive);
    const outerR = stats.orbitRadius;
    const innerR = Math.max(BLADE_INNER_RADIUS, 22);
    const isBound = pet.boundTicks > 0;
    const trailArc = isBound ? 0 : frenzyActive ? 0.82 : 0.56;

    const palette = this.getBladePalette(pet.tier, pet.variant, frenzyActive);

    for (let b = 0; b < stats.bladeCount; b += 1) {
      const bladeAngle = pet.angle + (b * Math.PI * 2) / stats.bladeCount;

      ctx.save();
      ctx.translate(cx, cy);
      if (trailArc > 0) {
        const trailSteps = 4;
        for (let s = 0; s < trailSteps; s += 1) {
          const t0 = s / trailSteps;
          const t1 = (s + 1) / trailSteps;
          const aStart = bladeAngle - trailArc * (1 - t0);
          const aEnd = bladeAngle - trailArc * (1 - t1);
          ctx.beginPath();
          ctx.arc(0, 0, outerR, aStart, aEnd, false);
          ctx.arc(0, 0, innerR + 12, aEnd, aStart, true);
          ctx.closePath();
          ctx.fillStyle = palette.trail(0.05 + t1 * (frenzyActive ? 0.28 : 0.17));
          ctx.fill();
        }
      }

      ctx.rotate(bladeAngle);

      if (!isBound && (frenzyActive || pet.tier >= 4)) {
        ctx.strokeStyle = palette.glow;
        ctx.lineWidth = frenzyActive ? 5 : 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(innerR + 6, 0);
        ctx.lineTo(outerR, 0);
        ctx.stroke();
      }

      ctx.fillStyle = '#78350f';
      ctx.strokeStyle = '#291509';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(innerR - 2, -6.5, 7, 13, 2);
      ctx.fill();
      ctx.stroke();

      const bladeGrad = ctx.createLinearGradient(innerR, -5, outerR, 5);
      bladeGrad.addColorStop(0, palette.base);
      bladeGrad.addColorStop(0.55, palette.mid);
      bladeGrad.addColorStop(1, palette.tip);
      ctx.fillStyle = bladeGrad;
      ctx.strokeStyle = '#27170b';
      ctx.lineWidth = 1.8;

      const halfW = pet.tier >= 5 ? 6.5 : pet.tier >= 3 ? 5.5 : 4.8;
      ctx.beginPath();
      ctx.moveTo(innerR + 4, -halfW * 0.72);
      ctx.lineTo(outerR - 14, -halfW);
      ctx.lineTo(outerR + 2, 0);
      ctx.lineTo(outerR - 14, halfW);
      ctx.lineTo(innerR + 4, halfW * 0.72);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(innerR + 7, -halfW * 0.25);
      ctx.lineTo(outerR - 6, -halfW * 0.12);
      ctx.stroke();

      ctx.fillStyle = palette.gem;
      ctx.beginPath();
      ctx.arc(innerR + 1.5, 0, 2.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  private getBladePalette(
    tier: number,
    variant: PetVariant,
    frenzyActive: boolean,
  ): { base: string; mid: string; tip: string; gem: string; glow: string; trail: (a: number) => string } {
    if (frenzyActive) {
      return {
        base: '#f97316',
        mid: '#fde047',
        tip: '#fffbeb',
        gem: '#ef4444',
        glow: 'rgba(251, 146, 60, 0.75)',
        trail: (a) => `rgba(251, 146, 60, ${a.toFixed(3)})`,
      };
    }
    if (variant === 'mutation') {
      return {
        base: '#9333ea',
        mid: '#f97316',
        tip: '#fef08a',
        gem: '#f43f5e',
        glow: 'rgba(249, 115, 22, 0.6)',
        trail: (a) => `rgba(234, 88, 12, ${a.toFixed(3)})`,
      };
    }
    if (tier >= 6) {
      return {
        base: '#2563eb',
        mid: '#fde047',
        tip: '#ffffff',
        gem: '#38bdf8',
        glow: 'rgba(250, 204, 21, 0.65)',
        trail: (a) => `rgba(250, 204, 21, ${a.toFixed(3)})`,
      };
    }
    if (tier === 5) {
      return {
        base: '#059669',
        mid: '#6ee7b7',
        tip: '#ecfdf5',
        gem: '#fde047',
        glow: 'rgba(16, 185, 129, 0.55)',
        trail: (a) => `rgba(52, 211, 153, ${a.toFixed(3)})`,
      };
    }
    if (tier === 4) {
      return {
        base: '#d97706',
        mid: '#fde68a',
        tip: '#ffffff',
        gem: '#38bdf8',
        glow: 'rgba(245, 158, 11, 0.45)',
        trail: (a) => `rgba(251, 191, 36, ${a.toFixed(3)})`,
      };
    }
    return {
      base: '#94a3b8',
      mid: '#e2e8f0',
      tip: '#ffffff',
      gem: tier === 3 ? '#f59e0b' : '#22c55e',
      glow: 'rgba(226, 232, 240, 0.35)',
      trail: (a) => `rgba(226, 232, 240, ${a.toFixed(3)})`,
    };
  }

  private drawOverlayInteractionLayer(
    ctx: CanvasRenderingContext2D,
    state: Readonly<GameState>,
    drag: DragState | null,
    meteorAim: Point | null,
  ): void {
    if (drag && this.level) {
      const pet = state.pets.find((p) => p.id === drag.petId);
      if (pet) {
        if (pet.slotId !== null) {
          const origin = this.level.slots[pet.slotId];
          ctx.save();
          ctx.setLineDash([6, 5]);
          ctx.strokeStyle = 'rgba(254, 240, 138, 0.75)';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(origin.x, origin.y);
          ctx.lineTo(drag.pointerPos.x, drag.pointerPos.y);
          ctx.stroke();
          ctx.restore();
        }
        ctx.save();
        ctx.globalAlpha = 0.88;
        this.drawPetSprite(ctx, pet, drag.pointerPos.x, drag.pointerPos.y - 8, 66);
        ctx.restore();
      }
    }

    if (meteorAim) {
      const radius = SKILL_SPECS.meteor.radius!;
      const valid =
        meteorAim.x >= 0 &&
        meteorAim.x <= VIEWBOX_WIDTH &&
        meteorAim.y >= 0 &&
        meteorAim.y <= MAP_HEIGHT;

      ctx.save();
      ctx.beginPath();
      ctx.arc(meteorAim.x, meteorAim.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = valid ? 'rgba(239, 68, 68, 0.16)' : 'rgba(100, 116, 139, 0.18)';
      ctx.fill();
      ctx.setLineDash([10, 6]);
      ctx.lineDashOffset = -this.animTime * 36;
      ctx.strokeStyle = valid ? '#fbbf24' : '#94a3b8';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.setLineDash([]);

      if (valid) {
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(meteorAim.x - 18, meteorAim.y);
        ctx.lineTo(meteorAim.x + 18, meteorAim.y);
        ctx.moveTo(meteorAim.x, meteorAim.y - 18);
        ctx.lineTo(meteorAim.x, meteorAim.y + 18);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(meteorAim.x, meteorAim.y, 10, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.strokeStyle = '#f87171';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(meteorAim.x, meteorAim.y, 18, 0, Math.PI * 2);
        ctx.moveTo(meteorAim.x - 12, meteorAim.y - 12);
        ctx.lineTo(meteorAim.x + 12, meteorAim.y + 12);
        ctx.stroke();
        ctx.font = '800 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fecaca';
        ctx.fillText('仅限战区内释放', meteorAim.x, meteorAim.y - 26);
      }
      ctx.restore();
    }
  }

  private drawVfxAndTextsLayer(ctx: CanvasRenderingContext2D): void {
    for (const b of this.bursts) {
      const p = Math.min(1, b.age / b.ttl);
      const inv = 1 - p;
      ctx.save();

      if (b.kind === 'meteor') {
        if (p < 0.35) {
          const t = p / 0.35;
          const fx = b.x + (1 - t) * 140;
          const fy = b.y - (1 - t) * 220;
          ctx.strokeStyle = 'rgba(251, 146, 60, 0.85)';
          ctx.lineWidth = 10 * (1 - t * 0.4);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(fx + 35, fy - 55);
          ctx.lineTo(fx, fy);
          ctx.stroke();
          ctx.fillStyle = '#fef08a';
          ctx.beginPath();
          ctx.arc(fx, fy, 16, 0, Math.PI * 2);
          ctx.fill();
        }
        const r = b.radius * (0.25 + 0.75 * p);
        const blast = ctx.createRadialGradient(b.x, b.y, 8, b.x, b.y, r);
        blast.addColorStop(0, `rgba(254, 240, 138, ${(0.75 * inv).toFixed(3)})`);
        blast.addColorStop(0.55, `rgba(249, 115, 22, ${(0.55 * inv).toFixed(3)})`);
        blast.addColorStop(1, 'rgba(220, 38, 38, 0)');
        ctx.fillStyle = blast;
        ctx.beginPath();
        ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = `rgba(253, 224, 71, ${(0.9 * inv).toFixed(3)})`;
        ctx.lineWidth = 4 * inv;
        ctx.stroke();
      } else if (b.kind === 'knockback') {
        const r = b.radius * p;
        ctx.strokeStyle = `rgba(251, 191, 36, ${(0.8 * inv).toFixed(3)})`;
        ctx.lineWidth = 8 * inv;
        ctx.beginPath();
        ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
        ctx.stroke();
      } else if (b.kind === 'vineBind') {
        ctx.strokeStyle = `rgba(74, 222, 128, ${(0.9 * inv).toFixed(3)})`;
        ctx.lineWidth = 4 * inv;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.radius * (0.4 + 0.6 * p), 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = `rgba(192, 132, 252, ${(0.85 * inv).toFixed(3)})`;
        ctx.lineWidth = 2.5 * inv;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.radius * p, 0, Math.PI * 2);
        ctx.stroke();
      } else if (b.kind === 'revivePulse' || b.kind === 'reviveBurst') {
        const r = b.radius * (0.25 + 0.75 * p);
        const grad = ctx.createRadialGradient(b.x, b.y, 4, b.x, b.y, r);
        grad.addColorStop(0, `rgba(245, 208, 254, ${(0.75 * inv).toFixed(3)})`);
        grad.addColorStop(0.65, `rgba(147, 51, 234, ${(0.5 * inv).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(88, 28, 135, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = `rgba(232, 121, 249, ${(0.95 * inv).toFixed(3)})`;
        ctx.lineWidth = (b.kind === 'reviveBurst' ? 5 : 3) * inv;
        ctx.stroke();
      } else if (b.kind === 'enhanceOk' || b.kind === 'enhanceMut') {
        const pillarW = (b.kind === 'enhanceMut' ? 56 : 42) * (0.6 + 0.4 * inv);
        const pillarH = 120 * (0.5 + 0.5 * p);
        const colTop = b.kind === 'enhanceMut' ? 'rgba(192, 132, 252, 0)' : 'rgba(253, 224, 71, 0)';
        const colBot =
          b.kind === 'enhanceMut'
            ? `rgba(232, 121, 249, ${(0.7 * inv).toFixed(3)})`
            : `rgba(250, 204, 21, ${(0.7 * inv).toFixed(3)})`;
        const grad = ctx.createLinearGradient(b.x, b.y - pillarH, b.x, b.y + 18);
        grad.addColorStop(0, colTop);
        grad.addColorStop(1, colBot);
        ctx.fillStyle = grad;
        ctx.fillRect(b.x - pillarW * 0.5, b.y - pillarH, pillarW, pillarH + 18);

        ctx.strokeStyle =
          b.kind === 'enhanceMut'
            ? `rgba(245, 208, 254, ${(0.95 * inv).toFixed(3)})`
            : `rgba(254, 240, 138, ${(0.95 * inv).toFixed(3)})`;
        ctx.lineWidth = 3.5 * inv;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.radius * p, 0, Math.PI * 2);
        ctx.stroke();
      } else if (b.kind === 'enhanceFail' || b.kind === 'eggMiss') {
        ctx.fillStyle = `rgba(148, 163, 184, ${(0.45 * inv).toFixed(3)})`;
        for (let i = 0; i < 6; i += 1) {
          const ang = (i * Math.PI) / 3 + p * 0.6;
          const dist = b.radius * 0.65 * p;
          ctx.beginPath();
          ctx.arc(b.x + Math.cos(ang) * dist, b.y + Math.sin(ang) * dist - p * 12, 9 * inv, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (b.kind === 'critSpark') {
        ctx.strokeStyle = `rgba(254, 240, 138, ${(0.95 * inv).toFixed(3)})`;
        ctx.lineWidth = 2.6 * inv;
        const r = b.radius * (0.4 + 0.6 * p);
        for (let i = 0; i < 4; i += 1) {
          const ang = (i * Math.PI) / 2 + Math.PI / 4;
          ctx.beginPath();
          ctx.moveTo(b.x + Math.cos(ang) * r * 0.3, b.y + Math.sin(ang) * r * 0.3);
          ctx.lineTo(b.x + Math.cos(ang) * r, b.y + Math.sin(ang) * r);
          ctx.stroke();
        }
      } else {
        ctx.strokeStyle = `rgba(253, 224, 71, ${(0.9 * inv).toFixed(3)})`;
        ctx.lineWidth = 4 * inv;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.radius * p, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.restore();
    }

    for (const t of this.floatingTexts) {
      const p = Math.min(1, t.age / t.ttl);
      const alpha = p < 0.7 ? 1 : (1 - p) / 0.3;
      const scale = t.isCrit ? (p < 0.16 ? 0.7 + (p / 0.16) * 0.55 : 1.15 - p * 0.15) : 1;

      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.translate(t.x, t.y);
      ctx.scale(scale, scale);
      ctx.font = `900 ${t.size}px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = t.isCrit ? 4.2 : 3;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = t.stroke;
      ctx.strokeText(t.text, 0, 0);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, 0, 0);
      ctx.restore();
    }
  }

  private drawHealthBar(
    ctx: CanvasRenderingContext2D,
    cx: number,
    y: number,
    width: number,
    height: number,
    ratio: number,
    fillColor: string,
    borderColor: string,
  ): void {
    const clamped = Math.max(0, Math.min(1, ratio));
    const x = cx - width * 0.5;
    ctx.save();
    ctx.fillStyle = borderColor;
    ctx.beginPath();
    ctx.roundRect(x - 1, y - 1, width + 2, height + 2, 3);
    ctx.fill();

    ctx.fillStyle = '#451a03';
    ctx.fillRect(x, y, width, height);

    ctx.fillStyle = fillColor;
    ctx.fillRect(x, y, width * clamped, height);
    ctx.restore();
  }

  private computeBenchPositions(count: number): Point[] {
    if (count <= 0) return [];
    const usableW = VIEWBOX_WIDTH - 96;
    const spacing = Math.min(68, usableW / Math.max(1, count));
    const totalW = spacing * (count - 1);
    const startX = VIEWBOX_WIDTH * 0.5 - totalW * 0.5;
    const out: Point[] = [];
    for (let i = 0; i < count; i += 1) {
      out.push({ x: startX + i * spacing, y: BENCH_SLOT_Y });
    }
    return out;
  }

  private buildPathSegments(points: PathWaypoint[]): PolySegment[] {
    const segs: PolySegment[] = [];
    let dist = 0;
    for (let i = 1; i < points.length; i += 1) {
      const a = points[i - 1];
      const b = points[i];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      segs.push({
        x0: a.x,
        y0: a.y,
        x1: b.x,
        y1: b.y,
        startDist: dist,
        endDist: dist + len,
        dx: b.x - a.x,
      });
      dist += len;
    }
    return segs;
  }

  private getPathHorizontalDir(routeId: RouteId, distance: number): number {
    const segs = this.pathSegmentsByRoute[routeId];
    for (const seg of segs) {
      if (distance <= seg.endDist) {
        if (Math.abs(seg.dx) > 1) {
          return seg.dx > 0 ? 1 : -1;
        }
        return 1;
      }
    }
    return 1;
  }

  private drawProceduralRoad(
    ctx: CanvasRenderingContext2D,
    pts: PathWaypoint[],
    roadWidth: number,
    isFrost: boolean,
    isHigh: boolean,
  ): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const trace = () => {
      ctx.beginPath();
      pts.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
    };

    trace();
    ctx.strokeStyle = isFrost ? '#4f687c' : '#654223';
    ctx.lineWidth = roadWidth + 10;
    ctx.stroke();

    trace();
    ctx.strokeStyle = isFrost ? (isHigh ? '#e5f0f7' : '#d2e2ed') : isHigh ? '#f5e2bc' : '#e6cca0';
    ctx.lineWidth = roadWidth + 4;
    ctx.stroke();

    trace();
    ctx.strokeStyle = isFrost ? (isHigh ? '#b2cade' : '#94afc2') : isHigh ? '#d9af77' : '#c4965f';
    ctx.lineWidth = roadWidth;
    ctx.stroke();

    // Flagstone seam ticks
    ctx.strokeStyle = isFrost ? 'rgba(66, 88, 108, 0.34)' : 'rgba(104, 68, 32, 0.34)';
    ctx.lineWidth = 1.6;
    for (let i = 1; i < pts.length; i += 1) {
      const a = pts[i - 1];
      const b = pts[i];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const ux = (b.x - a.x) / Math.max(1, len);
      const uy = (b.y - a.y) / Math.max(1, len);
      const nx = -uy;
      const ny = ux;
      for (let d = 22; d < len - 14; d += 26) {
        const cx = a.x + ux * d;
        const cy = a.y + uy * d;
        ctx.beginPath();
        ctx.moveTo(cx - nx * 18, cy - ny * 18);
        ctx.lineTo(cx + nx * 18, cy + ny * 18);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawProceduralStairs(
    ctx: CanvasRenderingContext2D,
    from: Point,
    to: Point,
    roadWidth: number,
    isFrost: boolean,
  ): void {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy);
    if (len < 1) return;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const halfW = roadWidth * 0.54;
    const wallHalf = halfW + 4;

    ctx.save();
    ctx.fillStyle = isFrost ? '#7d97aa' : '#9a8b78';
    ctx.strokeStyle = '#3a3028';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(from.x - nx * wallHalf, from.y - ny * wallHalf);
    ctx.lineTo(to.x - nx * wallHalf, to.y - ny * wallHalf);
    ctx.lineTo(to.x + nx * wallHalf, to.y + ny * wallHalf);
    ctx.lineTo(from.x + nx * wallHalf, from.y + ny * wallHalf);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    const steps = 6;
    for (let i = 0; i < steps; i += 1) {
      const t0 = i / steps;
      const t1 = (i + 1) / steps;
      const x0 = from.x + dx * t0;
      const y0 = from.y + dy * t0;
      const x1 = from.x + dx * t1;
      const y1 = from.y + dy * t1;
      ctx.fillStyle = isFrost
        ? i % 2 === 0
          ? '#d6e5f0'
          : '#bfd3e3'
        : i % 2 === 0
          ? '#d9cfbe'
          : '#c7baa5';
      ctx.beginPath();
      ctx.moveTo(x0 - nx * halfW, y0 - ny * halfW);
      ctx.lineTo(x1 - nx * halfW, y1 - ny * halfW);
      ctx.lineTo(x1 + nx * halfW, y1 + ny * halfW);
      ctx.lineTo(x0 + nx * halfW, y0 + ny * halfW);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#53483e';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Renders a warm Kingdom-Rush-inspired hand-drawn offscreen dual-path elevation map
   * for Levels 2 & 3 (classic procedural maps with plateau, rocky cliffs, and stone stairs).
   */
  private renderProceduralMap(level: LevelConfig): HTMLCanvasElement {
    const off = document.createElement('canvas');
    off.width = VIEWBOX_WIDTH * 2;
    off.height = MAP_HEIGHT * 2;
    const ctx = off.getContext('2d')!;
    ctx.scale(2, 2);

    const isFrost = level.theme === 'frost';
    const isWoodland = level.theme === 'woodland';
    const bgTop = isFrost ? '#b2cee0' : isWoodland ? '#70a054' : '#cda96a';
    const bgBot = isFrost ? '#93b6cc' : isWoodland ? '#5a8642' : '#b28949';
    const grad = ctx.createLinearGradient(0, 0, 0, MAP_HEIGHT);
    grad.addColorStop(0, bgTop);
    grad.addColorStop(1, bgBot);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, VIEWBOX_WIDTH, MAP_HEIGHT);

    // Subtle organic valley tonal patches
    ctx.fillStyle = isFrost ? 'rgba(255, 255, 255, 0.22)' : 'rgba(130, 92, 42, 0.14)';
    for (const [px, py, rx, ry] of [
      [85, 160, 120, 90],
      [510, 210, 110, 100],
      [100, 580, 130, 95],
      [485, 620, 115, 85],
    ]) {
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // 1. Lower valley road
    this.drawProceduralRoad(ctx, level.routes.lower, level.roadWidth, isFrost, false);

    // 2. Elevated plateau with cliff wall & rocky side slope
    const plat = level.plateau;
    const { x: px, y: py, width: pw, height: ph, cliffHeight: ch, sideSlope } = plat;
    const sw = sideSlope.width;
    const isWest = sideSlope.side === 'west';

    // Ground cast shadow under cliff
    ctx.save();
    ctx.fillStyle = 'rgba(25, 20, 16, 0.25)';
    ctx.beginPath();
    ctx.roundRect(
      isWest ? px - sw - 6 : px - 4,
      py + ph + ch - 4,
      pw + sw + 10,
      14,
      8,
    );
    ctx.fill();

    // Side escarpment slope
    ctx.fillStyle = isFrost ? '#6e879c' : '#8a6845';
    ctx.strokeStyle = isFrost ? '#3f5466' : '#4a341f';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    if (isWest) {
      ctx.moveTo(px, py + 6);
      ctx.lineTo(px, py + ph);
      ctx.lineTo(px - sw, py + ph + ch * 0.85);
      ctx.lineTo(px - sw, py + 14);
    } else {
      ctx.moveTo(px + pw, py + 6);
      ctx.lineTo(px + pw + sw, py + 14);
      ctx.lineTo(px + pw + sw, py + ph + ch * 0.85);
      ctx.lineTo(px + pw, py + ph);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // South vertical cliff wall
    ctx.fillStyle = isFrost ? '#5c758a' : '#7a5939';
    ctx.beginPath();
    ctx.moveTo(px, py + ph);
    ctx.lineTo(px + pw, py + ph);
    ctx.lineTo(isWest ? px + pw : px + pw + sw, py + ph + ch);
    ctx.lineTo(isWest ? px - sw : px, py + ph + ch);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Vertical rock cracks along south cliff
    ctx.strokeStyle = isFrost ? 'rgba(35, 50, 64, 0.45)' : 'rgba(54, 34, 18, 0.45)';
    ctx.lineWidth = 1.6;
    for (const frac of [0.15, 0.32, 0.5, 0.68, 0.84]) {
      const cx = px + pw * frac;
      ctx.beginPath();
      ctx.moveTo(cx, py + ph + 2);
      ctx.lineTo(cx - 3, py + ph + ch - 2);
      ctx.stroke();
    }

    // Elevated sunny plateau top
    const platGrad = ctx.createLinearGradient(px, py, px, py + ph);
    platGrad.addColorStop(0, isFrost ? '#e3f0f8' : isWoodland ? '#94c46a' : '#edd59c');
    platGrad.addColorStop(1, isFrost ? '#cce0ee' : isWoodland ? '#82b45a' : '#dec07f');
    ctx.fillStyle = platGrad;
    ctx.strokeStyle = isFrost ? '#547188' : isWoodland ? '#56763e' : '#6e4e2a';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(px, py, pw, ph, 12);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 3. Upper route road (high segments on plateau + exit valley rejoin)
    const upperPts = level.routes.upper;
    const upperHigh = upperPts.slice(2, 9);
    const upperExit = upperPts.slice(9);
    if (upperExit.length >= 2) {
      this.drawProceduralRoad(ctx, upperExit, level.roadWidth, isFrost, false);
    }
    this.drawProceduralRoad(ctx, upperHigh, level.roadWidth, isFrost, true);

    // 4. Entry & exit stone stairs
    this.drawProceduralStairs(ctx, plat.entryStairs.from, plat.entryStairs.to, level.roadWidth, isFrost);
    this.drawProceduralStairs(ctx, plat.exitStairs.from, plat.exitStairs.to, level.roadWidth, isFrost);

    // 5. Cave portal at start
    const start = level.routes.lower[0];
    ctx.save();
    ctx.fillStyle = '#3b2c4a';
    ctx.strokeStyle = '#1f1629';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(start.x, start.y, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#7e22ce';
    ctx.beginPath();
    ctx.arc(start.x, start.y, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 6. Fantasy castle gate at end
    const end = level.routes.lower[level.routes.lower.length - 1];
    ctx.save();
    ctx.fillStyle = isFrost ? '#cbd5e1' : '#d6cfc4';
    ctx.strokeStyle = '#3b2c20';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(end.x - 30, end.y - 22, 60, 44, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#7c4a26';
    ctx.beginPath();
    ctx.arc(end.x, end.y + 6, 13, Math.PI, 0);
    ctx.lineTo(end.x + 13, end.y + 22);
    ctx.lineTo(end.x - 13, end.y + 22);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 7. Circular stone tower pads
    for (const slot of level.slots) {
      ctx.save();
      ctx.fillStyle = 'rgba(30, 20, 12, 0.24)';
      ctx.beginPath();
      ctx.arc(slot.x, slot.y + 3, level.slotRadius, 0, Math.PI * 2);
      ctx.fill();

      const isHigh = slot.elevation === 1;
      ctx.fillStyle = isFrost
        ? isHigh
          ? '#e8f1f7'
          : '#cbd9e4'
        : isHigh
          ? '#e4dccb'
          : '#cdc6b8';
      ctx.strokeStyle = isHigh ? '#66523a' : '#4a453f';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(slot.x, slot.y, level.slotRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isFrost ? '#f2f7fa' : '#f0eadc';
      ctx.beginPath();
      ctx.arc(slot.x, slot.y, level.slotRadius * 0.74, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    return off;
  }
}
