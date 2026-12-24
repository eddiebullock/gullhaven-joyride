// Web Audio front door. Nothing makes a sound until `start()` is called from
// the Play click, as browsers require. Synthesis lives in sibling modules.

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
  | 'ticket'
  | 'shove'
  | 'door'
  | 'complain'
  | 'thud'
  | 'bin'
  | 'click';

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

export class AudioSystem {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  music: GainNode | null = null;
  sfx: GainNode | null = null;
  started = false;
  private volumes = { master: 0.8, music: 0.7, sfx: 0.9 };

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctx({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.music = this.ctx.createGain();
      this.sfx = this.ctx.createGain();
      this.music.connect(this.master);
      this.sfx.connect(this.master);
      this.master.connect(this.ctx.destination);
      this.applyVolumes();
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
    this.music.gain.setTargetAtTime(this.volumes.music * 0.55, t, 0.05);
    this.sfx.gain.setTargetAtTime(this.volumes.sfx, t, 0.05);
  }

  play(_name: Sfx, _opts: SfxOpts = {}): void {}
  engine(_f: EngineFrame): void {}
  horn(_on: boolean, _notes: [number, number]): void {}
  jingle(_on: boolean): void {}
  ambience(_f: AmbienceFrame): void {}
  radioOn(_on: boolean): void {}
  radioStep(_dir: 1 | -1): string {
    return '';
  }
  get stationName(): string {
    return '';
  }
  suspend(): void {
    void this.ctx?.suspend();
  }
  resume(): void {
    void this.ctx?.resume();
  }
}
