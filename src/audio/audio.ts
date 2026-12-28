// Web Audio front door. Nothing makes a sound until `start()` is called from
// the Play click, as browsers require. Every sound is synthesised here: the
// engine, tyres, impacts, horn, sirens, the sea and three radio stations.

import { RADIO_STATIONS } from '../config/personal';
import { Radio } from './radio';

export type Sfx =
  | 'impact'
  | 'crunch'
  | 'scrape'
  | 'splash'
  | 'jump'
  | 'land'
  | 'foam'
  | 'pop'
  | 'chip'
  | 'gull'
  | 'whoosh'
  | 'bark'
  | 'ticket'
  | 'shove'
  | 'door'
  | 'complain'
  | 'thud'
  | 'bin'
  | 'click'
  | 'gunshot'
  | 'punch'
  | 'explosion'
  | 'cash'
  | 'levelup'
  | 'glass'
  | 'alarm'
  | 'honk'
  | 'shipHorn'
  | 'meow'
  | 'purr'
  | 'hiss'
  | 'woof'
  | 'roar'
  | 'trumpet'
  | 'howl'
  | 'bleat'
  | 'squawk'
  | 'thump'
  | 'quack'
  | 'cluck'
  | 'oink'
  | 'grunt'
  | 'moo'
  | 'neigh';

export interface SfxOpts {
  volume?: number;
  pitch?: number;
  /** -1 left .. 1 right */
  pan?: number;
}

export interface EngineFrame {
  active: boolean;
  speed: number;
  rpm01: number;
  throttle: number;
  boost: boolean;
  baseHz: number;
  grit: number;
  /** Tyre slip 0..1 for skid noise. */
  skid: number;
  airborne: boolean;
}

export interface AmbienceFrame {
  /** 0..1 closeness to the sea. */
  sea: number;
  /** 0..1 night factor. */
  night: number;
  /** Player is under water. */
  underwater: boolean;
}

interface EngineVoice {
  osc1: OscillatorNode;
  osc2: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  grit: AudioBufferSourceNode;
  gritFilter: BiquadFilterNode;
  gritGain: GainNode;
  skid: AudioBufferSourceNode;
  skidGain: GainNode;
}

export class AudioSystem {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  music: GainNode | null = null;
  sfx: GainNode | null = null;
  started = false;
  private volumes = { master: 0.8, music: 0.7, sfx: 0.9 };
  private noise: AudioBuffer | null = null;
  private eng: EngineVoice | null = null;
  private hornVoice: { o1: OscillatorNode; o2: OscillatorNode; g: GainNode } | null = null;
  private sirenVoice: { o: OscillatorNode; g: GainNode; lfo: OscillatorNode; lfoGain: GainNode } | null = null;
  private jingleVoice: { stop: () => void } | null = null;
  private sea: { src: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode } | null = null;
  private radio: Radio | null = null;
  private station = 0;
  private radioWanted = false;
  private gullTimer = 6;
  private nightTimer = 1;

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    try {
      // iOS: play through the silent switch, like a game should
      const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
      if (session) session.type = 'playback';
    } catch {
      /* not supported */
    }
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctx({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.music = this.ctx.createGain();
      this.sfx = this.ctx.createGain();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 4;
      this.music.connect(this.master);
      this.sfx.connect(this.master);
      this.master.connect(comp);
      comp.connect(this.ctx.destination);
      this.applyVolumes();
      this.noise = this.makeNoise(2);
      this.radio = new Radio(this.ctx, this.music, this.noise);
      if (this.ctx.state === 'suspended') await this.ctx.resume();
    } catch (err) {
      console.warn('[audio] unavailable', err);
      this.ctx = null;
    }
  }

  setVolumes(master: number, music: number, sfx: number): void {
    this.volumes = { master, music, sfx };
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.ctx || !this.master || !this.music || !this.sfx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.volumes.master, t, 0.05);
    this.music.gain.setTargetAtTime(this.volumes.music * 0.5, t, 0.05);
    this.sfx.gain.setTargetAtTime(this.volumes.sfx, t, 0.05);
  }

  private makeNoise(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  private out(pan = 0): AudioNode {
    const ctx = this.ctx!;
    if (!pan) return this.sfx!;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    p.connect(this.sfx!);
    return p;
  }

  private noiseBurst(dest: AudioNode, t: number, dur: number, type: BiquadFilterType, f0: number, f1: number, vol: number, q = 1): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.05);
  }

  private tone(dest: AudioNode, t: number, dur: number, type: OscillatorType, f0: number, f1: number, vol: number, attack = 0.005): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  play(name: Sfx, opts: SfxOpts = {}): void {
    const ctx = this.ctx;
    if (!ctx || !this.noise) return;
    const t = ctx.currentTime + 0.005;
    const v = opts.volume ?? 1;
    const p = opts.pitch ?? 1;
    const out = this.out(opts.pan);
    switch (name) {
      case 'impact':
      case 'crunch':
        this.noiseBurst(out, t, 0.35, 'lowpass', 2400 * p, 300, 0.7 * v);
        this.tone(out, t, 0.25, 'sine', 120 * p, 40, 0.8 * v);
        if (name === 'crunch') {
          this.noiseBurst(out, t + 0.03, 0.18, 'bandpass', 3200 * p, 1800, 0.35 * v, 3);
          this.noiseBurst(out, t + 0.09, 0.12, 'bandpass', 2600 * p, 1400, 0.25 * v, 3);
        }
        break;
      case 'thud':
      case 'land':
        this.tone(out, t, 0.18, 'sine', 90 * p, 45, 0.6 * v);
        this.noiseBurst(out, t, 0.12, 'lowpass', 900, 200, 0.3 * v);
        break;
      case 'scrape':
        this.noiseBurst(out, t, 0.3, 'bandpass', 2000 * p, 1200, 0.35 * v, 4);
        break;
      case 'splash':
        this.noiseBurst(out, t, 0.9, 'lowpass', 3500, 300, 0.7 * v);
        this.noiseBurst(out, t + 0.05, 0.5, 'bandpass', 900, 400, 0.3 * v, 2);
        for (let i = 0; i < 4; i++) this.tone(out, t + 0.1 + i * 0.07, 0.06, 'sine', 500 + Math.random() * 600, 900, 0.08 * v);
        break;
      case 'jump':
        this.tone(out, t, 0.14, 'triangle', 280 * p, 520 * p, 0.2 * v);
        break;
      case 'bark':
        // a terrier's double yap: a quick rough rise and fall, twice
        for (let i = 0; i < 2; i++) {
          this.tone(out, t + i * 0.17, 0.09, 'sawtooth', 520 * p, 330 * p, 0.16 * v, 0.004);
          this.noiseBurst(out, t + i * 0.17, 0.08, 'bandpass', 1400 * p, 700 * p, 0.12 * v, 2);
        }
        break;
      case 'whoosh':
        this.noiseBurst(out, t, 0.4, 'bandpass', 400, 2400, 0.35 * v, 1.5);
        break;
      case 'pop':
      case 'click':
        this.tone(out, t, 0.06, 'sine', 900 * p, 500 * p, 0.25 * v);
        break;
      case 'chip':
      case 'levelup':
        // a rising arpeggio, the top note held
        [523, 659, 784, 1047].forEach((f, i) => this.tone(out, t + i * 0.09, i === 3 ? 0.5 : 0.12, 'square', f * p, f * p, 0.1 * v));
        this.tone(out, t + 0.27, 0.55, 'triangle', 2093 * p, 2093 * p, 0.06 * v);
        break;
      case 'cash':
        this.tone(out, t, 0.09, 'square', 988 * p, 988 * p, 0.12 * v);
        this.tone(out, t + 0.08, 0.22, 'square', 1319 * p, 1319 * p, 0.12 * v);
        break;
      case 'ticket':
      case 'bin':
        this.tone(out, t, 0.1, 'triangle', 660 * p, 440 * p, 0.2 * v);
        break;
      case 'foam':
        this.noiseBurst(out, t, 0.25, 'highpass', 3000, 6000, 0.25 * v);
        break;
      case 'shove':
      case 'punch':
        this.noiseBurst(out, t, 0.1, 'lowpass', 1600, 300, 0.5 * v);
        this.tone(out, t, 0.12, 'sine', 160 * p, 60, 0.5 * v);
        break;
      case 'door':
        this.noiseBurst(out, t, 0.08, 'lowpass', 1200, 300, 0.4 * v);
        this.noiseBurst(out, t + 0.09, 0.12, 'lowpass', 800, 200, 0.5 * v);
        break;
      case 'complain': {
        // a grumbly, wordless mutter
        let tt = t;
        const base = (140 + Math.random() * 120) * p;
        for (let i = 0; i < 5; i++) {
          const d = 0.06 + Math.random() * 0.08;
          this.tone(out, tt, d, 'triangle', base * (0.8 + Math.random() * 0.6), base * (0.7 + Math.random() * 0.5), 0.12 * v, 0.01);
          tt += d + 0.02;
        }
        break;
      }
      case 'meow':
        // up and then down, through the nose
        this.tone(out, t, 0.2, 'triangle', 560 * p, 860 * p, 0.09 * v, 0.04);
        this.tone(out, t + 0.18, 0.32, 'triangle', 860 * p, 470 * p, 0.08 * v, 0.01);
        this.tone(out, t, 0.48, 'sawtooth', 1120 * p, 980 * p, 0.012 * v, 0.05);
        break;
      case 'purr':
        // a low rattle, in and out
        for (let i = 0; i < 16; i++) this.noiseBurst(out, t + i * 0.075, 0.065, 'lowpass', 320 * p, 140 * p, (i % 8 < 4 ? 0.13 : 0.08) * v, 1.2);
        break;
      case 'hiss':
        this.noiseBurst(out, t, 0.55, 'highpass', 2600 * p, 4200 * p, 0.16 * v, 0.7);
        break;
      case 'woof':
        // a bigger dog than Biscuit: one deep rough woof
        this.tone(out, t, 0.17, 'sawtooth', 300 * p, 165 * p, 0.17 * v, 0.008);
        this.noiseBurst(out, t, 0.14, 'bandpass', 900 * p, 420 * p, 0.12 * v, 1.8);
        break;
      case 'roar':
        // a big cat: a rough swell that rumbles away
        this.tone(out, t, 1.3, 'sawtooth', 150 * p, 70 * p, 0.2 * v, 0.18);
        this.tone(out, t, 1.3, 'sawtooth', 112 * p, 55 * p, 0.12 * v, 0.2);
        this.noiseBurst(out, t, 1.2, 'lowpass', 700 * p, 180 * p, 0.25 * v, 1.2);
        break;
      case 'trumpet':
        // an elephant: a brassy blare that climbs and cracks
        this.tone(out, t, 0.9, 'sawtooth', 420 * p, 760 * p, 0.14 * v, 0.06);
        this.tone(out, t, 0.9, 'square', 630 * p, 1120 * p, 0.05 * v, 0.08);
        this.noiseBurst(out, t + 0.05, 0.8, 'bandpass', 1500 * p, 2600 * p, 0.1 * v, 2);
        break;
      case 'howl':
        // a wolf: a long rise, a hold, a fall
        this.tone(out, t, 0.7, 'sine', 380 * p, 620 * p, 0.12 * v, 0.25);
        this.tone(out, t + 0.65, 1.3, 'sine', 620 * p, 420 * p, 0.12 * v, 0.02);
        this.tone(out, t, 2, 'triangle', 760 * p, 840 * p, 0.015 * v, 0.4);
        break;
      case 'bleat':
        // a goat or a sheep: a wavering baa
        for (let i = 0; i < 5; i++) this.tone(out, t + i * 0.07, 0.08, 'sawtooth', 420 * p * (i % 2 ? 0.94 : 1.04), 380 * p, 0.07 * v, 0.01);
        this.noiseBurst(out, t, 0.36, 'bandpass', 1200 * p, 900 * p, 0.05 * v, 2);
        break;
      case 'squawk':
        // a parrot: a harsh screech
        this.tone(out, t, 0.22, 'sawtooth', 1400 * p, 900 * p, 0.07 * v, 0.01);
        this.noiseBurst(out, t, 0.2, 'bandpass', 2600 * p, 1800 * p, 0.12 * v, 3);
        break;
      case 'thump':
        // a gorilla drumming on its chest
        for (let i = 0; i < 6; i++) this.tone(out, t + i * 0.09, 0.08, 'sine', 120 * p, 70 * p, 0.35 * v, 0.004);
        break;
      case 'quack':
        for (let i = 0; i < 2; i++) {
          this.tone(out, t + i * 0.2, 0.12, 'sawtooth', 600 * p, 420 * p, 0.06 * v, 0.01);
          this.noiseBurst(out, t + i * 0.2, 0.1, 'bandpass', 1100 * p, 800 * p, 0.08 * v, 3);
        }
        break;
      case 'cluck':
        for (let i = 0; i < 3; i++) this.tone(out, t + i * 0.12, 0.05, 'triangle', 900 * p, 600 * p, 0.07 * v, 0.004);
        break;
      case 'oink':
        this.tone(out, t, 0.18, 'sawtooth', 260 * p, 200 * p, 0.09 * v, 0.01);
        this.noiseBurst(out, t, 0.16, 'bandpass', 700 * p, 500 * p, 0.12 * v, 2.5);
        break;
      case 'grunt':
        // a hippo or a rhino: a deep blowing honk
        this.tone(out, t, 0.6, 'sawtooth', 90 * p, 60 * p, 0.2 * v, 0.05);
        this.noiseBurst(out, t, 0.5, 'lowpass', 400 * p, 150 * p, 0.25 * v, 1);
        break;
      case 'moo':
        // a cow: a hum that opens out and sags away
        this.tone(out, t, 0.3, 'sawtooth', 120 * p, 150 * p, 0.12 * v, 0.08);
        this.tone(out, t + 0.25, 0.95, 'sawtooth', 150 * p, 112 * p, 0.15 * v, 0.03);
        this.noiseBurst(out, t + 0.2, 0.9, 'lowpass', 520 * p, 260 * p, 0.12 * v, 1.2);
        break;
      case 'neigh':
        // a horse: a shaking whinny that falls, then a snort
        for (let i = 0; i < 9; i++) this.tone(out, t + i * 0.06, 0.07, 'sawtooth', (980 - i * 55) * p * (i % 2 ? 0.93 : 1.05), (900 - i * 55) * p, 0.06 * v, 0.008);
        this.noiseBurst(out, t + 0.62, 0.22, 'bandpass', 700 * p, 380 * p, 0.14 * v, 1.5);
        break;
      case 'gull':
        for (let i = 0; i < 3; i++) this.tone(out, t + i * 0.16, 0.14, 'sine', 1900 * p, 1100 * p, 0.06 * v, 0.02);
        break;
      case 'gunshot':
        this.noiseBurst(out, t, 0.22, 'lowpass', 6000, 400, 0.9 * v);
        this.tone(out, t, 0.12, 'square', 180 * p, 50, 0.4 * v);
        this.noiseBurst(out, t + 0.02, 0.6, 'lowpass', 900, 120, 0.25 * v);
        break;
      case 'explosion':
        this.noiseBurst(out, t, 1.6, 'lowpass', 1800, 60, 1.0 * v);
        this.tone(out, t, 0.9, 'sine', 70, 25, 1.0 * v);
        this.noiseBurst(out, t + 0.1, 1.2, 'bandpass', 600, 120, 0.4 * v, 0.7);
        break;
      case 'glass':
        for (let i = 0; i < 6; i++) this.tone(out, t + Math.random() * 0.08, 0.15 + Math.random() * 0.2, 'sine', 2500 + Math.random() * 3000, 1800, 0.05 * v);
        this.noiseBurst(out, t, 0.25, 'highpass', 4000, 7000, 0.3 * v);
        break;
      case 'honk':
        // two short beeps from somebody else's car
        this.tone(out, t, 0.16, 'square', 392 * p, 392 * p, 0.05 * v, 0.01);
        this.tone(out, t, 0.16, 'square', 494 * p, 494 * p, 0.04 * v, 0.01);
        this.tone(out, t + 0.22, 0.24, 'square', 392 * p, 392 * p, 0.05 * v, 0.01);
        this.tone(out, t + 0.22, 0.24, 'square', 494 * p, 494 * p, 0.04 * v, 0.01);
        break;
      case 'shipHorn':
        // a ship's horn: a long, low, slightly sour chord that swells and dies away
        for (const [f, vol] of [
          [73, 0.16],
          [110, 0.12],
          [117, 0.07],
        ] as const)
          this.tone(out, t, 2.6, 'sawtooth', f * p, f * p * 0.98, vol * v, 0.25);
        break;
      case 'alarm':
        for (let i = 0; i < 6; i++) this.tone(out, t + i * 0.25, 0.22, 'square', i % 2 ? 950 : 1250, i % 2 ? 950 : 1250, 0.07 * v);
        break;
    }
  }

  engine(f: EngineFrame): void {
    const ctx = this.ctx;
    if (!ctx || !this.noise) return;
    if (!this.eng) {
      if (!f.active) return;
      this.eng = this.makeEngine();
    }
    const e = this.eng;
    const t = ctx.currentTime;
    const on = f.active ? 1 : 0;
    const hz = f.baseHz * (0.9 + f.rpm01 * 2.6 + (f.boost ? 0.35 : 0)) * (f.airborne ? 1.15 : 1);
    e.osc1.frequency.setTargetAtTime(hz, t, 0.04);
    e.osc2.frequency.setTargetAtTime(hz * 0.5, t, 0.04);
    e.filter.frequency.setTargetAtTime(400 + f.throttle * 1800 + f.rpm01 * 900, t, 0.05);
    e.gain.gain.setTargetAtTime(on * (0.07 + f.throttle * 0.1 + f.rpm01 * 0.05), t, 0.06);
    e.gritFilter.frequency.setTargetAtTime(hz * 3, t, 0.05);
    e.gritGain.gain.setTargetAtTime(on * f.grit * (0.02 + f.throttle * 0.05), t, 0.06);
    e.skidGain.gain.setTargetAtTime(on * Math.min(1, f.skid) * 0.22, t, 0.04);
  }

  private makeEngine(): EngineVoice {
    const ctx = this.ctx!;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 2;
    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    const osc2 = ctx.createOscillator();
    osc2.type = 'square';
    const g2 = ctx.createGain();
    g2.gain.value = 0.6;
    osc1.connect(filter);
    osc2.connect(g2).connect(filter);
    filter.connect(gain).connect(this.sfx!);
    const grit = ctx.createBufferSource();
    grit.buffer = this.noise;
    grit.loop = true;
    const gritFilter = ctx.createBiquadFilter();
    gritFilter.type = 'bandpass';
    gritFilter.Q.value = 3;
    const gritGain = ctx.createGain();
    gritGain.gain.value = 0;
    grit.connect(gritFilter).connect(gritGain).connect(this.sfx!);
    const skid = ctx.createBufferSource();
    skid.buffer = this.noise;
    skid.loop = true;
    const sf = ctx.createBiquadFilter();
    sf.type = 'bandpass';
    sf.frequency.value = 1300;
    sf.Q.value = 6;
    const skidGain = ctx.createGain();
    skidGain.gain.value = 0;
    skid.connect(sf).connect(skidGain).connect(this.sfx!);
    osc1.start();
    osc2.start();
    grit.start();
    skid.start();
    return { osc1, osc2, filter, gain, grit, gritFilter, gritGain, skid, skidGain };
  }

  horn(on: boolean, notes: [number, number]): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    if (on && !this.hornVoice) {
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.12, t + 0.02);
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 2400;
      const o1 = ctx.createOscillator();
      const o2 = ctx.createOscillator();
      o1.type = 'square';
      o2.type = 'square';
      o1.frequency.value = notes[0];
      o2.frequency.value = notes[1];
      o1.connect(f);
      o2.connect(f);
      f.connect(g).connect(this.sfx!);
      o1.start();
      o2.start();
      this.hornVoice = { o1, o2, g };
    } else if (!on && this.hornVoice) {
      const h = this.hornVoice;
      h.g.gain.setTargetAtTime(0, t, 0.02);
      h.o1.stop(t + 0.15);
      h.o2.stop(t + 0.15);
      this.hornVoice = null;
    }
  }

  /** Police siren, two-tone wail; volume by distance. */
  siren(volume: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    if (volume > 0.01 && !this.sirenVoice) {
      const g = ctx.createGain();
      g.gain.value = 0;
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = 800;
      const lfo = ctx.createOscillator();
      lfo.type = 'triangle';
      lfo.frequency.value = 0.55;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 260;
      lfo.connect(lfoGain).connect(o.frequency);
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 1800;
      o.connect(f).connect(g).connect(this.sfx!);
      o.start();
      lfo.start();
      this.sirenVoice = { o, g, lfo, lfoGain };
    }
    if (this.sirenVoice) {
      this.sirenVoice.g.gain.setTargetAtTime(Math.min(0.09, volume * 0.09), t, 0.1);
      if (volume <= 0.01) {
        const s = this.sirenVoice;
        s.g.gain.setTargetAtTime(0, t, 0.1);
        s.o.stop(t + 0.6);
        s.lfo.stop(t + 0.6);
        this.sirenVoice = null;
      }
    }
  }

  jingle(on: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (on && !this.jingleVoice) {
      // the ice cream van tune, an original little melody
      const notes = [659, 784, 880, 784, 659, 587, 523, 587, 659, 659, 587];
      const g = ctx.createGain();
      g.gain.value = 0.06;
      g.connect(this.sfx!);
      let i = 0;
      const tick = () => {
        const t = ctx.currentTime;
        this.tone(g, t, 0.22, 'triangle', notes[i % notes.length]!, notes[i % notes.length]!, 0.8, 0.01);
        i++;
      };
      const id = setInterval(tick, 260);
      this.jingleVoice = {
        stop: () => {
          clearInterval(id);
          g.disconnect();
        },
      };
    } else if (!on && this.jingleVoice) {
      this.jingleVoice.stop();
      this.jingleVoice = null;
    }
  }

  ambience(f: AmbienceFrame, dt = 1 / 60): void {
    const ctx = this.ctx;
    if (!ctx || !this.noise) return;
    if (!this.sea) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      src.playbackRate.value = 0.5;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 600;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.sfx!);
      src.start();
      this.sea = { src, filter, gain };
    }
    const t = ctx.currentTime;
    // waves: swell in and out
    const swell = 0.55 + 0.45 * Math.sin(t * 0.7) * Math.sin(t * 0.23 + 1);
    this.sea.gain.gain.setTargetAtTime(f.sea * 0.08 * swell + (f.underwater ? 0.1 : 0), t, 0.3);
    this.sea.filter.frequency.setTargetAtTime(f.underwater ? 250 : 400 + swell * 500, t, 0.3);
    this.gullTimer -= dt;
    if (this.gullTimer < 0) {
      this.gullTimer = 5 + Math.random() * 12;
      if (f.night < 0.4 && f.sea > 0.2) this.play('gull', { volume: 0.4 + Math.random() * 0.4, pitch: 0.85 + Math.random() * 0.3, pan: Math.random() * 2 - 1 });
    }
    this.nightTimer -= dt;
    if (this.nightTimer < 0) {
      this.nightTimer = 0.4 + Math.random() * 0.8;
      if (f.night > 0.6 && f.sea < 0.6) {
        // crickets
        const out = this.out(Math.random() * 2 - 1);
        for (let i = 0; i < 3; i++) this.tone(out, t + i * 0.05, 0.03, 'sine', 4200, 4100, 0.012);
      }
    }
  }

  radioOn(on: boolean): void {
    this.radioWanted = on;
    if (!this.radio) return;
    if (on) this.radio.play(this.station);
    else this.radio.stop();
  }

  radioStep(dir: 1 | -1): string {
    const n = RADIO_STATIONS.length + 1;
    // index n-1 is "off"
    this.station = (this.station + dir + n) % n;
    if (this.radio) {
      if (this.station === n - 1) this.radio.stop();
      else if (this.radioWanted) this.radio.play(this.station);
    }
    return this.stationName || 'Radio off';
  }

  get stationName(): string {
    const s = RADIO_STATIONS[this.station];
    return s ? s.name : '';
  }

  update(): void {
    this.radio?.update();
  }

  suspend(): void {
    void this.ctx?.suspend();
  }
  resume(): void {
    void this.ctx?.resume();
  }
}
