// The town map (M): land and sea shaded from the terrain, every building,
// every street with its name, the ramps, the chips she has found, police on
// her tail, and where she is. The town part is drawn once per window size.

import { el } from './dom';

export interface MapRoad {
  name: string;
  kind: string;
  half: number;
  closed: boolean;
  pts: { x: number; z: number }[];
}

export interface MapData {
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  seaLevel: number | null;
  heightAt(x: number, z: number): number;
  roads: readonly MapRoad[];
  lots: readonly { x: number; z: number; yaw: number; w: number; d: number }[];
  places: readonly { name: string; x: number; z: number; big: boolean }[];
  ramps: readonly { x: number; z: number; yaw: number }[];
}

export interface MapLive {
  hero: { x: number; z: number; facing: number };
  chips: readonly { x: number; z: number }[];
  chipCount: number;
  chipTotal: number;
  police: readonly { x: number; z: number }[];
}

const SEA = '#3d8f96';
const SEA_DEEP = '#2b6f80';
const SAND = '#ecdcab';
const GRASS = '#a9c788';
const ROCK = '#9a9487';
const BUILDING = '#c98f6b';
const ROAD = '#f6e7c8';
const CASING = '#1c2b45';
const PIER = '#b98a5a';
const INK = '#1c2b45';

export class CityMap {
  readonly root: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private legend: HTMLDivElement;
  private base: HTMLCanvasElement | null = null;
  private baseKey = '';
  private scale = 1;
  private ox = 0;
  private oy = 0;
  open = false;

  constructor(
    parent: HTMLElement,
    private data: MapData,
  ) {
    this.root = el('div', 'citymap', '', parent);
    this.canvas = el('canvas', '', undefined, this.root);
    this.legend = el('div', 'legend', '', this.root);
    this.root.style.display = 'none';
  }

  show(live: MapLive): void {
    this.open = true;
    this.root.style.display = 'block';
    this.draw(live);
  }

  hide(): void {
    this.open = false;
    this.root.style.display = 'none';
  }

  /** World x, z to canvas pixels (north, -z, is up). */
  private px(x: number, z: number): [number, number] {
    return [this.ox + (x - this.data.bounds.minX) * this.scale, this.oy + (z - this.data.bounds.minZ) * this.scale];
  }

  private draw(live: MapLive): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(window.innerWidth * dpr);
    const h = Math.round(window.innerHeight * dpr);
    this.canvas.width = w;
    this.canvas.height = h;
    this.canvas.style.width = `${window.innerWidth}px`;
    this.canvas.style.height = `${window.innerHeight}px`;
    const b = this.data.bounds;
    const pad = 36 * dpr;
    this.scale = Math.min((w - pad * 2) / (b.maxX - b.minX), (h - pad * 2) / (b.maxZ - b.minZ));
    this.ox = (w - (b.maxX - b.minX) * this.scale) / 2;
    this.oy = (h - (b.maxZ - b.minZ) * this.scale) / 2;
    const key = `${w}x${h}`;
    if (!this.base || this.baseKey !== key) {
      this.base = this.drawBase(w, h, dpr);
      this.baseKey = key;
    }
    const c = this.canvas.getContext('2d')!;
    c.drawImage(this.base, 0, 0);

    // found chips
    for (const ch of live.chips) {
      const [x, y] = this.px(ch.x, ch.z);
      c.beginPath();
      c.arc(x, y, 5 * dpr, 0, Math.PI * 2);
      c.fillStyle = '#f5a623';
      c.fill();
      c.lineWidth = 1.5 * dpr;
      c.strokeStyle = INK;
      c.stroke();
    }
    // police
    for (const p of live.police) {
      const [x, y] = this.px(p.x, p.z);
      c.beginPath();
      c.arc(x, y, 5 * dpr, 0, Math.PI * 2);
      c.fillStyle = '#3d7bff';
      c.fill();
      c.strokeStyle = '#fff';
      c.lineWidth = 1.5 * dpr;
      c.stroke();
    }
    // her
    const [hx, hy] = this.px(live.hero.x, live.hero.z);
    c.save();
    c.translate(hx, hy);
    // facing 0 looks along +z, which is down the map
    c.rotate(-live.hero.facing + Math.PI);
    const s = 9 * dpr;
    c.beginPath();
    c.moveTo(0, -s * 1.3);
    c.lineTo(s * 0.9, s);
    c.lineTo(0, s * 0.45);
    c.lineTo(-s * 0.9, s);
    c.closePath();
    c.fillStyle = '#f2932e';
    c.fill();
    c.lineWidth = 2.5 * dpr;
    c.strokeStyle = INK;
    c.stroke();
    c.restore();
    c.beginPath();
    c.arc(hx, hy, 22 * dpr, 0, Math.PI * 2);
    c.strokeStyle = 'rgba(242, 147, 46, 0.55)';
    c.lineWidth = 3 * dpr;
    c.stroke();

    this.legend.innerHTML =
      `<b>GULLHAVEN</b><span class="me">You</span><span class="chip">Golden chips ${live.chipCount}/${live.chipTotal}</span>` +
      (live.police.length ? '<span class="cop">Police</span>' : '') +
      '<span class="ramp">Ramps</span><span><kbd>M</kbd> or <kbd>Esc</kbd> close</span>';
  }

  private drawBase(w: number, h: number, dpr: number): HTMLCanvasElement {
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const c = cv.getContext('2d')!;
    const d = this.data;
    const b = d.bounds;
    const sea = d.seaLevel ?? -1e9;
    c.fillStyle = 'rgba(16, 24, 40, 0.92)';
    c.fillRect(0, 0, w, h);

    // land and sea, shaded by slope (light from the north west)
    const step = 4;
    const cell = Math.max(1, step * this.scale);
    for (let z = b.minZ; z < b.maxZ; z += step) {
      for (let x = b.minX; x < b.maxX; x += step) {
        const y = d.heightAt(x + step / 2, z + step / 2);
        const [px, py] = this.px(x, z);
        if (y < sea) {
          c.fillStyle = y < sea - 6 ? SEA_DEEP : SEA;
        } else {
          const gx = d.heightAt(x + step, z + step / 2) - d.heightAt(x, z + step / 2);
          const gz = d.heightAt(x + step / 2, z + step) - d.heightAt(x + step / 2, z);
          const light = Math.max(-0.18, Math.min(0.12, (gx + gz) * 0.05));
          const steep = Math.hypot(gx, gz) > 2.6;
          c.fillStyle = shade(steep ? ROCK : y < sea + 2.2 ? SAND : GRASS, light);
        }
        c.fillRect(px, py, cell + 0.6, cell + 0.6);
      }
    }

    // buildings
    c.fillStyle = BUILDING;
    c.strokeStyle = 'rgba(28, 43, 69, 0.55)';
    c.lineWidth = 1 * dpr;
    for (const l of d.lots) {
      const [px, py] = this.px(l.x, l.z);
      c.save();
      c.translate(px, py);
      c.rotate(-l.yaw);
      c.fillRect((-l.w / 2) * this.scale, (-l.d / 2) * this.scale, l.w * this.scale, l.d * this.scale);
      c.strokeRect((-l.w / 2) * this.scale, (-l.d / 2) * this.scale, l.w * this.scale, l.d * this.scale);
      c.restore();
    }

    // roads: casing, then fill
    const path = (r: MapRoad) => {
      c.beginPath();
      r.pts.forEach((p, i) => {
        const [x, y] = this.px(p.x, p.z);
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      });
      if (r.closed) c.closePath();
    };
    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (const r of d.roads) {
      path(r);
      c.strokeStyle = CASING;
      c.lineWidth = Math.max(2 * dpr, r.half * 2 * this.scale + 2.5 * dpr);
      c.stroke();
    }
    for (const r of d.roads) {
      path(r);
      c.strokeStyle = r.kind === 'pier' ? PIER : r.kind === 'main' ? '#ffe9b8' : ROAD;
      c.lineWidth = Math.max(1.2 * dpr, r.half * 2 * this.scale);
      c.stroke();
    }

    // street names along the longer roads
    c.font = `600 ${Math.round(10.5 * dpr)}px 'Oswald Variable', 'Arial Narrow', sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const r of d.roads) {
      if (r.pts.length < 30 || r.kind === 'plaza' || r.kind === 'yard') continue;
      const mid = r.pts[Math.floor(r.pts.length / 2)]!;
      const nxt = r.pts[Math.min(r.pts.length - 1, Math.floor(r.pts.length / 2) + 3)]!;
      const [x, y] = this.px(mid.x, mid.z);
      const [x2, y2] = this.px(nxt.x, nxt.z);
      let a = Math.atan2(y2 - y, x2 - x);
      if (a > Math.PI / 2) a -= Math.PI;
      if (a < -Math.PI / 2) a += Math.PI;
      c.save();
      c.translate(x, y);
      c.rotate(a);
      c.lineWidth = 3 * dpr;
      c.strokeStyle = 'rgba(246, 231, 200, 0.9)';
      c.strokeText(r.name, 0, 0);
      c.fillStyle = INK;
      c.fillText(r.name, 0, 0);
      c.restore();
    }

    // ramps
    for (const r of d.ramps) {
      const [x, y] = this.px(r.x, r.z);
      c.save();
      c.translate(x, y);
      c.rotate(-r.yaw + Math.PI);
      const s = 6 * dpr;
      c.beginPath();
      c.moveTo(0, -s);
      c.lineTo(s * 0.8, s * 0.7);
      c.lineTo(-s * 0.8, s * 0.7);
      c.closePath();
      c.fillStyle = '#d8412f';
      c.fill();
      c.strokeStyle = '#fff';
      c.lineWidth = 1.2 * dpr;
      c.stroke();
      c.restore();
    }

    // places
    for (const p of d.places) {
      const [x, y] = this.px(p.x, p.z);
      c.font = p.big ? `${Math.round(22 * dpr)}px 'Anton', 'Impact', sans-serif` : `600 ${Math.round(12 * dpr)}px 'Oswald Variable', 'Arial Narrow', sans-serif`;
      const text = p.big ? p.name.toUpperCase() : p.name;
      c.lineWidth = (p.big ? 5 : 3.5) * dpr;
      c.strokeStyle = 'rgba(28, 43, 69, 0.85)';
      c.strokeText(text, x, y);
      c.fillStyle = p.big ? '#f6e7c8' : '#ffe9b8';
      c.fillText(text, x, y);
    }
    return cv;
  }
}

function shade(hex: string, light: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * (1 + light))));
  return `rgb(${f((n >> 16) & 255)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
}
