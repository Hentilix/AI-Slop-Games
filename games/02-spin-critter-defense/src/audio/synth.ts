import type { GameEvent } from '../sim/types.ts';

/**
 * Procedural Web Audio synthesizer unlocked on first user gesture.
 * Consumes GameEvent[] from simulation without coupling simulation to browser APIs.
 */
export class SoundSynth {
  private ctx: AudioContext | null = null;
  private unavailable = false;
  private muted = false;
  private lastHitAt = 0;

  public unlock(): void {
    if (this.unavailable) return;
    if (!this.ctx) {
      const host = (typeof window !== 'undefined' ? window : globalThis) as unknown as {
        AudioContext?: typeof AudioContext;
        webkitAudioContext?: typeof AudioContext;
      };
      const AudioCtx = host.AudioContext || host.webkitAudioContext;
      if (!AudioCtx) {
        this.unavailable = true;
        return;
      }
      try {
        this.ctx = new AudioCtx();
      } catch {
        this.ctx = null;
        this.unavailable = true;
        return;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      try {
        const result = this.ctx.resume();
        if (result && typeof result.catch === 'function') {
          result.catch(() => {
            this.unavailable = true;
          });
        }
      } catch {
        this.unavailable = true;
      }
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  public consumeEvents(events: GameEvent[]): void {
    if (this.muted || this.unavailable || !this.ctx || this.ctx.state !== 'running') return;
    for (const ev of events) {
      switch (ev.type) {
        case 'bladeHit':
          this.playBladeHit(ev.petTier, ev.targetKind === 'egg', ev.isCrit);
          break;
        case 'enemyKilled':
          this.playEnemyKill(ev.kind === 'boss');
          break;
        case 'enemyReviving':
          this.playChime([196, 233.08, 293.66], 0.055, 'sawtooth', 0.075);
          break;
        case 'enemyRevived':
          this.playChime([220, 277.18, 329.63, 440], 0.04, 'sawtooth', 0.09);
          break;
        case 'towerBound':
          this.playChime([311.13, 246.94, 185], 0.045, 'sawtooth', 0.075);
          break;
        case 'towerUnbound':
          this.playChime(
            ev.reason === 'caster_killed' ? [440, 587.33, 783.99] : [392, 523.25],
            0.038,
            'triangle',
            0.075,
          );
          break;
        case 'waveCleared':
          this.playChime([587.33, 739.99, 880, 1174.66], 0.045, 'triangle', 0.085);
          break;
        case 'eggHatched':
          this.playChime([523.25, 659.25, 783.99, 1046.5], 0.045, 'triangle', 0.08);
          break;
        case 'eggMissed':
          this.playTone(260, 140, 0.1, 'triangle', 0.05);
          break;
        case 'petMerged':
          this.playChime([392, 523.25, 659.25, 783.99], 0.04, 'triangle', 0.09);
          break;
        case 'evolutionPrompted':
          this.playChime([330, 440, 554.37, 659.25], 0.055, 'sine', 0.09);
          break;
        case 'evolutionResolved':
          if (ev.outcome === 'mutation_fail') {
            this.playChime([392, 311.13, 246.94, 440], 0.07, 'sawtooth', 0.07);
          } else {
            this.playChime([523.25, 659.25, 783.99, 1046.5, 1318.5], 0.05, 'triangle', 0.1);
          }
          break;
        case 'petEnhanced':
          if (ev.success) {
            this.playChime(
              ev.mutated ? [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98] : [440, 554.37, 659.25, 880],
              0.042,
              'triangle',
              ev.mutated ? 0.1 : 0.085,
            );
          } else {
            this.playTone(210, 118, 0.15, 'sawtooth', 0.065);
          }
          break;
        case 'skillCast':
          if (ev.skill === 'meteor') {
            this.playBoom();
          } else if (ev.skill === 'slow') {
            this.playChime([1318.5, 987.77, 783.99], 0.048, 'sine', 0.08);
          } else if (ev.skill === 'knockback') {
            this.playTone(190, 58, 0.2, 'square', 0.09);
          } else {
            // Frenzy war-horn chord fanfare
            this.playChime([329.63, 440, 554.37, 659.25, 880], 0.036, 'sawtooth', 0.08);
          }
          break;
        case 'baseHit':
          this.playTone(130, 62, 0.16, 'sawtooth', 0.11);
          break;
        case 'bossSpawned':
          this.playChime([196, 185, 146.83], 0.12, 'sawtooth', 0.1);
          break;
        case 'gameWon':
          this.playChime([523.25, 659.25, 783.99, 1046.5, 1318.5], 0.08, 'triangle', 0.11);
          break;
        case 'gameLost':
          this.playChime([349.23, 311.13, 277.18, 220], 0.11, 'sawtooth', 0.09);
          break;
      }
    }
  }

  private playBladeHit(tier: number, isEgg: boolean, isCrit: boolean): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (!isCrit && now - this.lastHitAt < 0.065) return;
    this.lastHitAt = now;

    const base = isEgg ? 540 + tier * 40 : 320 + tier * 35;
    if (isCrit) {
      // Crisp metallic two-note chime on critical hits
      this.playChime([base * 1.45, base * 1.95], 0.028, 'triangle', 0.08);
      return;
    }
    this.playTone(base, base * 0.55, 0.05, tier >= 4 ? 'triangle' : 'sine', 0.05);
  }

  private playEnemyKill(isBoss: boolean): void {
    if (isBoss) {
      this.playBoom();
      this.playChime([523.25, 659.25, 783.99, 1046.5], 0.06, 'triangle', 0.1);
      return;
    }
    this.playTone(460, 720, 0.06, 'triangle', 0.06);
  }

  private playBoom(): void {
    this.playTone(165, 38, 0.28, 'sawtooth', 0.14);
  }

  private playTone(
    startFreq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
  ): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(24, endFreq), now + duration);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  private playChime(
    notes: number[],
    stepSec: number,
    type: OscillatorType,
    volume: number,
  ): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const start = now + idx * stepSec;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(volume, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + 0.17);
    });
  }
}
