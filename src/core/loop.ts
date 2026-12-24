// Fixed-step simulation with render interpolation. Long frames are clamped
// so a tab returning from the background does not simulate minutes at once.

import { SIM } from '../config/tuning';

export interface LoopCallbacks {
  fixed(dt: number): void;
  frame(realDt: number, alpha: number): void;
}

export class Loop {
  readonly fixedDt = 1 / SIM.hz;
  /** Scales simulated time (slow motion). 1 = normal. */
  timeScale = 1;
  paused = false;
  private acc = 0;
  private last = -1;
  private raf = 0;
  frameTimeMs = 16;

  constructor(private cb: LoopCallbacks) {}

  start(): void {
    const tick = (t: number) => {
      this.raf = requestAnimationFrame(tick);
      this.tick(t);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
  }

  /** Advance by a wall-clock timestamp in ms. Exposed for tests. */
  tick(t: number): void {
    const t0 = performance.now();
    if (this.last < 0) this.last = t;
    let dt = (t - this.last) / 1000;
    this.last = t;
    if (!(dt > 0)) dt = 0;
    if (dt > SIM.maxFrame) dt = SIM.maxFrame;
    if (!this.paused) {
      this.acc += dt * this.timeScale;
      let steps = 0;
      while (this.acc >= this.fixedDt && steps < SIM.maxStepsPerFrame) {
        this.cb.fixed(this.fixedDt);
        this.acc -= this.fixedDt;
        steps++;
      }
      if (steps >= SIM.maxStepsPerFrame) this.acc = 0;
    }
    this.cb.frame(dt, this.paused ? 1 : this.acc / this.fixedDt);
    this.frameTimeMs = performance.now() - t0;
  }
}
