// Three procedural radio stations. Each is a seeded generator of chords,
// bass, drums and a lead line in its own style, scheduled a little ahead of
// the audio clock. Nothing is sampled; everything is oscillators and noise.

import { Rng } from '../core/rng';

interface Style {
  bpm: number;
  swing: number;
  /** Semitones from A for the key root. */
  root: number;
  minor: boolean;
  progression: number[][];
  lead: OscillatorType;
  bass: OscillatorType;
  pad: OscillatorType;
  kick: number[];
  snare: number[];
  hat: number[];
  arp: boolean;
  crackle: number;
  leadDensity: number;
  padCutoff: number;
  twang: boolean;
}

// Chord degrees (0-based scale steps) for each bar.
const STYLES: Style[] = [
  {
    // Breakwater: sunny surf pop, twangy lead, driving beat
    bpm: 118,
    swing: 0,
    root: 4,
    minor: false,
    progression: [
      [0, 2, 4],
      [3, 5, 0],
      [4, 6, 1],
      [3, 5, 0],
    ],
    lead: 'sawtooth',
    bass: 'triangle',
    pad: 'square',
    kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1],
    hat: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1],
    arp: false,
    crackle: 0,
    leadDensity: 0.55,
    padCutoff: 1400,
    twang: true,
  },
  {
    // Neon Tide: night-drive synthwave, arpeggios and big gated chords
    bpm: 100,
    swing: 0,
    root: 0,
    minor: true,
    progression: [
      [0, 2, 4],
      [5, 0, 2],
      [3, 5, 0],
      [4, 6, 1],
    ],
    lead: 'square',
    bass: 'sawtooth',
    pad: 'sawtooth',
    kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
    hat: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0],
    arp: true,
    crackle: 0,
    leadDensity: 0.35,
    padCutoff: 2200,
    twang: false,
  },
  {
    // Low Cloud: lo-fi, swung hats, soft sevenths and vinyl crackle
    bpm: 80,
    swing: 0.18,
    root: 7,
    minor: true,
    progression: [
      [1, 3, 5, 0],
      [4, 6, 1, 3],
      [0, 2, 4, 6],
      [5, 0, 2, 4],
    ],
    lead: 'triangle',
    bass: 'sine',
    pad: 'triangle',
    kick: [1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0],
    snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
    hat: [1, 0, 1, 1, 1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1, 0],
    arp: false,
    crackle: 0.5,
    leadDensity: 0.3,
    padCutoff: 900,
    twang: false,
  },
];

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];

function hz(semisFromA4: number): number {
  return 440 * Math.pow(2, semisFromA4 / 12);
}

export class Radio {
  private out: GainNode;
  private station = -1;
  private nextTime = 0;
  private step = 0;
  private rng = new Rng(1);
  private style: Style = STYLES[0]!;
  private crackleSrc: AudioBufferSourceNode | null = null;
  private crackleGain: GainNode;
  private motif: number[] = [];

  constructor(
    private ctx: AudioContext,
    dest: AudioNode,
    private noise: AudioBuffer,
  ) {
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(dest);
    this.crackleGain = ctx.createGain();
    this.crackleGain.gain.value = 0;
    this.crackleGain.connect(this.out);
  }

  play(station: number): void {
    const s = STYLES[station % STYLES.length]!;
    this.style = s;
    if (this.station !== station) {
      this.station = station;
      this.rng = new Rng(0x5eed + station * 977);
      this.step = 0;
      this.motif = Array.from({ length: 8 }, () => this.rng.int(0, 6));
    }
    const t = this.ctx.currentTime;
    this.nextTime = t + 0.1;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setTargetAtTime(1, t, 0.3);
    if (s.crackle > 0 && !this.crackleSrc) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      src.playbackRate.value = 0.25;
      const f = this.ctx.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = 3000;
      src.connect(f).connect(this.crackleGain);
      src.start();
      this.crackleSrc = src;
    }
    this.crackleGain.gain.setTargetAtTime(s.crackle * 0.02, t, 0.2);
  }

  stop(): void {
    const t = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(0, t, 0.15);
    this.station = -1;
    this.crackleGain.gain.setTargetAtTime(0, t, 0.1);
  }

  /** Call often (every frame): schedules notes up to 0.25 s ahead. */
  update(): void {
    if (this.station < 0) return;
    const ctx = this.ctx;
    const s = this.style;
    const sixteenth = 60 / s.bpm / 4;
    while (this.nextTime < ctx.currentTime + 0.25) {
      const swing = this.step % 2 === 1 ? s.swing * sixteenth : 0;
      this.schedule(this.step, this.nextTime + swing, sixteenth);
      this.nextTime += sixteenth;
      this.step++;
    }
  }

  private scaleNote(degree: number, octave: number): number {
    const s = this.style;
    const scale = s.minor ? MINOR : MAJOR;
    const d = ((degree % 7) + 7) % 7;
    const o = Math.floor(degree / 7);
    return s.root + scale[d]! + (octave + o) * 12;
  }

  private schedule(step: number, t: number, six: number): void {
    const s = this.style;
    const i = step % 16;
    const bar = Math.floor(step / 16);
    const section = Math.floor(bar / 8) % 2;
    const chord = s.progression[bar % s.progression.length]!;
    const fill = bar % 8 === 7 && i >= 12;

    if (s.kick[i]) this.kick(t);
    if (s.snare[i] || (fill && i % 2 === 0)) this.snare(t, fill ? 0.5 : 0.8);
    if (s.hat[i]) this.hat(t, i % 4 === 0 ? 0.5 : 0.3);

    // bass on the beat with a pickup
    if (i % 4 === 0 || (i === 14 && section === 1)) {
      const deg = i === 14 ? chord[0]! + 4 : chord[0]!;
      this.voice(t, six * (i % 8 === 0 ? 3.5 : 1.8), s.bass, hz(this.scaleNote(deg, -3)), 0.22, 500, 0.01);
    }
    // chords: one per bar, or gated eighths for synthwave
    if (i === 0 || (s.arp && i % 2 === 0)) {
      const len = s.arp ? six * 1.7 : six * 15;
      for (const d of chord) this.voice(t, len, s.pad, hz(this.scaleNote(d, -1)), s.arp ? 0.035 : 0.04, s.padCutoff, s.arp ? 0.005 : 0.25);
    }
    // arpeggio
    if (s.arp) {
      const d = chord[i % chord.length]! + (i % 8 >= 4 ? 7 : 0);
      this.voice(t, six * 0.9, 'square', hz(this.scaleNote(d, 0)), 0.035, 3000, 0.003);
    }
    // lead: a recurring motif with variation
    if (section === 1 || bar % 4 >= 2) {
      if (i % 2 === 0 && this.rng.chance(s.leadDensity)) {
        const m = this.motif[(i / 2 + bar) % this.motif.length]!;
        const deg = chord[0]! + m + (this.rng.chance(0.2) ? 2 : 0);
        const dur = six * (this.rng.chance(0.3) ? 4 : 2);
        this.voice(t, dur, s.lead, hz(this.scaleNote(deg, 0)), s.twang ? 0.05 : 0.04, s.twang ? 2600 : 1800, 0.004, s.twang);
      }
    }
  }

  private voice(t: number, dur: number, type: OscillatorType, f: number, vol: number, cutoff: number, attack: number, twang = false): void {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (twang) {
      o.frequency.setValueAtTime(f * 0.97, t);
      o.frequency.exponentialRampToValueAtTime(f, t + 0.06);
    }
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(cutoff, t);
    if (twang) flt.frequency.exponentialRampToValueAtTime(cutoff * 0.4, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.setTargetAtTime(0.0001, t + Math.max(attack, dur * 0.6), dur * 0.25);
    o.connect(flt).connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur * 1.6 + 0.1);
  }

  private kick(t: number): void {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.5, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + 0.32);
  }

  private snare(t: number, vol: number): void {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1800;
    f.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.25 * vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    src.connect(f).connect(g).connect(this.out);
    src.start(t, Math.random());
    src.stop(t + 0.2);
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(140, t + 0.08);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.12 * vol, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    o.connect(og).connect(this.out);
    o.start(t);
    o.stop(t + 0.12);
  }

  private hat(t: number, vol: number): void {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 7000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.08 * vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    src.connect(f).connect(g).connect(this.out);
    src.start(t, Math.random());
    src.stop(t + 0.06);
  }
}
