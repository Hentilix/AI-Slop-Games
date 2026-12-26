/**
 * Lightweight procedural Web Audio synthesizer for arcade feedback ("juice").
 * Zero external sound files needed; unlocks automatically on first user gesture.
 */
export class SoundSynth {
  private ctx: AudioContext | null = null;
  private muted = false;
  private lastExplosionAt = 0;
  private lastGateAt = 0;
  private lastHitAt = 0;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  public playShoot(weaponTier: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    const clampedTier = Math.min(12, Math.max(0, weaponTier));
    const baseFreq =
      clampedTier === 4
        ? 150
        : clampedTier === 3 || clampedTier === 8
          ? 660
          : 300 + (clampedTier % 6) * 52;
    osc.type = clampedTier >= 3 ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(60, baseFreq * 0.32), now + 0.055);

    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playPickup(combo: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    // Crisp ascending pentatonic arpeggio for rapid tightly-packed +1 sweeps
    const pentatonic = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
    const idx = Math.max(0, Math.min(pentatonic.length - 1, combo - 1));
    const freq = 440 * Math.pow(2, pentatonic[idx] / 12);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.25, now + 0.07);

    gain.gain.setValueAtTime(0.085, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playCrateBreak(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Punchy bass boom + rising upgrade chord
    const notes = [110, 523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const start = now + (idx === 0 ? 0 : idx * 0.045);
      const dur = idx === 0 ? 0.22 : 0.26;

      osc.type = idx === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      if (idx === 0) {
        osc.frequency.exponentialRampToValueAtTime(42, start + dur);
      }

      gain.gain.setValueAtTime(idx === 0 ? 0.16 : 0.09, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.01);
    });
  }

  public playHeal(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const start = now + idx * 0.055;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.09, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.24);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + 0.25);
    });
  }

  public playExplosion(big = false): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Throttle rapid AOE explosions so mobile WebAudio never spawns dozens of nodes per frame
    if (!big && now - this.lastExplosionAt < 0.065) return;
    this.lastExplosionAt = now;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(big ? 130 : 185, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + (big ? 0.28 : 0.14));

    gain.gain.setValueAtTime(big ? 0.16 : 0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (big ? 0.29 : 0.15));

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + (big ? 0.3 : 0.16));
  }

  public playBreach(fatal = false): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'square';
    osc.frequency.setValueAtTime(fatal ? 160 : 210, now);
    osc.frequency.exponentialRampToValueAtTime(fatal ? 48 : 95, now + (fatal ? 0.45 : 0.16));

    gain.gain.setValueAtTime(fatal ? 0.18 : 0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (fatal ? 0.46 : 0.17));

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + (fatal ? 0.48 : 0.18));
  }

  public playEliteAlarm(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const start = now + i * 0.16;
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(390, start);
      osc.frequency.linearRampToValueAtTime(260, start + 0.13);
      gain.gain.setValueAtTime(0.09, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.14);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + 0.15);
    }
  }

  public playGateMultiply(mult: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastGateAt < 0.075) return;
    this.lastGateAt = now;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const baseFreq = mult >= 4 ? 987.77 : mult === 3 ? 783.99 : 659.25;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.38, now + 0.085);

    gain.gain.setValueAtTime(mult >= 4 ? 0.1 : 0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playHitTick(isElite = false): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastHitAt < 0.055) return;
    this.lastHitAt = now;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    const startFreq = isElite ? 520 : 840;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(startFreq * 0.45, now + 0.028);

    gain.gain.setValueAtTime(isElite ? 0.032 : 0.022, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.03);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.032);
  }

  public playStreakMilestone(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [587.33, 880];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const start = now + idx * 0.05;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.075, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + 0.17);
    });
  }

  public playVictoryFanfare(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const start = now + idx * 0.075;
      const dur = idx === notes.length - 1 ? 0.45 : 0.24;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.11, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.01);
    });
  }
}
