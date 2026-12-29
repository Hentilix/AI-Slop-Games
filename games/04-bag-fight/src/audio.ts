import type { ItemDefId, SimEvent } from './types';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted: boolean;
  private lastHitTime = 0;

  constructor(muted = false) {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public unlock(): void {
    if (this.muted || typeof window === 'undefined') return;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AC) {
        this.ctx = new AC();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private tone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType = 'triangle',
    gainPeak = 0.12,
    delay = 0,
  ): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;

    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(40, freqStart), now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playPickup(): void {
    this.tone(240, 340, 0.06, 'sine', 0.08);
  }

  public playPlace(): void {
    this.tone(220, 150, 0.07, 'triangle', 0.1);
  }

  public playRotate(): void {
    this.tone(520, 660, 0.05, 'sine', 0.07);
  }

  public playError(): void {
    this.tone(180, 120, 0.1, 'sawtooth', 0.07);
  }

  public playMerge(): void {
    this.tone(523.25, 523.25, 0.12, 'triangle', 0.13, 0);
    this.tone(659.25, 659.25, 0.13, 'triangle', 0.13, 0.07);
    this.tone(783.99, 1046.5, 0.22, 'sine', 0.15, 0.14);
  }

  public playBuy(): void {
    this.tone(680, 920, 0.09, 'sine', 0.1);
  }

  public playSell(): void {
    this.tone(860, 560, 0.08, 'triangle', 0.09);
    this.tone(1020, 760, 0.09, 'sine', 0.08, 0.05);
  }

  public playExpand(): void {
    this.tone(420, 640, 0.12, 'triangle', 0.11);
    this.tone(640, 860, 0.14, 'sine', 0.1, 0.07);
  }

  public playAttack(defId: ItemDefId): void {
    switch (defId) {
      case 'dagger':
        this.tone(740, 360, 0.05, 'sine', 0.06);
        break;
      case 'sword':
        this.tone(320, 120, 0.11, 'sawtooth', 0.08);
        break;
      case 'bow':
        this.tone(480, 820, 0.07, 'triangle', 0.07);
        break;
      case 'frost':
        this.tone(920, 1340, 0.12, 'sine', 0.07);
        break;
      case 'blunderbuss':
        this.tone(160, 58, 0.14, 'sawtooth', 0.11);
        break;
      default:
        this.tone(400, 300, 0.06, 'triangle', 0.06);
    }
  }

  public playEvents(events: SimEvent[]): void {
    if (this.muted || events.length === 0) return;

    for (const ev of events) {
      switch (ev.type) {
        case 'merge':
          this.playMerge();
          break;
        case 'expand':
          this.playExpand();
          break;
        case 'buy':
          this.playBuy();
          break;
        case 'sell':
          this.playSell();
          break;
        case 'refresh':
          this.tone(420, 580, 0.07, 'sine', 0.07);
          break;
        case 'attack':
          this.playAttack(ev.defId);
          break;
        case 'shield':
          this.tone(360, 520, 0.11, 'triangle', 0.08);
          break;
        case 'hit': {
          const now = performance.now();
          if (now - this.lastHitTime > 60) {
            this.lastHitTime = now;
            this.tone(ev.crit ? 680 : 280, ev.crit ? 420 : 150, 0.05, 'square', 0.045);
          }
          break;
        }
        case 'enemy_die':
          this.tone(ev.isBoss ? 220 : 340, ev.isBoss ? 70 : 120, ev.isBoss ? 0.35 : 0.1, 'sawtooth', 0.08);
          break;
        case 'hero_hit':
          if (ev.damage > 0) {
            this.tone(150, 75, 0.14, 'sawtooth', 0.11);
          } else {
            this.tone(440, 620, 0.08, 'triangle', 0.07);
          }
          break;
        case 'wave_start':
          this.tone(260, 390, 0.16, 'triangle', 0.11, 0);
          this.tone(390, 520, 0.2, 'triangle', 0.11, 0.12);
          break;
        case 'wave_clear':
          this.tone(523.25, 523.25, 0.12, 'triangle', 0.12, 0);
          this.tone(659.25, 659.25, 0.12, 'triangle', 0.12, 0.09);
          this.tone(783.99, 1046.5, 0.24, 'sine', 0.14, 0.18);
          break;
        case 'victory':
          this.tone(523.25, 523.25, 0.15, 'triangle', 0.14, 0);
          this.tone(659.25, 659.25, 0.15, 'triangle', 0.14, 0.12);
          this.tone(783.99, 783.99, 0.15, 'triangle', 0.14, 0.24);
          this.tone(1046.5, 1046.5, 0.36, 'sine', 0.16, 0.36);
          break;
        case 'defeat':
          this.tone(340, 260, 0.2, 'sawtooth', 0.1, 0);
          this.tone(250, 140, 0.32, 'sawtooth', 0.1, 0.18);
          break;
        default:
          break;
      }
    }
  }
}
