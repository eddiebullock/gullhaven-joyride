// The town map (M): land and sea shaded from the terrain, every building,
// every street with its name, the ramps, the chips she has found, police on
// her tail, and where she is. The town part is drawn once per window size.

import type { ChallengeKind } from '../challenges/rules';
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
  /** The helicopters' pads and the boats' moorings (painted once, with the town). */
  helipads?: readonly { x: number; z: number }[];
  moorings?: readonly { x: number; z: number }[];
  /** The airfield's runway, and where the plane waits. */
  runways?: readonly { x0: number; x1: number; z: number; width: number }[];
  planes?: readonly { x: number; z: number; yaw: number }[];
  /** Ground painted a colour (the zoo's pens and pools), drawn under the buildings. */
  areas?: readonly { pts: readonly (readonly [number, number])[]; color: string; edge?: string }[];
}

export interface MapLive {
  hero: { x: number; z: number; facing: number };
  chips: readonly { x: number; z: number }[];
  chipCount: number;
  chipTotal: number;
  police: readonly { x: number; z: number }[];
  /** Challenge starts. */
  markers: readonly MapMarker[];
  /** Where she asked to be shown the way to, if anywhere. */
  waypoint: { x: number; z: number } | null;
  /** The shops (green $ signs). */
  stores?: readonly { x: number; z: number }[];
}

/** A shop on the maps: a green disc with a dollar sign. */
export function drawStore(c: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = '#1c7a4a';
  c.fill();
  c.lineWidth = Math.max(1.5, r * 0.2);
  c.strokeStyle = '#7cf0a4';
  c.stroke();
  c.fillStyle = '#f6e7c8';
  c.font = `700 ${Math.round(r * 1.35)}px 'Oswald Variable', sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('$', x, y + r * 0.06);
}

export type MarkerKind = ChallengeKind;

export interface MapMarker {
  x: number;
  z: number;
  kind: MarkerKind;
  /** Best medal so far: 0 none, 1 bronze, 2 silver, 3 gold. */
  medal: number;
}

export const MEDAL_COLOURS = ['#f6e7c8', '#cd7f45', '#cfd6de', '#ffcf3a'];

/**
 * A challenge icon, ringed in its medal colour: a chequered tile (race), a
 * running shoe (foot race), a starburst (smash), a beacon (getaway), a ramp
 * and a hop (the stunt), tyre swirls (drift), a car's arc (big air), a
 * diamond with three sparks (beacon hunt), a speedometer (speed trap), a
 * flame (wrecking), a stopwatch (holding out) or a ring with a plane
 * through it (a flying course).
 */
export function drawMarker(c: CanvasRenderingContext2D, kind: MarkerKind, x: number, y: number, r: number, medal: number): void {
  c.save();
  c.translate(x, y);
  c.beginPath();
  c.arc(0, 0, r, 0, Math.PI * 2);
  c.fillStyle = '#1c2b45';
  c.fill();
  c.lineWidth = Math.max(1.5, r * 0.22);
  c.strokeStyle = MEDAL_COLOURS[medal] ?? MEDAL_COLOURS[0]!;
  c.stroke();
  const s = r * 0.55;
  if (kind === 'race') {
    for (let i = 0; i < 2; i++)
      for (let j = 0; j < 2; j++) {
        c.fillStyle = (i + j) % 2 ? '#1c2b45' : '#f6e7c8';
        c.fillRect(-s + i * s, -s + j * s, s, s);
      }
    c.strokeStyle = '#f6e7c8';
    c.lineWidth = Math.max(1, r * 0.08);
    c.strokeRect(-s, -s, s * 2, s * 2);
  } else if (kind === 'jump') {
    // a ramp with a car-sized hop over it
    c.beginPath();
    c.moveTo(-s, s * 0.7);
    c.lineTo(s, s * 0.7);
    c.lineTo(s, -s * 0.1);
    c.closePath();
    c.fillStyle = '#5fe0c8';
    c.fill();
    c.beginPath();
    c.arc(-s * 0.1, -s * 0.35, s * 0.32, 0, Math.PI * 2);
    c.fillStyle = '#f6e7c8';
    c.fill();
  } else if (kind === 'run') {
    // a trainer, toe to the right
    c.beginPath();
    c.moveTo(-s * 0.95, s * 0.55);
    c.lineTo(s * 1.0, s * 0.55);
    c.quadraticCurveTo(s * 1.05, -s * 0.05, s * 0.35, -s * 0.1);
    c.lineTo(-s * 0.15, -s * 0.7);
    c.lineTo(-s * 0.95, -s * 0.7);
    c.closePath();
    c.fillStyle = '#ff6fae';
    c.fill();
    c.fillStyle = '#f6e7c8';
    c.fillRect(-s * 0.95, s * 0.3, s * 1.95, s * 0.25);
  } else if (kind === 'drift') {
    // two curling tyre marks
    c.lineWidth = Math.max(1.5, s * 0.32);
    c.lineCap = 'round';
    c.strokeStyle = '#b07cff';
    for (const k of [-1, 1]) {
      c.beginPath();
      c.arc(s * 0.15 * k, 0, s * (k > 0 ? 0.85 : 0.45), Math.PI * 0.15, Math.PI * 1.35);
      c.stroke();
    }
  } else if (kind === 'hunt') {
    // a white diamond, three small ones scattered round it
    const gem = (gx: number, gy: number, gr: number) => {
      c.beginPath();
      c.moveTo(gx, gy - gr);
      c.lineTo(gx + gr * 0.7, gy);
      c.lineTo(gx, gy + gr);
      c.lineTo(gx - gr * 0.7, gy);
      c.closePath();
      c.fill();
    };
    c.fillStyle = '#f4f8ff';
    gem(0, s * 0.1, s * 0.75);
    gem(-s * 0.85, -s * 0.6, s * 0.3);
    gem(s * 0.85, -s * 0.6, s * 0.3);
    gem(s * 0.8, s * 0.75, s * 0.25);
  } else if (kind === 'air') {
    // a car's arc between two ramps
    c.beginPath();
    c.moveTo(-s, s * 0.75);
    c.lineTo(-s * 0.35, s * 0.75);
    c.lineTo(-s * 0.35, s * 0.25);
    c.closePath();
    c.moveTo(s, s * 0.75);
    c.lineTo(s * 0.35, s * 0.75);
    c.lineTo(s * 0.35, s * 0.25);
    c.closePath();
    c.fillStyle = '#c6f25a';
    c.fill();
    c.beginPath();
    c.arc(0, s * 0.35, s * 0.6, Math.PI * 1.1, Math.PI * 1.9);
    c.lineWidth = Math.max(1, s * 0.16);
    c.strokeStyle = '#f6e7c8';
    c.stroke();
    c.beginPath();
    c.arc(0, -s * 0.28, s * 0.24, 0, Math.PI * 2);
    c.fillStyle = '#c6f25a';
    c.fill();
  } else if (kind === 'speed') {
    // a speedometer with its needle well over
    c.beginPath();
    c.arc(0, s * 0.3, s * 0.95, Math.PI, Math.PI * 2);
    c.lineWidth = Math.max(1.5, s * 0.28);
    c.strokeStyle = '#2fd4ff';
    c.stroke();
    c.beginPath();
    c.moveTo(0, s * 0.3);
    c.lineTo(s * 0.7, -s * 0.35);
    c.lineWidth = Math.max(1, s * 0.18);
    c.lineCap = 'round';
    c.strokeStyle = '#f6e7c8';
    c.stroke();
  } else if (kind === 'wreck') {
    // a flame
    c.beginPath();
    c.moveTo(0, -s * 1.05);
    c.quadraticCurveTo(s * 0.95, -s * 0.1, s * 0.6, s * 0.55);
    c.quadraticCurveTo(0, s * 1.05, -s * 0.6, s * 0.55);
    c.quadraticCurveTo(-s * 0.95, -s * 0.1, 0, -s * 1.05);
    c.fillStyle = '#e23c3c';
    c.fill();
    c.beginPath();
    c.moveTo(0, -s * 0.25);
    c.quadraticCurveTo(s * 0.45, s * 0.2, s * 0.25, s * 0.55);
    c.quadraticCurveTo(0, s * 0.75, -s * 0.25, s * 0.55);
    c.quadraticCurveTo(-s * 0.45, s * 0.2, 0, -s * 0.25);
    c.fillStyle = '#ffcf3a';
    c.fill();
  } else if (kind === 'sky') {
    // a ring in the sky, with a little plane flying through it
    c.beginPath();
    c.ellipse(0, 0, s * 0.5, s * 0.95, 0, 0, Math.PI * 2);
    c.lineWidth = Math.max(1.5, s * 0.24);
    c.strokeStyle = '#ff7ae0';
    c.stroke();
    c.fillStyle = '#f6e7c8';
    c.beginPath();
    c.moveTo(s * 1.05, 0);
    c.lineTo(-s * 0.75, -s * 0.16);
    c.lineTo(-s * 0.75, s * 0.16);
    c.closePath();
    c.fill();
    c.beginPath();
    c.moveTo(s * 0.25, 0);
    c.lineTo(-s * 0.15, -s * 0.7);
    c.lineTo(-s * 0.35, -s * 0.7);
    c.lineTo(-s * 0.2, 0);
    c.lineTo(-s * 0.35, s * 0.7);
    c.lineTo(-s * 0.15, s * 0.7);
    c.closePath();
    c.fill();
  } else if (kind === 'drop') {
    // a parachute: a canopy, its lines and her under it
    c.beginPath();
    c.arc(0, -s * 0.15, s * 0.95, Math.PI * 1.08, Math.PI * 1.92);
    c.lineTo(s * 0.62, -s * 0.5);
    c.arc(0, s * 0.35, s * 0.85, Math.PI * 1.75, Math.PI * 1.25, true);
    c.closePath();
    c.fillStyle = '#ff5a1e';
    c.fill();
    c.beginPath();
    c.moveTo(-s * 0.85, -s * 0.5);
    c.lineTo(0, s * 0.6);
    c.lineTo(s * 0.85, -s * 0.5);
    c.lineWidth = Math.max(1, s * 0.1);
    c.strokeStyle = '#f6e7c8';
    c.stroke();
    c.beginPath();
    c.arc(0, s * 0.75, s * 0.22, 0, Math.PI * 2);
    c.fillStyle = '#f6e7c8';
    c.fill();
  } else if (kind === 'survive') {
    // a stopwatch
    c.beginPath();
    c.arc(0, s * 0.15, s * 0.8, 0, Math.PI * 2);
    c.fillStyle = '#4f8cff';
    c.fill();
    c.fillStyle = '#4f8cff';
    c.fillRect(-s * 0.18, -s * 1.0, s * 0.36, s * 0.3);
    c.beginPath();
    c.moveTo(0, s * 0.15);
    c.lineTo(0, -s * 0.4);
    c.moveTo(0, s * 0.15);
    c.lineTo(s * 0.4, s * 0.3);
    c.lineWidth = Math.max(1, s * 0.16);
    c.lineCap = 'round';
    c.strokeStyle = '#f6e7c8';
    c.stroke();
  } else if (kind === 'smash') {
    c.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const rr = i % 2 ? s * 0.45 : s * 1.05;
      c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    c.closePath();
    c.fillStyle = '#f2932e';
    c.fill();
  } else {
    c.beginPath();
    c.arc(0, 0, s, Math.PI / 2, (Math.PI * 3) / 2);
    c.fillStyle = '#3d7bff';
    c.fill();
    c.beginPath();
    c.arc(0, 0, s, -Math.PI / 2, Math.PI / 2);
    c.fillStyle = '#ff3b3b';
    c.fill();
  }
  c.restore();
}

/** Her arrow, pointing up at rotation 0. */
export function drawHeroArrow(c: CanvasRenderingContext2D, s: number, lineWidth: number): void {
  c.beginPath();
  c.moveTo(0, -s * 1.3);
  c.lineTo(s * 0.9, s);
  c.lineTo(0, s * 0.45);
  c.lineTo(-s * 0.9, s);
  c.closePath();
  c.fillStyle = '#f2932e';
  c.fill();
  c.lineWidth = lineWidth;
  c.strokeStyle = INK;
  c.stroke();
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

/** How far in the town map zooms, over the whole-island view. */
const ZOOM_MAX = 6;
const BACKDROP = 'rgba(16, 24, 40, 0.92)';

export class CityMap {
  readonly root: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private legend: HTMLDivElement;
  private base: HTMLCanvasElement | null = null;
  /** The view the base picture was painted at. */
  private baseView = { key: '', scale: 1, ox: 0, oy: 0 };
  private scale = 1;
  /** Label scale for small screens. */
  private k = 1;
  private ox = 0;
  private oy = 0;
  private dpr = 1;
  private w = 0;
  private h = 0;
  /** The map's own area on the canvas (above the legend): its middle and height. */
  private mx = 0;
  private my = 0;
  private mapH = 1;
  private fit = 1;
  /** Zoom over the whole-island view (1), and the world point in the middle of the map. */
  zoom = 1;
  cx = 0;
  cz = 0;
  private live: MapLive | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  private gesture = { moved: false, multi: false, x: 0, y: 0 };
  /** When the view last moved: while it is moving, the old picture is stretched, not repainted. */
  private movedAt = 0;
  private queued = false;
  private crispTimer = 0;
  private legendHtml = '';
  open = false;

  constructor(
    parent: HTMLElement,
    private data: MapData,
  ) {
    this.root = el('div', 'citymap', '', parent);
    this.canvas = el('canvas', '', undefined, this.root);
    this.legend = el('div', 'legend', '', this.root);
    const controls = el('div', 'map-controls', '', this.root);
    const button = (label: string, id: string, title: string, act: () => void, word = false) => {
      const b = el('button', word ? 'word' : '', label, controls);
      b.dataset.testid = id;
      b.title = title;
      b.setAttribute('aria-label', title);
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        act();
      });
    };
    button('+', 'map-zoom-in', 'Zoom in', () => this.zoomBy(1.6));
    button('\u2212', 'map-zoom-out', 'Zoom out', () => this.zoomBy(1 / 1.6));
    button('Me', 'map-me', 'Show where I am', () => this.centreOnHer(), true);
    button('All', 'map-fit', 'Show the whole island', () => this.setView(1), true);
    this.root.style.display = 'none';
    this.root.classList.add('interactive');

    // one finger or the mouse drags the map, two fingers pinch it, a tap closes it
    this.root.addEventListener('pointerdown', (e) => {
      if (!this.open || (e.target as HTMLElement).closest('.map-controls')) return;
      try {
        this.root.setPointerCapture(e.pointerId);
      } catch {
        // not every pointer can be captured; the drag still works without it
      }
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) this.gesture = { moved: false, multi: false, x: e.clientX, y: e.clientY };
      else this.gesture.multi = true;
    });
    this.root.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const [ax, ay, aSpread] = this.spread();
      p.x = e.clientX;
      p.y = e.clientY;
      const [bx, by, bSpread] = this.spread();
      if (this.pointers.size === 1 && !this.gesture.moved) {
        if (Math.hypot(e.clientX - this.gesture.x, e.clientY - this.gesture.y) < 8) return;
        this.gesture.moved = true;
        // the first few pixels of the drag count too
        this.panBy(e.clientX - this.gesture.x - (bx - ax), e.clientY - this.gesture.y - (by - ay));
      }
      this.gesture.moved = true;
      this.root.classList.add('dragging');
      // move the pinch's middle with the fingers, then zoom about it
      this.panBy(bx - ax, by - ay);
      if (this.pointers.size >= 2 && aSpread > 4) this.zoomAt(bx, by, bSpread / aSpread);
    });
    const release = (e: PointerEvent) => {
      if (!this.pointers.delete(e.pointerId)) return;
      if (this.pointers.size) return;
      this.root.classList.remove('dragging');
      const tap = e.type === 'pointerup' && !this.gesture.moved && !this.gesture.multi;
      if (tap && this.open && performance.now() - this.shownAt > 250) {
        e.preventDefault();
        this.onTap?.();
      }
    };
    this.root.addEventListener('pointerup', release);
    this.root.addEventListener('pointercancel', release);
    this.root.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        if (!this.open) return;
        const step = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
        this.zoomAt(e.clientX, e.clientY, Math.exp(-Math.max(-240, Math.min(240, step)) * 0.0018));
      },
      { passive: false },
    );
    window.addEventListener('keydown', (e) => {
      if (!this.open || e.repeat) return;
      if (e.key === '+' || e.key === '=') this.zoomBy(1.6);
      else if (e.key === '-' || e.key === '_') this.zoomBy(1 / 1.6);
      else if (e.key === '0') this.setView(1);
      else if (e.key === 'c' || e.key === 'C') this.centreOnHer();
    });
    window.addEventListener('resize', () => {
      if (this.open) this.redraw();
    });
  }

  /** A tap or click on the map (the game closes it). */
  onTap: (() => void) | null = null;
  private shownAt = 0;

  show(live: MapLive): void {
    this.open = true;
    this.shownAt = performance.now();
    this.live = live;
    this.pointers.clear();
    this.root.style.display = 'block';
    // zoomed in: open on her; otherwise the whole island
    if (this.zoom > 1) {
      this.cx = live.hero.x;
      this.cz = live.hero.z;
    }
    this.draw();
  }

  hide(): void {
    this.open = false;
    this.pointers.clear();
    this.root.classList.remove('dragging');
    this.root.style.display = 'none';
  }

  /** Zoom (1 is the whole island) and, optionally, the world point to put in the middle. */
  setView(zoom: number, x?: number, z?: number): void {
    this.zoom = zoom;
    if (x !== undefined && z !== undefined) {
      this.cx = x;
      this.cz = z;
    }
    this.redraw(true);
  }

  private zoomBy(f: number): void {
    this.zoomAt(window.innerWidth / 2, this.my / this.dpr, f);
    this.redraw(true);
  }

  private centreOnHer(): void {
    if (!this.live) return;
    this.setView(Math.max(this.zoom, 2.5), this.live.hero.x, this.live.hero.z);
  }

  /** Middle of the pointers, and how far apart they are (CSS pixels). */
  private spread(): [number, number, number] {
    let x = 0;
    let y = 0;
    for (const p of this.pointers.values()) {
      x += p.x;
      y += p.y;
    }
    const n = Math.max(1, this.pointers.size);
    x /= n;
    y /= n;
    let d = 0;
    for (const p of this.pointers.values()) d += Math.hypot(p.x - x, p.y - y);
    return [x, y, d / n];
  }

  private panBy(dx: number, dy: number): void {
    if (!dx && !dy) return;
    this.cx -= (dx * this.dpr) / this.scale;
    this.cz -= (dy * this.dpr) / this.scale;
    this.clampView();
    this.redraw();
  }

  /** Zoom by f, keeping the world point under (sx, sy) where it is. */
  private zoomAt(sx: number, sy: number, f: number): void {
    const b = this.data.bounds;
    const X = sx * this.dpr;
    const Y = sy * this.dpr;
    const wx = b.minX + (X - this.ox) / this.scale;
    const wz = b.minZ + (Y - this.oy) / this.scale;
    this.zoom = Math.max(1, Math.min(ZOOM_MAX, this.zoom * f));
    const scale = this.fit * this.zoom;
    this.cx = wx + (this.mx - X) / scale;
    this.cz = wz + (this.my - Y) / scale;
    this.clampView();
    this.redraw();
  }

  /** Work out the canvas size, the whole-island scale and, from the zoom and middle, the view. */
  private layout(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(window.innerWidth * dpr);
    const h = Math.round(window.innerHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.canvas.style.width = `${window.innerWidth}px`;
      this.canvas.style.height = `${window.innerHeight}px`;
    }
    this.dpr = dpr;
    this.w = w;
    this.h = h;
    const b = this.data.bounds;
    // a short phone screen: smaller labels, and room under the map for the legend
    const short = window.innerHeight < 520;
    this.k = Math.max(0.62, Math.min(1, window.innerHeight / 640));
    const pad = 36 * dpr;
    const padTop = (short ? 14 : 36) * dpr;
    const padBottom = (short ? 62 : 36) * dpr;
    this.fit = Math.min((w - pad * 2) / (b.maxX - b.minX), (h - padTop - padBottom) / (b.maxZ - b.minZ));
    this.mapH = h - padTop - padBottom;
    this.mx = w / 2;
    this.my = padTop + this.mapH / 2;
    this.clampView();
  }

  /** Zoom within limits, and the island kept on screen: at the whole-island zoom, it is centred. */
  private clampView(): void {
    const b = this.data.bounds;
    this.zoom = Math.max(1, Math.min(ZOOM_MAX, this.zoom));
    if (this.zoom < 1.02) this.zoom = 1;
    this.scale = this.fit * this.zoom;
    const hw = this.w / 2 / this.scale;
    const hh = this.mapH / 2 / this.scale;
    const midX = (b.minX + b.maxX) / 2;
    const midZ = (b.minZ + b.maxZ) / 2;
    this.cx = hw * 2 >= b.maxX - b.minX ? midX : Math.max(b.minX + hw, Math.min(b.maxX - hw, this.cx));
    this.cz = hh * 2 >= b.maxZ - b.minZ ? midZ : Math.max(b.minZ + hh, Math.min(b.maxZ - hh, this.cz));
    this.ox = this.mx - (this.cx - b.minX) * this.scale;
    this.oy = this.my - (this.cz - b.minZ) * this.scale;
  }

  /** Draw on the next frame; while the view is moving the old picture is stretched to fit. */
  private redraw(crisp = false): void {
    if (!crisp) this.movedAt = performance.now();
    else this.movedAt = 0;
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      if (this.open) this.draw();
    });
  }

  /** World x, z to canvas pixels (north, -z, is up). */
  private px(x: number, z: number): [number, number] {
    return [this.ox + (x - this.data.bounds.minX) * this.scale, this.oy + (z - this.data.bounds.minZ) * this.scale];
  }

  private draw(): void {
    const live = this.live;
    if (!live) return;
    this.layout();
    const { w, h, dpr } = this;
    const key = `${w}x${h}:${this.scale.toFixed(4)}:${Math.round(this.ox)}:${Math.round(this.oy)}`;
    const moving = performance.now() - this.movedAt < 160;
    if (!this.base || (this.baseView.key !== key && !moving)) {
      this.base = paintTown(this.data, w, h, { scale: this.scale, ox: this.ox, oy: this.oy, dpr, k: this.k, labels: true, backdrop: false, zoom: this.zoom });
      this.baseView = { key, scale: this.scale, ox: this.ox, oy: this.oy };
    }
    if (this.baseView.key !== key) {
      // come back for a sharp picture once it has stopped moving
      clearTimeout(this.crispTimer);
      this.crispTimer = window.setTimeout(() => this.redraw(true), 180);
    }
    const c = this.canvas.getContext('2d')!;
    c.clearRect(0, 0, w, h);
    c.fillStyle = BACKDROP;
    c.fillRect(0, 0, w, h);
    const r = this.scale / this.baseView.scale;
    c.imageSmoothingEnabled = true;
    c.drawImage(this.base, this.ox - this.baseView.ox * r, this.oy - this.baseView.oy * r, w * r, h * r);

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
    // shops, then challenges
    for (const s of live.stores ?? []) {
      const [x, y] = this.px(s.x, s.z);
      drawStore(c, x, y, 9 * dpr);
    }
    for (const m of live.markers) {
      const [x, y] = this.px(m.x, m.z);
      drawMarker(c, m.kind, x, y, 9 * dpr, m.medal);
    }
    // the way she asked for
    if (live.waypoint) {
      const [x, y] = this.px(live.waypoint.x, live.waypoint.z);
      c.beginPath();
      c.arc(x, y, 14 * dpr, 0, Math.PI * 2);
      c.lineWidth = 3 * dpr;
      c.strokeStyle = '#ffcf3a';
      c.stroke();
    }
    // her
    const [hx, hy] = this.px(live.hero.x, live.hero.z);
    c.save();
    c.translate(hx, hy);
    // facing 0 looks along +z, which is down the map
    c.rotate(-live.hero.facing + Math.PI);
    drawHeroArrow(c, 9 * dpr, 2.5 * dpr);
    c.restore();
    c.beginPath();
    c.arc(hx, hy, 22 * dpr, 0, Math.PI * 2);
    c.strokeStyle = 'rgba(242, 147, 46, 0.55)';
    c.lineWidth = 3 * dpr;
    c.stroke();

    this.root.classList.toggle('zoomed', this.zoom > 1);
    const legend =
      `<b>GULLHAVEN</b><span class="me">You</span><span class="chip">Golden chips ${live.chipCount}/${live.chipTotal}</span>` +
      (live.police.length ? '<span class="cop">Police</span>' : '') +
      '<span class="ramp">Ramps</span>' +
      (live.markers.length ? '<span class="challenge">Challenges</span>' : '') +
      (live.stores?.length ? '<span class="shop">Shops</span>' : '') +
      '<span class="keys-only">Scroll to zoom, drag to move, <kbd>M</kbd> or <kbd>Esc</kbd> close</span><span class="touch-only">Pinch to zoom, drag to move, tap to close</span>';
    if (this.legendHtml !== legend) this.legend.innerHTML = this.legendHtml = legend;
  }
}

const TERRAIN_STEP = 4;
const terrainCache = new WeakMap<MapData, HTMLCanvasElement>();

/** Land and sea as one pixel per 4 m cell, made once and shared by the map and the minimap. */
function terrainImage(d: MapData): HTMLCanvasElement {
  const cached = terrainCache.get(d);
  if (cached) return cached;
  const b = d.bounds;
  const sea = d.seaLevel ?? -1e9;
  const step = TERRAIN_STEP;
  const cols = Math.ceil((b.maxX - b.minX) / step);
  const rows = Math.ceil((b.maxZ - b.minZ) / step);
  const small = document.createElement('canvas');
  small.width = cols;
  small.height = rows;
  const sc = small.getContext('2d')!;
  const img = sc.createImageData(cols, rows);
  const pix = img.data;
  const rgb = (hex: string, light: number, i: number) => {
    const n = parseInt(hex.slice(1), 16);
    const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * (1 + light))));
    pix[i] = f((n >> 16) & 255);
    pix[i + 1] = f((n >> 8) & 255);
    pix[i + 2] = f(n & 255);
    pix[i + 3] = 255;
  };
  for (let r = 0; r < rows; r++) {
    const z = b.minZ + r * step;
    for (let k = 0; k < cols; k++) {
      const x = b.minX + k * step;
      const i = (r * cols + k) * 4;
      const y = d.heightAt(x + step / 2, z + step / 2);
      if (y < sea) {
        rgb(y < sea - 6 ? SEA_DEEP : SEA, 0, i);
        continue;
      }
      const gx = d.heightAt(x + step, z + step / 2) - d.heightAt(x, z + step / 2);
      const gz = d.heightAt(x + step / 2, z + step) - d.heightAt(x + step / 2, z);
      const light = Math.max(-0.18, Math.min(0.12, (gx + gz) * 0.05));
      const steep = Math.hypot(gx, gz) > 2.6;
      rgb(steep ? ROCK : y < sea + 2.2 ? SAND : GRASS, light, i);
    }
  }
  sc.putImageData(img, 0, 0);
  terrainCache.set(d, small);
  return small;
}

/** How to lay the town onto a canvas: pixels per metre and where the bounds' corner lands. */
export interface TownView {
  scale: number;
  ox: number;
  oy: number;
  dpr: number;
  /** Label scale (small screens). */
  k: number;
  /** Street names and place labels (the minimap leaves them out). */
  labels: boolean;
  /** Fill the whole canvas with the dark backdrop first. */
  backdrop: boolean;
  /** How far the town map is zoomed in (shorter streets get their names). */
  zoom?: number;
}

/** The town drawn once: terrain, buildings, roads, ramps and, optionally, labels. */
export function paintTown(d: MapData, w: number, h: number, v: TownView): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const c = cv.getContext('2d')!;
  const b = d.bounds;
  const dpr = v.dpr;
  const px = (x: number, z: number): [number, number] => [v.ox + (x - b.minX) * v.scale, v.oy + (z - b.minZ) * v.scale];
  if (v.backdrop) {
    c.fillStyle = 'rgba(16, 24, 40, 0.92)';
    c.fillRect(0, 0, w, h);
  }

  // land and sea, shaded by slope (light from the north west): one pixel
  // per 4 m cell, scaled up smoothly, so hills shade without banding
  const small = terrainImage(d);
  const step = TERRAIN_STEP;
  c.imageSmoothingEnabled = true;
  c.imageSmoothingQuality = 'high';
  const [x0, y0] = px(b.minX, b.minZ);
  c.drawImage(small, x0, y0, small.width * step * v.scale, small.height * step * v.scale);

  // painted ground: the zoo's pens and pools
  for (const a of d.areas ?? []) {
    c.beginPath();
    a.pts.forEach(([ax, az], i) => {
      const [x, y] = px(ax, az);
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    });
    c.closePath();
    c.fillStyle = a.color;
    c.fill();
    if (a.edge) {
      c.strokeStyle = a.edge;
      c.lineWidth = 1 * dpr;
      c.stroke();
    }
  }

  // buildings
  c.fillStyle = BUILDING;
  c.strokeStyle = 'rgba(28, 43, 69, 0.55)';
  c.lineWidth = 1 * dpr;
  for (const l of d.lots) {
    const [lx, ly] = px(l.x, l.z);
    c.save();
    c.translate(lx, ly);
    c.rotate(-l.yaw);
    c.fillRect((-l.w / 2) * v.scale, (-l.d / 2) * v.scale, l.w * v.scale, l.d * v.scale);
    c.strokeRect((-l.w / 2) * v.scale, (-l.d / 2) * v.scale, l.w * v.scale, l.d * v.scale);
    c.restore();
  }

  // roads: casing, then fill
  const path = (r: MapRoad) => {
    c.beginPath();
    r.pts.forEach((p, i) => {
      const [x, y] = px(p.x, p.z);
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
    c.lineWidth = Math.max(2 * dpr, r.half * 2 * v.scale + 2.5 * dpr);
    c.stroke();
  }
  for (const r of d.roads) {
    path(r);
    c.strokeStyle = r.kind === 'pier' ? PIER : r.kind === 'main' ? '#ffe9b8' : ROAD;
    c.lineWidth = Math.max(1.2 * dpr, r.half * 2 * v.scale);
    c.stroke();
  }

  // street names along the longer roads
  if (v.labels) {
    c.font = `600 ${Math.round(10.5 * dpr * Math.max(0.8, v.k))}px 'Oswald Variable', 'Arial Narrow', sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const r of d.roads) {
      if (r.pts.length < Math.max(8, 30 / (v.zoom ?? 1)) || r.kind === 'plaza' || r.kind === 'yard') continue;
      const mid = r.pts[Math.floor(r.pts.length / 2)]!;
      const nxt = r.pts[Math.min(r.pts.length - 1, Math.floor(r.pts.length / 2) + 3)]!;
      const [x, y] = px(mid.x, mid.z);
      const [x2, y2] = px(nxt.x, nxt.z);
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
  }

  // the runway: dark, with its centre line
  for (const rw of d.runways ?? []) {
    const [x0, y0] = px(rw.x0, rw.z - rw.width / 2);
    const [x1, y1] = px(rw.x1, rw.z + rw.width / 2);
    c.fillStyle = '#3a3d42';
    c.fillRect(x0, y0, x1 - x0, Math.max(2 * dpr, y1 - y0));
    c.strokeStyle = 'rgba(243, 241, 234, 0.9)';
    c.lineWidth = Math.max(1, 0.12 * (y1 - y0));
    c.setLineDash([6 * dpr, 6 * dpr]);
    c.beginPath();
    c.moveTo(x0 + (x1 - x0) * 0.08, (y0 + y1) / 2);
    c.lineTo(x1 - (x1 - x0) * 0.08, (y0 + y1) / 2);
    c.stroke();
    c.setLineDash([]);
  }

  // ramps
  for (const r of d.ramps) {
    const [x, y] = px(r.x, r.z);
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

  // the helipad: a white H on a dark disc; the moorings: a little white hull
  for (const h of d.helipads ?? []) {
    const [x, y] = px(h.x, h.z);
    const s = 7 * dpr;
    c.beginPath();
    c.arc(x, y, s, 0, Math.PI * 2);
    c.fillStyle = '#1c2b45';
    c.fill();
    c.strokeStyle = '#f2b84a';
    c.lineWidth = 1.5 * dpr;
    c.stroke();
    c.fillStyle = '#f6f2e8';
    c.fillRect(x - s * 0.5, y - s * 0.55, s * 0.24, s * 1.1);
    c.fillRect(x + s * 0.26, y - s * 0.55, s * 0.24, s * 1.1);
    c.fillRect(x - s * 0.3, y - s * 0.12, s * 0.6, s * 0.24);
  }
  // the plane: a little white cross of wings and a body, pointing the way it faces
  for (const p of d.planes ?? []) {
    const [x, y] = px(p.x, p.z);
    const s = 7 * dpr;
    c.save();
    c.translate(x, y);
    c.rotate(-p.yaw + Math.PI);
    c.fillStyle = '#f6f2e8';
    c.strokeStyle = '#1c2b45';
    c.lineWidth = 1 * dpr;
    c.beginPath();
    c.moveTo(0, -s);
    c.lineTo(s * 0.18, -s * 0.55);
    c.lineTo(s, -s * 0.15);
    c.lineTo(s, s * 0.1);
    c.lineTo(s * 0.18, -s * 0.05);
    c.lineTo(s * 0.14, s * 0.55);
    c.lineTo(s * 0.45, s * 0.8);
    c.lineTo(s * 0.45, s);
    c.lineTo(-s * 0.45, s);
    c.lineTo(-s * 0.45, s * 0.8);
    c.lineTo(-s * 0.14, s * 0.55);
    c.lineTo(-s * 0.18, -s * 0.05);
    c.lineTo(-s, s * 0.1);
    c.lineTo(-s, -s * 0.15);
    c.lineTo(-s * 0.18, -s * 0.55);
    c.closePath();
    c.fill();
    c.stroke();
    c.restore();
  }
  for (const m of d.moorings ?? []) {
    const [x, y] = px(m.x, m.z);
    const s = 5 * dpr;
    c.beginPath();
    c.moveTo(x - s, y - s * 0.3);
    c.lineTo(x + s * 0.6, y - s * 0.3);
    c.lineTo(x + s, y);
    c.lineTo(x + s * 0.6, y + s * 0.3);
    c.lineTo(x - s, y + s * 0.3);
    c.closePath();
    c.fillStyle = '#f6f2e8';
    c.fill();
    c.strokeStyle = '#1c2b45';
    c.lineWidth = 1 * dpr;
    c.stroke();
  }

  // places
  for (const p of v.labels ? d.places : []) {
    const [x, y] = px(p.x, p.z);
    c.font = p.big ? `${Math.round(22 * dpr * v.k)}px 'Anton', 'Impact', sans-serif` : `600 ${Math.round(12 * dpr * Math.max(0.8, v.k))}px 'Oswald Variable', 'Arial Narrow', sans-serif`;
    const text = p.big ? p.name.toUpperCase() : p.name;
    c.lineWidth = (p.big ? 5 : 3.5) * dpr * v.k;
    c.strokeStyle = 'rgba(28, 43, 69, 0.85)';
    c.strokeText(text, x, y);
    c.fillStyle = p.big ? '#f6e7c8' : '#ffe9b8';
    c.fillText(text, x, y);
  }
  return cv;
}
