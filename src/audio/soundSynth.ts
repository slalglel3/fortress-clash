import type { TankId, WeaponSlot } from '../engine/types';

class FortressSoundSynth {
  private ctx: AudioContext | null = null;
  private enabled = true;
  private noiseCache = new Map<number, AudioBuffer>();

  private ensureContext(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private getNoiseBuffer(ctx: AudioContext, durSec: number): AudioBuffer {
    const key = Math.round(durSec * 100);
    const cached = this.noiseCache.get(key);
    if (cached && cached.sampleRate === ctx.sampleRate) {
      return cached;
    }
    const len = Math.max(256, Math.floor(ctx.sampleRate * durSec));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    if (this.noiseCache.size > 16) this.noiseCache.clear();
    this.noiseCache.set(key, buf);
    return buf;
  }

  private playOscSweep(
    ctx: AudioContext,
    startOffsetSec: number,
    type: OscillatorType,
    startHz: number,
    endHz: number,
    durSec: number,
    peakGain: number,
  ): void {
    const t = ctx.currentTime + startOffsetSec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startHz), t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endHz), t + durSec);
    gain.gain.setValueAtTime(peakGain, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + durSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + durSec + 0.015);
  }

  private playFilteredNoise(
    ctx: AudioContext,
    startOffsetSec: number,
    filterType: BiquadFilterType,
    startHz: number,
    endHz: number,
    durSec: number,
    peakGain: number,
    q = 1.2,
  ): void {
    const t = ctx.currentTime + startOffsetSec;
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx, durSec);

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(30, startHz), t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(30, endHz), t + durSec);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(peakGain, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + durSec);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(t);
    src.stop(t + durSec + 0.015);
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(val: boolean): void {
    this.enabled = val;
  }

  public toggle(): boolean {
    this.enabled = !this.enabled;
    return this.enabled;
  }

  public playClick(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.playOscSweep(ctx, 0, 'sine', 640, 320, 0.045, 0.18);
  }

  public playTurnChime(isMyTurn: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const notes = isMyTurn ? [523.25, 783.99] : [392.0];
    notes.forEach((freq, i) => {
      this.playOscSweep(ctx, i * 0.07, 'triangle', freq, freq * 0.99, 0.18, 0.16);
    });
  }

  public playFire(
    styleOrTank: TankId | 'cannon' | 'laser' | 'rocket' = 'cannon',
    weaponSlot: WeaponSlot = 1,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    switch (styleOrTank) {
      case 'venom':
        this.playOscSweep(ctx, 0, 'triangle', 310, 115, 0.16, 0.24);
        this.playFilteredNoise(ctx, 0, 'bandpass', 1800, 620, 0.2, 0.2, 2.2);
        return;

      case 'titan':
        this.playOscSweep(ctx, 0, 'triangle', 155, 34, 0.28, 0.42);
        this.playFilteredNoise(ctx, 0, 'lowpass', 720, 120, 0.22, 0.24);
        if (weaponSlot === 2) {
          this.playOscSweep(ctx, 0.02, 'sawtooth', 420, 110, 0.14, 0.12);
        }
        return;

      case 'bolt':
        this.playOscSweep(ctx, 0, 'sawtooth', weaponSlot === 2 ? 1320 : 1080, 190, 0.19, 0.22);
        this.playFilteredNoise(ctx, 0, 'bandpass', 2600, 900, 0.14, 0.16, 3.0);
        return;

      case 'aquila':
        this.playOscSweep(ctx, 0, 'triangle', 270, 75, 0.18, 0.28);
        if (weaponSlot === 2) {
          this.playOscSweep(ctx, 0.03, 'sine', 1240, 1760, 0.14, 0.14);
        }
        return;

      case 'grizzly':
        this.playOscSweep(ctx, 0, 'triangle', 185, 42, 0.24, 0.38);
        this.playFilteredNoise(ctx, 0, 'lowpass', 950, 180, 0.2, 0.22);
        return;

      case 'spectre':
        this.playOscSweep(ctx, 0, 'sine', 1480, 230, 0.13, 0.18);
        this.playFilteredNoise(ctx, 0, 'highpass', 1600, 4200, 0.09, 0.12);
        if (weaponSlot === 2) {
          this.playOscSweep(ctx, 0.05, 'triangle', 880, 1320, 0.1, 0.1);
        }
        return;

      case 'phoenix':
        this.playFilteredNoise(ctx, 0, 'bandpass', 960, 240, 0.28, 0.3, 1.4);
        this.playOscSweep(ctx, 0, 'sawtooth', 175, 58, 0.22, 0.18);
        return;

      case 'cyclone':
        this.playOscSweep(ctx, 0, 'square', weaponSlot === 2 ? 480 : 390, 92, 0.09, 0.16);
        this.playFilteredNoise(ctx, 0, 'bandpass', 1500, 520, 0.08, 0.18);
        return;

      case 'stinger':
        this.playFilteredNoise(ctx, 0, 'highpass', 1100, 2900, 0.22, 0.2, 1.5);
        this.playOscSweep(ctx, 0, 'sawtooth', 360, 620, 0.18, 0.14);
        return;

      case 'gauss':
        this.playOscSweep(ctx, 0, 'sawtooth', 1650, 95, 0.24, 0.22);
        this.playOscSweep(ctx, 0, 'sine', weaponSlot === 2 ? 420 : 280, 58, 0.26, 0.26);
        return;

      case 'gecko':
        this.playOscSweep(ctx, 0, 'triangle', 260, 74, 0.16, 0.28);
        if (weaponSlot === 2) {
          this.playFilteredNoise(ctx, 0.02, 'bandpass', 1900, 780, 0.18, 0.16, 2.0);
        }
        return;

      case 'hammer':
        this.playOscSweep(ctx, 0, 'triangle', 128, 30, 0.3, 0.44);
        this.playOscSweep(ctx, 0, 'square', 360, 92, 0.09, 0.14);
        return;

      case 'laser':
        this.playOscSweep(ctx, 0, 'sawtooth', 980, 190, 0.22, 0.24);
        return;

      case 'rocket':
        this.playOscSweep(ctx, 0, 'sawtooth', 320, 48, 0.22, 0.35);
        return;

      default:
        this.playOscSweep(ctx, 0, 'triangle', 210, 48, 0.22, 0.35);
        return;
    }
  }

  public playExplosion(intensity = 1.0, tankId?: TankId, weaponSlot: WeaponSlot = 1): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const dur = Math.min(0.58, 0.26 + intensity * 0.14);
    const baseGain = Math.min(0.45, 0.26 * intensity);

    // Core artillery boom
    this.playFilteredNoise(
      ctx,
      0,
      'lowpass',
      tankId === 'cyclone' ? 850 : 520,
      85,
      tankId === 'cyclone' ? 0.18 : dur,
      baseGain,
    );

    if (!tankId) return;

    switch (tankId) {
      case 'venom':
      case 'gecko':
        if (tankId === 'venom' || weaponSlot === 2) {
          this.playFilteredNoise(ctx, 0.02, 'bandpass', 1950, 680, 0.34, 0.2, 2.6);
          this.playOscSweep(ctx, 0.03, 'sine', 420, 170, 0.18, 0.12);
        } else {
          this.playOscSweep(ctx, 0, 'triangle', 190, 52, 0.2, 0.18);
        }
        return;

      case 'bolt':
        this.playOscSweep(ctx, 0, 'sawtooth', weaponSlot === 2 ? 1120 : 840, 120, 0.26, 0.18);
        this.playFilteredNoise(ctx, 0.02, 'bandpass', 2800, 950, 0.24, 0.18, 3.2);
        return;

      case 'aquila':
        if (weaponSlot === 2) {
          this.playOscSweep(ctx, 0, 'sawtooth', 980, 135, 0.42, 0.22);
          this.playFilteredNoise(ctx, 0.04, 'bandpass', 1500, 420, 0.38, 0.16, 2.4);
        } else {
          this.playOscSweep(ctx, 0, 'triangle', 290, 72, 0.2, 0.2);
        }
        return;

      case 'phoenix':
        this.playFilteredNoise(ctx, 0.02, 'bandpass', 720, 210, 0.46, 0.24, 1.3);
        this.playOscSweep(ctx, 0, 'sawtooth', 165, 52, 0.28, 0.16);
        return;

      case 'gauss':
        if (weaponSlot === 2) {
          // Gravity vortex implosion: rises then drops into deep hum
          this.playOscSweep(ctx, 0, 'sine', 95, 250, 0.18, 0.24);
          this.playOscSweep(ctx, 0.18, 'sine', 250, 48, 0.3, 0.24);
        } else {
          this.playOscSweep(ctx, 0, 'sawtooth', 920, 75, 0.24, 0.2);
        }
        return;

      case 'spectre':
        this.playOscSweep(ctx, 0, 'sine', 1120, 240, 0.16, 0.16);
        this.playFilteredNoise(ctx, 0, 'highpass', 1200, 3200, 0.12, 0.14);
        return;

      case 'hammer':
      case 'titan':
        this.playOscSweep(ctx, 0, 'triangle', 105, 28, 0.42, 0.34);
        if (weaponSlot === 2) {
          this.playFilteredNoise(ctx, 0.05, 'lowpass', 340, 65, 0.44, 0.28);
        }
        return;

      case 'cyclone':
        this.playOscSweep(ctx, 0, 'square', 320, 88, 0.11, 0.12);
        return;

      case 'stinger':
        this.playOscSweep(ctx, 0, 'sawtooth', 440, 82, 0.22, 0.16);
        return;

      case 'grizzly':
        this.playOscSweep(ctx, 0, 'triangle', 150, 40, 0.26, 0.24);
        return;
    }
  }

  public playVictory(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      this.playOscSweep(ctx, i * 0.09, 'triangle', freq, freq, 0.32, 0.25);
    });
  }
}

export const sound = new FortressSoundSynth();
