// The minimap: a round window on the town that turns with the camera, so
// "up" is always the way she is looking. The town is painted once (in an idle
// moment after boot) at a fixed scale; each update just turns and crops that
// picture and draws her, police, challenge starts and the way to a waypoint.
// It redraws about thirty times a second, and not at all while hidden.

import { el } from './dom';
import { drawHeroArrow, drawMarker, drawStore, paintTown, type MapData, type MapLive } from './map';

/**
 * Base picture resolution: pixels per metre. It follows the window's real
 * pixel density (a phone's small window needs far fewer pixels than a laptop's)
 * and is capped so the picture stays small.
 */
const BASE_PPM = 1.4;
const MIN_PPM = 0.6;
const BASE_MAX = 2048;
/** Metres from her to the rim. */
const RANGE = 130;

export class Minimap {
  readonly root: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private base: HTMLCanvasElement | null = null;
  private ppm = BASE_PPM;
  private size = 0;
  private dpr = 1;
  private skip = 0;
  private visible = true;
  /** CSS width from a ResizeObserver, so drawing never forces a layout. */
  private css = 0;
  private north = '';

  constructor(
    parent: HTMLElement,
    private data: MapData,
  ) {
    this.root = el('div', 'minimap', '', parent);
    this.root.setAttribute('data-testid', 'minimap');
    this.canvas = el('canvas', '', undefined, this.root);
    el('div', 'mm-n', 'N', this.root);
    this.ctx = this.canvas.getContext('2d')!;
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver((e) => {
        const w = e[0]?.contentRect.width ?? 0;
        if (w > 0) this.css = w;
      }).observe(this.root);
    }
  }

  /** Paint the town picture now (otherwise it happens on first draw). */
  prepare(): void {
    if (this.base) return;
    const b = this.data.bounds;
    const w = b.maxX - b.minX;
    const h = b.maxZ - b.minZ;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const want = ((this.css || this.root.clientWidth || 176) * dpr * 1.1) / (2 * RANGE);
    this.ppm = Math.min(BASE_PPM, Math.max(MIN_PPM, want), BASE_MAX / Math.max(w, h));
    this.base = paintTown(this.data, Math.ceil(w * this.ppm), Math.ceil(h * this.ppm), {
      scale: this.ppm,
      ox: 0,
      oy: 0,
      dpr: 1,
      k: 1,
      labels: false,
      backdrop: false,
    });
  }

  setVisible(v: boolean): void {
    if (v === this.visible) return;
    this.visible = v;
    this.root.style.display = v ? 'block' : 'none';
    this.skip = 0;
  }

  /**
   * `yaw` is the camera's heading (0 looks along +z). Draws every other call
   * unless `force` is set.
   */
  update(live: MapLive, yaw: number, force = false): void {
    if (!this.visible) return;
    if (!force && this.skip++ % 2 === 1) return;
    this.prepare();
    const base = this.base!;
    const css = this.css || (this.css = this.root.clientWidth) || 160;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (css !== this.size || dpr !== this.dpr) {
      this.size = css;
      this.dpr = dpr;
      this.canvas.width = Math.round(css * dpr);
      this.canvas.height = Math.round(css * dpr);
    }
    const c = this.ctx;
    const W = this.canvas.width;
    const R = W / 2;
    const k = R / RANGE; // canvas pixels per metre
    const b = this.data.bounds;
    const turn = yaw - Math.PI;

    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, W, W);
    c.save();
    c.beginPath();
    c.arc(R, R, R, 0, Math.PI * 2);
    c.clip();
    c.fillStyle = '#2b6f80';
    c.fillRect(0, 0, W, W);
    c.translate(R, R);
    c.rotate(turn);
    // crop the base to a square round her (big enough for any rotation)
    const hx = (live.hero.x - b.minX) * this.ppm;
    const hz = (live.hero.z - b.minZ) * this.ppm;
    const half = RANGE * 1.45 * this.ppm;
    const sx = Math.max(0, hx - half);
    const sy = Math.max(0, hz - half);
    const ex = Math.min(base.width, hx + half);
    const ey = Math.min(base.height, hz + half);
    if (ex > sx && ey > sy) {
      const f = k / this.ppm;
      c.imageSmoothingEnabled = true;
      c.drawImage(base, sx, sy, ex - sx, ey - sy, (sx - hx) * f, (sy - hz) * f, (ex - sx) * f, (ey - sy) * f);
    }
    // world-space things, still in the turned frame
    const ox = live.hero.x;
    const oz = live.hero.z;
    for (const p of live.police) {
      const x = (p.x - ox) * k;
      const y = (p.z - oz) * k;
      if (x * x + y * y > R * R) continue;
      c.beginPath();
      c.arc(x, y, 4.5 * dpr, 0, Math.PI * 2);
      c.fillStyle = '#3d7bff';
      c.fill();
      c.lineWidth = 1.5 * dpr;
      c.strokeStyle = '#fff';
      c.stroke();
    }
    // challenge starts: inside the window, or pinned to the rim
    for (const m of live.markers) {
      let x = (m.x - ox) * k;
      let y = (m.z - oz) * k;
      const d = Math.hypot(x, y);
      const rim = R - 9 * dpr;
      if (d > rim) {
        if (d > R * 2.2) continue; // too far to be worth a rim pin
        x = (x / d) * rim;
        y = (y / d) * rim;
      }
      c.save();
      c.translate(x, y);
      c.rotate(-turn); // icons stay upright
      drawMarker(c, m.kind, 0, 0, 6.5 * dpr, m.medal);
      c.restore();
    }
    // shops: only when they are on the minimap itself, never pinned to the rim
    for (const s of live.stores ?? []) {
      const x = (s.x - ox) * k;
      const y = (s.z - oz) * k;
      if (Math.hypot(x, y) > R - 8 * dpr) continue;
      c.save();
      c.translate(x, y);
      c.rotate(-turn);
      drawStore(c, 0, 0, 6 * dpr);
      c.restore();
    }
    if (live.waypoint) {
      let x = (live.waypoint.x - ox) * k;
      let y = (live.waypoint.z - oz) * k;
      const d = Math.hypot(x, y);
      const rim = R - 7 * dpr;
      const inside = d <= rim;
      if (!inside) {
        x = (x / d) * rim;
        y = (y / d) * rim;
      }
      c.save();
      c.translate(x, y);
      c.rotate(Math.atan2(y, x) + Math.PI / 2);
      c.beginPath();
      if (inside) c.arc(0, 0, 6 * dpr, 0, Math.PI * 2);
      else {
        c.moveTo(0, -8 * dpr);
        c.lineTo(6 * dpr, 4 * dpr);
        c.lineTo(-6 * dpr, 4 * dpr);
        c.closePath();
      }
      c.fillStyle = '#ffcf3a';
      c.fill();
      c.lineWidth = 1.5 * dpr;
      c.strokeStyle = '#1c2b45';
      c.stroke();
      c.restore();
    }
    // her, in the middle
    c.rotate(-live.hero.facing + Math.PI);
    drawHeroArrow(c, 6.5 * dpr, 2 * dpr);
    c.restore();

    // the rim and north
    c.beginPath();
    c.arc(R, R, R - 1.5 * dpr, 0, Math.PI * 2);
    c.lineWidth = 3 * dpr;
    c.strokeStyle = 'rgba(28, 43, 69, 0.9)';
    c.stroke();
    // north is -z: where does it land after the turn?
    const na = turn - Math.PI / 2;
    const n = this.root.lastElementChild as HTMLElement;
    const nr = css / 2 - 9;
    const t = `translate(${(Math.cos(na) * nr).toFixed(1)}px, ${(Math.sin(na) * nr).toFixed(1)}px)`;
    if (t !== this.north) n.style.transform = this.north = t;
  }
}
