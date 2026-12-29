import { getCounts, getPinSegment } from './sim.ts';
import type {
  BoulderState,
  GoblinState,
  HeroState,
  Particle,
  PinState,
  SimState,
  WallSegment,
} from './types.ts';

export interface RenderOptions {
  hoveredPinId: string | null;
  hintPinId: string | null;
}

export class DungeonRenderer {
  private ctx: CanvasRenderingContext2D;
  private width: number;
  private brickCanvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement, width: number, height: number) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;
    this.width = width;
    this.brickCanvas = this.createBrickBackdrop(width, height);
  }

  private createBrickBackdrop(w: number, h: number): HTMLCanvasElement {
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const c = off.getContext('2d')!;

    // Deep dungeon base gradient
    const bg = c.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#181222');
    bg.addColorStop(0.5, '#130e1c');
    bg.addColorStop(1, '#0d0914');
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);

    // Subtle stone bricks
    const bw = 42;
    const bh = 24;
    for (let row = 0; row < Math.ceil(h / bh); row++) {
      const offsetX = row % 2 === 0 ? 0 : -bw / 2;
      for (let col = 0; col <= Math.ceil(w / bw) + 1; col++) {
        const bx = offsetX + col * bw;
        const by = row * bh;
        const hash = Math.sin(row * 12.9898 + col * 78.233) * 43758.5453;
        const frac = hash - Math.floor(hash);
        const shade = 22 + Math.floor(frac * 14);
        c.fillStyle = `rgba(${shade + 10}, ${shade + 4}, ${shade + 20}, 0.55)`;
        c.fillRect(bx + 1.5, by + 1.5, bw - 3, bh - 3);
      }
    }

    // Vignette
    const vig = c.createRadialGradient(
      w * 0.5,
      h * 0.48,
      w * 0.25,
      w * 0.5,
      h * 0.5,
      h * 0.65,
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.58)');
    c.fillStyle = vig;
    c.fillRect(0, 0, w, h);

    return off;
  }

  public render(state: SimState, opts: RenderOptions): void {
    const ctx = this.ctx;
    ctx.save();

    // Screen shake
    if (state.screenShake > 0.1) {
      const sx = Math.sin(state.time * 55) * state.screenShake;
      const sy = Math.cos(state.time * 48) * state.screenShake * 0.7;
      ctx.translate(sx, sy);
    }

    // 1. Dungeon stone backdrop
    ctx.drawImage(this.brickCanvas, 0, 0);

    // 2. Wall torches with warm flickering light
    const torches = state.level.torches ?? [
      { x: 38, y: 420 },
      { x: 382, y: 420 },
    ];
    for (let i = 0; i < torches.length; i++) {
      this.drawTorch(ctx, torches[i].x, torches[i].y, state.time + i * 1.9);
    }

    // 3. Substances (particles)
    this.drawParticles(ctx, state.particles, state.time);

    // 4. Boulders
    for (const b of state.boulders) {
      this.drawBoulder(ctx, b);
    }

    // 5. Goblins & Hero
    for (const g of state.goblins) {
      this.drawGoblin(ctx, g, state.time);
    }
    this.drawHero(ctx, state.hero, state.status, state.time);

    // 6. Stone dungeon walls
    this.drawWalls(ctx, state.walls);

    // 7. Interactive Golden Pins
    for (const pin of state.pins) {
      if (pin.state === 'removed') continue;
      this.drawPin(
        ctx,
        pin,
        pin.id === opts.hoveredPinId,
        pin.id === opts.hintPinId,
        state.time,
      );
    }

    // 8. Visual FX (steam, sparks, coins, poofs)
    this.drawFx(ctx, state);

    // 9. In-world HUD progress strip (Gold & Goblins)
    this.drawStatusStrip(ctx, state);

    ctx.restore();
  }

  private drawTorch(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    t: number,
  ): void {
    const flicker = 0.9 + Math.sin(t * 11) * 0.06 + Math.cos(t * 19) * 0.04;

    // Warm radial glow
    const glow = ctx.createRadialGradient(x, y - 6, 4, x, y - 6, 86 * flicker);
    glow.addColorStop(0, 'rgba(255, 178, 66, 0.36)');
    glow.addColorStop(0.45, 'rgba(255, 110, 32, 0.14)');
    glow.addColorStop(1, 'rgba(255, 80, 20, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y - 6, 86 * flicker, 0, Math.PI * 2);
    ctx.fill();

    // Bracket & wooden handle
    ctx.fillStyle = '#5c4033';
    ctx.fillRect(x - 3, y, 6, 18);
    ctx.fillStyle = '#8b8399';
    ctx.fillRect(x - 5, y + 3, 10, 4);

    // Flame
    ctx.beginPath();
    ctx.moveTo(x - 6, y);
    ctx.quadraticCurveTo(x - 7, y - 12 * flicker, x, y - 19 * flicker);
    ctx.quadraticCurveTo(x + 7, y - 12 * flicker, x + 6, y);
    ctx.closePath();
    ctx.fillStyle = '#ff7b24';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(x, y - 5, 3.5 * flicker, 0, Math.PI * 2);
    ctx.fillStyle = '#fff0a6';
    ctx.fill();
  }

  private drawWalls(ctx: CanvasRenderingContext2D, walls: WallSegment[]): void {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Drop shadow
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    for (const w of walls) {
      const th = (w.thickness ?? 7) * 2;
      ctx.lineWidth = th + 4;
      ctx.beginPath();
      ctx.moveTo(w.x1, w.y1 + 3);
      ctx.lineTo(w.x2, w.y2 + 3);
      ctx.stroke();
    }

    // Outer dark mortar rim
    ctx.strokeStyle = '#2d2438';
    for (const w of walls) {
      const th = (w.thickness ?? 7) * 2;
      ctx.lineWidth = th + 2;
      ctx.beginPath();
      ctx.moveTo(w.x1, w.y1);
      ctx.lineTo(w.x2, w.y2);
      ctx.stroke();
    }

    // Main carved stone body
    ctx.strokeStyle = '#5a4e6b';
    for (const w of walls) {
      const th = (w.thickness ?? 7) * 2;
      ctx.lineWidth = th - 2;
      ctx.beginPath();
      ctx.moveTo(w.x1, w.y1);
      ctx.lineTo(w.x2, w.y2);
      ctx.stroke();
    }

    // Top beveled highlight
    ctx.strokeStyle = 'rgba(218, 206, 238, 0.28)';
    for (const w of walls) {
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(w.x1, w.y1 - 2.5);
      ctx.lineTo(w.x2, w.y2 - 2.5);
      ctx.stroke();
    }
  }

  private drawParticles(
    ctx: CanvasRenderingContext2D,
    particles: Particle[],
    time: number,
  ): void {
    // Soft glow pass for lava
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (p.kind !== 'lava') continue;
      ctx.fillStyle = 'rgba(255, 84, 24, 0.26)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius * 1.9, 0, Math.PI * 2);
      ctx.fill();
    }

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (p.kind === 'lava') {
        const pulse = 0.85 + Math.sin(time * 7 + p.phase) * 0.15;
        ctx.fillStyle = '#e83b14';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius * 1.05, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = pulse > 0.92 ? '#ffe066' : '#ff922b';
        ctx.beginPath();
        ctx.arc(p.x - 1.2, p.y - 1.4, p.radius * 0.55, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'water') {
        ctx.fillStyle = 'rgba(34, 158, 235, 0.88)';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius * 1.08, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(186, 240, 255, 0.78)';
        ctx.beginPath();
        ctx.arc(p.x - 1.8, p.y - 2, p.radius * 0.38, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'obsidian') {
        ctx.fillStyle = '#241b35';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius * 1.02, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#5c4b7d';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.fillStyle = 'rgba(176, 152, 230, 0.45)';
        ctx.beginPath();
        ctx.arc(p.x - 1.6, p.y - 1.8, p.radius * 0.34, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'gold') {
        ctx.fillStyle = '#d98c14';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius * 1.04, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ffd54f';
        ctx.beginPath();
        ctx.arc(p.x - 0.5, p.y - 0.6, p.radius * 0.8, 0, Math.PI * 2);
        ctx.fill();

        // Sparkle glint
        if (Math.sin(time * 5 + p.phase) > 0.45) {
          ctx.fillStyle = '#fff9db';
          ctx.beginPath();
          ctx.arc(p.x - 2, p.y - 2.2, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  private drawBoulder(ctx: CanvasRenderingContext2D, b: BoulderState): void {
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.angle);

    // Shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.arc(2, 4, b.radius, 0, Math.PI * 2);
    ctx.fill();

    // Rock body
    const grad = ctx.createRadialGradient(
      -b.radius * 0.3,
      -b.radius * 0.35,
      3,
      0,
      0,
      b.radius,
    );
    grad.addColorStop(0, '#9c92a8');
    grad.addColorStop(0.65, '#645c70');
    grad.addColorStop(1, '#3b3545');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, b.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#26202e';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Cracks so rolling rotation is clearly visible
    ctx.strokeStyle = 'rgba(28, 22, 36, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-8, -6);
    ctx.lineTo(0, -1);
    ctx.lineTo(7, -8);
    ctx.moveTo(0, -1);
    ctx.lineTo(4, 9);
    ctx.moveTo(-10, 5);
    ctx.lineTo(-3, 7);
    ctx.stroke();

    ctx.restore();
  }

  private drawHero(
    ctx: CanvasRenderingContext2D,
    hero: HeroState,
    status: SimState['status'],
    time: number,
  ): void {
    ctx.save();
    const bob =
      status === 'victory'
        ? -Math.abs(Math.sin(time * 9)) * 10
        : hero.alive
          ? Math.sin(time * 4 + hero.walkCycle) * 1.5
          : 0;
    ctx.translate(hero.x, hero.y + bob);

    if (!hero.alive) {
      ctx.rotate(Math.PI * 0.38);
      ctx.globalAlpha = 0.85;
    }

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(0, hero.radius - 1, 14, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Red cape
    ctx.fillStyle = '#c92a2a';
    ctx.beginPath();
    ctx.moveTo(-hero.facing * 4, -6);
    ctx.lineTo(-hero.facing * 18, 12);
    ctx.lineTo(-hero.facing * 4, 13);
    ctx.closePath();
    ctx.fill();

    // Armored tunic
    ctx.fillStyle = '#3b6ea5';
    ctx.beginPath();
    ctx.roundRect(-11, -3, 22, 18, 6);
    ctx.fill();
    ctx.strokeStyle = '#9ec5fe';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Helmet head
    ctx.fillStyle = '#cfd8e3';
    ctx.beginPath();
    ctx.arc(0, -8, 11.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#495057';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Plume
    ctx.fillStyle = '#f03e3e';
    ctx.beginPath();
    ctx.ellipse(-hero.facing * 2, -20, 7, 3.5, -0.25 * hero.facing, 0, Math.PI * 2);
    ctx.fill();

    // Visor & eyes
    ctx.fillStyle = '#212529';
    ctx.fillRect(-7 + hero.facing * 2, -11, 14, 6);
    if (hero.alive) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-4 + hero.facing * 3, -9.5, 3, 3);
      ctx.fillRect(2 + hero.facing * 3, -9.5, 3, 3);
    } else {
      ctx.strokeStyle = '#ff6b6b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-4, -10);
      ctx.lineTo(0, -6);
      ctx.moveTo(0, -10);
      ctx.lineTo(-4, -6);
      ctx.moveTo(2, -10);
      ctx.lineTo(6, -6);
      ctx.moveTo(6, -10);
      ctx.lineTo(2, -6);
      ctx.stroke();
    }

    // Little sword
    ctx.strokeStyle = '#e9ecef';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(hero.facing * 12, 4);
    ctx.lineTo(hero.facing * 19, -8);
    ctx.stroke();
    ctx.strokeStyle = '#f6c453';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(hero.facing * 9, 2);
    ctx.lineTo(hero.facing * 15, 5);
    ctx.stroke();

    ctx.restore();
  }

  private drawGoblin(
    ctx: CanvasRenderingContext2D,
    g: GoblinState,
    time: number,
  ): void {
    if (!g.alive && g.deathTimer > 0.35) return;
    ctx.save();
    const alpha = g.alive ? 1 : Math.max(0, 1 - g.deathTimer / 0.35);
    ctx.globalAlpha = alpha;
    const bounce = g.alive ? Math.abs(Math.sin(time * 5 + g.x * 0.05)) * 2.5 : 0;
    ctx.translate(g.x, g.y - bounce);
    if (!g.alive) ctx.scale(1.2, 0.45);

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(0, g.radius - 1, 13, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Pointy ears
    ctx.fillStyle = '#5c940d';
    ctx.beginPath();
    ctx.moveTo(-10, -8);
    ctx.lineTo(-20, -14);
    ctx.lineTo(-10, -2);
    ctx.moveTo(10, -8);
    ctx.lineTo(20, -14);
    ctx.lineTo(10, -2);
    ctx.fill();

    // Body
    ctx.fillStyle = '#4c3228';
    ctx.beginPath();
    ctx.roundRect(-10, -1, 20, 16, 5);
    ctx.fill();

    // Head
    ctx.fillStyle = '#74b816';
    ctx.beginPath();
    ctx.arc(0, -6, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#2b4706';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Angry eyes
    ctx.fillStyle = '#ffe066';
    ctx.beginPath();
    ctx.arc(-4, -7, 2.8, 0, Math.PI * 2);
    ctx.arc(4, -7, 2.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c92a2a';
    ctx.beginPath();
    ctx.arc(-4, -7, 1.3, 0, Math.PI * 2);
    ctx.arc(4, -7, 1.3, 0, Math.PI * 2);
    ctx.fill();

    // Angry eyebrows & tusks
    ctx.strokeStyle = '#1f3304';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-7, -11);
    ctx.lineTo(-2, -9);
    ctx.moveTo(7, -11);
    ctx.lineTo(2, -9);
    ctx.stroke();

    ctx.fillStyle = '#fff9db';
    ctx.beginPath();
    ctx.moveTo(-4, 0);
    ctx.lineTo(-2, -3);
    ctx.lineTo(0, 0);
    ctx.moveTo(1, 0);
    ctx.lineTo(3, -3);
    ctx.lineTo(5, 0);
    ctx.fill();

    ctx.restore();
  }

  private drawPin(
    ctx: CanvasRenderingContext2D,
    pin: PinState,
    hovered: boolean,
    isHint: boolean,
    time: number,
  ): void {
    const seg = getPinSegment(pin);
    const ringX = seg.x1 + pin.ux * 14;
    const ringY = seg.y1 + pin.uy * 14;

    ctx.save();

    // Hint or hover aura
    if (isHint || hovered) {
      const pulse = 0.6 + Math.sin(time * 8) * 0.4;
      ctx.strokeStyle = isHint
        ? `rgba(76, 201, 240, ${0.45 + pulse * 0.45})`
        : 'rgba(255, 224, 128, 0.55)';
      ctx.lineWidth = isHint ? 17 + pulse * 4 : 16;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(seg.x1, seg.y1);
      ctx.lineTo(seg.x2, seg.y2);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(ringX, ringY, 18 + (isHint ? pulse * 5 : 2), 0, Math.PI * 2);
      ctx.strokeStyle = isHint
        ? `rgba(76, 201, 240, ${0.65 + pulse * 0.35})`
        : 'rgba(255, 224, 128, 0.75)';
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // Shaft drop shadow
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(seg.x1, seg.y1 + 3);
    ctx.lineTo(seg.x2, seg.y2 + 3);
    ctx.stroke();

    // Golden metallic shaft
    ctx.strokeStyle = hovered ? '#ffe066' : '#e0a224';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(seg.x1, seg.y1);
    ctx.lineTo(seg.x2, seg.y2);
    ctx.stroke();

    // Bright specular highlight along shaft
    ctx.strokeStyle = '#fff3b0';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(seg.x1, seg.y1 - 1.5);
    ctx.lineTo(seg.x2, seg.y2 - 1.5);
    ctx.stroke();

    // Collar cap near ring
    ctx.fillStyle = '#b57410';
    ctx.beginPath();
    ctx.arc(seg.x1, seg.y1, 7.5, 0, Math.PI * 2);
    ctx.fill();

    // Circular pull-ring
    ctx.beginPath();
    ctx.arc(ringX, ringY, 13, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(24, 16, 32, 0.65)';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = hovered ? '#fff099' : '#f6c453';
    ctx.stroke();

    // Inner ring shine
    ctx.beginPath();
    ctx.arc(ringX, ringY, 13, -Math.PI * 0.85, -Math.PI * 0.15);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#fff9db';
    ctx.stroke();

    // Hint directional chevron
    if (isHint && pin.state === 'closed') {
      const shift = Math.sin(time * 9) * 4;
      const ax = ringX + pin.ux * (22 + shift);
      const ay = ringY + pin.uy * (22 + shift);
      ctx.fillStyle = '#74e4ff';
      ctx.beginPath();
      ctx.arc(ax, ay, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawFx(ctx: CanvasRenderingContext2D, state: SimState): void {
    for (let i = 0; i < state.fx.length; i++) {
      const f = state.fx[i];
      const t = Math.max(0, f.life / f.maxLife);
      ctx.save();
      ctx.globalAlpha = t;
      if (f.kind === 'steam') {
        ctx.fillStyle = 'rgba(226, 236, 248, 0.65)';
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (f.kind === 'coin') {
        ctx.fillStyle = '#fff3b0';
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (f.kind === 'ember' || f.kind === 'spark') {
        ctx.fillStyle = t > 0.5 ? '#ffe066' : '#ff5924';
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.size, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = '#c8f09c';
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawStatusStrip(ctx: CanvasRenderingContext2D, state: SimState): void {
    const counts = getCounts(state);
    const y = 74;

    ctx.save();
    // Gold progress pill
    const pillW = counts.aliveGoblins > 0 ? 148 : 164;
    const startX = counts.aliveGoblins > 0 ? 64 : (this.width - pillW) / 2;

    ctx.fillStyle = 'rgba(20, 15, 30, 0.82)';
    ctx.strokeStyle = 'rgba(246, 196, 83, 0.42)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(startX, y - 12, pillW, 24, 12);
    ctx.fill();
    ctx.stroke();

    // Progress fill inside pill
    const pct = Math.min(1, state.goldCollected / Math.max(1, state.requiredGold));
    if (pct > 0) {
      ctx.fillStyle = 'rgba(246, 196, 83, 0.28)';
      ctx.beginPath();
      ctx.roundRect(startX + 2, y - 10, (pillW - 4) * pct, 20, 10);
      ctx.fill();
    }

    ctx.font = '700 12px Inter, sans-serif';
    ctx.fillStyle = '#ffe58f';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      `🪙 金币 ${state.goldCollected} / ${state.requiredGold}`,
      startX + pillW / 2,
      y,
    );

    if (counts.aliveGoblins > 0) {
      const gx = startX + pillW + 10;
      const gw = 128;
      ctx.fillStyle = 'rgba(20, 15, 30, 0.82)';
      ctx.strokeStyle = 'rgba(130, 201, 30, 0.45)';
      ctx.beginPath();
      ctx.roundRect(gx, y - 12, gw, 24, 12);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#c0eb75';
      ctx.fillText(`👹 哥布林 ×${counts.aliveGoblins}`, gx + gw / 2, y);
    }
    ctx.restore();
  }
}
