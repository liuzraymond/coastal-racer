import type { NitroMode } from '../car/nitro';
import { CAR_TOP_SPEED } from '../config';

/** All sound is synthesized with Web Audio; there are no audio files. */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private engine!: OscillatorNode;
  private engineSub!: OscillatorNode;
  private engineGain!: GainNode;
  private engineFilter!: BiquadFilterNode;
  private squealGain!: GainNode;
  private nitroGain!: GainNode;
  private noise!: AudioBuffer;

  /** Browsers only allow sound after a key press; call this from one. */
  resume(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = (this.ctx = new Ctor());
    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(ctx.destination);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 600;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engine = ctx.createOscillator();
    this.engine.type = 'sawtooth';
    this.engineSub = ctx.createOscillator();
    this.engineSub.type = 'square';
    const subGain = ctx.createGain();
    subGain.gain.value = 0.35;
    this.engine.connect(this.engineFilter);
    this.engineSub.connect(subGain).connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain).connect(this.master);
    this.engine.start();
    this.engineSub.start();

    this.squealGain = this.loop('bandpass', 1900, 6);
    this.nitroGain = this.loop('highpass', 900, 0.7);
  }

  private loop(type: BiquadFilterType, frequency: number, q: number): GainNode {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(this.master);
    src.start();
    return gain;
  }

  /** Call every frame while racing. */
  update(speed: number, throttle: number, drifting: boolean, nitroMode: NitroMode): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const ratio = Math.min(1.5, Math.abs(speed) / CAR_TOP_SPEED);
    // A pretend gearbox: pitch climbs within each of five gears.
    const gear = Math.min(4, Math.floor(ratio * 5));
    const inGear = ratio * 5 - gear;
    const freq = 55 + gear * 9 + inGear * 55 + (nitroMode !== 'idle' ? 12 : 0);
    this.engine.frequency.setTargetAtTime(freq, t, 0.05);
    this.engineSub.frequency.setTargetAtTime(freq / 2, t, 0.05);
    this.engineFilter.frequency.setTargetAtTime(500 + ratio * 1400 + throttle * 500, t, 0.08);
    this.engineGain.gain.setTargetAtTime(0.1 + throttle * 0.1, t, 0.08);
    this.squealGain.gain.setTargetAtTime(drifting ? 0.12 : 0, t, 0.06);
    const boost = nitroMode === 'shockwave' ? 0.3 : nitroMode === 'perfect' ? 0.22 : nitroMode === 'burn' ? 0.16 : 0;
    this.nitroGain.gain.setTargetAtTime(boost, t, 0.05);
  }

  /** Fade the continuous sounds out (pause, menus). */
  silence(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const g of [this.engineGain, this.squealGain, this.nitroGain]) g.gain.setTargetAtTime(0, t, 0.05);
  }

  impact(strength: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 300 + 900 * Math.min(1, strength);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.min(0.9, 0.25 + strength * 0.6), t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + 0.4);
  }

  private beep(frequency: number, duration: number, volume = 0.25): void {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = frequency;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  countdownBeep(final: boolean): void {
    this.beep(final ? 880 : 440, final ? 0.6 : 0.2);
  }

  chime(): void {
    this.beep(660, 0.12, 0.2);
    setTimeout(() => this.beep(990, 0.25, 0.2), 90);
  }
}
