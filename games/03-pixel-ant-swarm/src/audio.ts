import type { SimEvent } from './types.ts';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted: boolean;
  private lastBiteAt = 0;
  private lastDeliverAt = 0;
  private pitchStep = 0;

  constructor(muted = false) {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (!muted) this.unlock();
  }

  public unlock(): void {
    if (this.muted) return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    endFreq?: number,
    delay = 0,
  ): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public handleEvents(events: SimEvent[]): void {
    if (this.muted || !this.ctx || events.length === 0) return;
    const nowMs = performance.now();

    for (const ev of events) {
      switch (ev.type) {
        case 'deploy':
          this.tone(360, 0.09, 'triangle', 0.14, 540);
          break;
        case 'deploy_blocked':
        case 'linked_blocked':
          this.tone(170, 0.12, 'sawtooth', 0.09, 120);
          break;
        case 'pixel_bite': {
          if (nowMs - this.lastBiteAt > 46) {
            this.lastBiteAt = nowMs;
            const scale = [523, 587, 659, 784, 880, 1046];
            const f = scale[this.pitchStep % scale.length];
            this.pitchStep++;
            this.tone(f, 0.055, 'sine', 0.055, f * 1.18);
          }
          break;
        }
        case 'ant_deliver': {
          if (nowMs - this.lastDeliverAt > 75) {
            this.lastDeliverAt = nowMs;
            this.tone(420, 0.05, 'triangle', 0.04, 620);
          }
          break;
        }
        case 'slot_cleared':
          this.tone(587, 0.09, 'triangle', 0.12, 880);
          this.tone(880, 0.12, 'sine', 0.1, 1174, 0.06);
          break;
        case 'powerup':
          this.tone(440, 0.1, 'triangle', 0.13, 660);
          this.tone(660, 0.14, 'triangle', 0.12, 990, 0.07);
          break;
        case 'victory':
          [523, 659, 784, 1046].forEach((f, idx) => {
            this.tone(f, 0.22, 'triangle', 0.13, f * 1.02, idx * 0.09);
          });
          break;
        case 'defeat':
          this.tone(320, 0.18, 'sawtooth', 0.09, 220);
          this.tone(220, 0.26, 'sawtooth', 0.09, 150, 0.16);
          break;
        default:
          break;
      }
    }
  }
}
