import type { GameAudioEvent } from '../../shared/gameInterface.js';

class SoundEngine {
  private ctx: AudioContext | null = null;
  public soundEnabled = true;
  public vibrationEnabled = true;

  private ensureCtx(): AudioContext | null {
    if (!this.soundEnabled) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlock(): void {
    this.ensureCtx();
  }

  public vibrate(pattern: number | number[]): void {
    if (!this.vibrationEnabled) return;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(pattern);
      } catch {
        // Ignore unsupported browsers
      }
    }
  }

  public play(event: GameAudioEvent): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;

    const now = ctx.currentTime;
    switch (event.type) {
      case 'hit':
        this.tone(ctx, now, 520 + (event.intensity ?? 0.5) * 280, 180, 0.08, 'triangle', 0.24);
        break;
      case 'bounce':
        this.tone(ctx, now, 340, 220, 0.05, 'sine', 0.16);
        break;
      case 'score':
        this.tone(ctx, now, 523.25, 659.25, 0.16, 'sine', 0.22);
        this.tone(ctx, now + 0.1, 783.99, 783.99, 0.18, 'triangle', 0.18);
        break;
      case 'strike':
        this.tone(ctx, now, 523.25, 523.25, 0.12, 'triangle', 0.24);
        this.tone(ctx, now + 0.09, 659.25, 659.25, 0.14, 'triangle', 0.24);
        this.tone(ctx, now + 0.18, 1046.5, 1046.5, 0.28, 'sine', 0.26);
        break;
      case 'pins': {
        const count = Math.max(1, Math.min(10, event.count));
        for (let i = 0; i < Math.min(4, count); i++) {
          this.tone(ctx, now + i * 0.035, 280 + i * 90, 110, 0.09, 'sawtooth', 0.12);
        }
        break;
      }
      case 'roll':
        this.tone(ctx, now, 110, 85, 0.22, 'sine', 0.12);
        break;
      case 'fault':
        this.tone(ctx, now, 190, 120, 0.2, 'sawtooth', 0.18);
        break;
      case 'win':
        this.tone(ctx, now, 523.25, 523.25, 0.14, 'triangle', 0.25);
        this.tone(ctx, now + 0.12, 659.25, 659.25, 0.14, 'triangle', 0.25);
        this.tone(ctx, now + 0.24, 783.99, 783.99, 0.16, 'triangle', 0.25);
        this.tone(ctx, now + 0.36, 1046.5, 1046.5, 0.36, 'sine', 0.28);
        break;
    }
  }

  private tone(
    ctx: AudioContext,
    startTime: number,
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    volume: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, startTime);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), startTime + duration);
    }
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
  }
}

export const soundEngine = new SoundEngine();
