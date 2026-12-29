class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private tone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private noiseBurst(duration: number, volume: number, delay = 0): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1800, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  playSlash(): void {
    this.noiseBurst(0.11, 0.16);
    this.tone(520, 140, 0.13, 'sawtooth', 0.12);
    this.tone(880, 1320, 0.09, 'triangle', 0.08, 0.04);
  }

  playPowerUp(): void {
    this.tone(440, 554, 0.11, 'triangle', 0.12, 0);
    this.tone(554, 659, 0.11, 'triangle', 0.12, 0.07);
    this.tone(659, 880, 0.18, 'triangle', 0.14, 0.14);
  }

  playMultiplier(): void {
    this.tone(523.25, 659.25, 0.1, 'sine', 0.13, 0);
    this.tone(659.25, 783.99, 0.1, 'sine', 0.13, 0.06);
    this.tone(783.99, 1046.5, 0.22, 'triangle', 0.15, 0.12);
  }

  playShieldBlock(): void {
    this.tone(680, 420, 0.14, 'sine', 0.15, 0);
    this.tone(1020, 820, 0.12, 'triangle', 0.1, 0.03);
  }

  playTrap(): void {
    this.tone(240, 110, 0.22, 'sawtooth', 0.14, 0);
    this.tone(180, 95, 0.22, 'square', 0.08, 0.05);
  }

  playDefeat(): void {
    this.tone(330, 260, 0.18, 'sawtooth', 0.14, 0);
    this.tone(260, 185, 0.22, 'sawtooth', 0.14, 0.14);
    this.tone(185, 110, 0.34, 'sawtooth', 0.16, 0.3);
  }

  playVictory(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this.tone(n, n, idx === 3 ? 0.42 : 0.15, 'triangle', 0.15, idx * 0.09);
    });
    this.tone(261.63, 261.63, 0.48, 'sine', 0.12, 0.27);
  }

  playUndo(): void {
    this.tone(420, 310, 0.09, 'sine', 0.09, 0);
  }

  playHint(): void {
    this.tone(740, 988, 0.12, 'sine', 0.1, 0);
  }
}

export const sound = new SoundEngine();
