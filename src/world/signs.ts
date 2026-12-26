// Shop signs and billboards, painted into one canvas atlas at load. Painted
// boards by day, and the neon ones glow at night. One material, one draw call.

import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { BILLBOARDS, SHOP_NAMES } from '../config/personal';
import { NIGHT } from './materials';

export interface SignCell {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  text: string;
  neon: boolean;
  /** Width / height of the artwork. */
  aspect: number;
}

const W = 2048;
const H = 2048;

const BOARD_STYLES = [
  { bg: '#1c2b45', fg: '#f6e7c8', edge: '#f2932e' },
  { bg: '#d8412f', fg: '#fff4e0', edge: '#1c2b45' },
  { bg: '#5fb8a5', fg: '#10202e', edge: '#f6e7c8' },
  { bg: '#f6e7c8', fg: '#1c2b45', edge: '#d8412f' },
  { bg: '#2e4a3a', fg: '#f4d68a', edge: '#f4d68a' },
  { bg: '#6a2a3e', fg: '#ffe2c4', edge: '#ffb35c' },
];
const NEON = ['#ff4fa3', '#4ff0ff', '#ffd84f', '#8aff6a', '#ff8a3d', '#b48cff'];

export class SignAtlas {
  readonly shop: SignCell[] = [];
  readonly neon: SignCell[] = [];
  readonly billboard: SignCell[] = [];
  /** The container ship's name, and its port of registry. */
  readonly ship: SignCell[] = [];
  readonly material: MeshStandardMaterial;
  private texture: CanvasTexture;

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    // Shop boards: 4 columns x 12 rows of 512 x 112
    const cw = 512;
    const ch = 112;
    let k = 0;
    const names = SHOP_NAMES.length ? SHOP_NAMES : ['Shop'];
    for (let i = 0; i < 24; i++, k++) {
      const x = (k % 4) * cw;
      const y = Math.floor(k / 4) * ch;
      const text = names[i % names.length]!;
      board(ctx, x, y, cw, ch, text, BOARD_STYLES[i % BOARD_STYLES.length]!);
      this.shop.push(cell(x, y, cw, ch, text, false));
    }
    for (let i = 0; i < 24; i++, k++) {
      const x = (k % 4) * cw;
      const y = Math.floor(k / 4) * ch;
      const text = names[(i * 7 + 3) % names.length]!;
      neon(ctx, x, y, cw, ch, text, NEON[i % NEON.length]!);
      this.neon.push(cell(x, y, cw, ch, text, true));
    }
    // Billboards: 2 columns of 1024 x 256 below
    const top = 12 * ch;
    const bw = 1024;
    const bh = 256;
    const lines = BILLBOARDS.length ? BILLBOARDS : ['GULLHAVEN'];
    for (let i = 0; i < 6; i++) {
      const x = (i % 2) * bw;
      const y = top + Math.floor(i / 2) * bh;
      if (y + bh > H) break;
      billboard(ctx, x, y, bw, bh, lines[i % lines.length]!, i);
      this.billboard.push(cell(x, y, bw, bh, lines[i % lines.length]!, false));
    }
    // the ship's boards, in the strip left under the billboards
    const sy = top + 2 * bh;
    ['BIG BISCUIT', 'GULLHAVEN'].forEach((text, i) => {
      nameBoard(ctx, i * 1024, sy, 1024, H - sy, text);
      this.ship.push(cell(i * 1024, sy, 1024, H - sy, text, false));
    });
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = 8;
    tex.flipY = false;
    this.texture = tex;
    this.material = new MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: 0xffffff,
      emissiveIntensity: 0.1,
      roughness: 0.55,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
  }

  /** Signs brighten as night falls. */
  update(): void {
    this.material.emissiveIntensity = 0.08 + NIGHT.value * 1.6;
  }

  dispose(): void {
    this.texture.dispose();
    this.material.dispose();
  }
}

function cell(x: number, y: number, w: number, h: number, text: string, isNeon: boolean): SignCell {
  const pad = 2;
  return {
    u0: (x + pad) / W,
    v0: (y + pad) / H,
    u1: (x + w - pad) / W,
    v1: (y + h - pad) / H,
    text,
    neon: isNeon,
    aspect: w / h,
  };
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number, size: number, family: string): number {
  let s = size;
  ctx.font = `${s}px ${family}`;
  while (ctx.measureText(text).width > maxW && s > 12) {
    s -= 2;
    ctx.font = `${s}px ${family}`;
  }
  return s;
}

function board(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  text: string,
  st: { bg: string; fg: string; edge: string },
): void {
  ctx.fillStyle = st.bg;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = st.edge;
  ctx.lineWidth = 6;
  ctx.strokeRect(x + 8, y + 8, w - 16, h - 16);
  ctx.fillStyle = st.fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  fitText(ctx, text.toUpperCase(), w - 56, 62, "'Oswald Variable', 'Arial Narrow', sans-serif");
  ctx.fillText(text.toUpperCase(), x + w / 2, y + h / 2 + 2);
  // weathering
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.06})`;
    ctx.fillRect(x + Math.random() * w, y + Math.random() * h, 2 + Math.random() * 12, 1 + Math.random() * 3);
  }
}

/** A ship's name board: white letters on the hull's navy, with a thin white edge. */
function nameBoard(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, text: string): void {
  ctx.fillStyle = '#26375a';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#f4f1e8';
  ctx.lineWidth = 4;
  ctx.strokeRect(x + 10, y + 10, w - 20, h - 20);
  ctx.fillStyle = '#f4f1e8';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  fitText(ctx, text, w - 90, 120, "'Oswald Variable', 'Arial Narrow', sans-serif");
  ctx.fillText(text, x + w / 2, y + h / 2 + 4);
}

function neon(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, text: string, color: string): void {
  ctx.fillStyle = '#07070c';
  ctx.fillRect(x, y, w, h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  fitText(ctx, text, w - 70, 64, "'Anton', Impact, sans-serif");
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = 22;
  ctx.fillStyle = color;
  ctx.fillText(text, x + w / 2, y + h / 2 + 3);
  ctx.shadowBlur = 8;
  ctx.fillText(text, x + w / 2, y + h / 2 + 3);
  ctx.restore();
  ctx.fillStyle = '#ffffff';
  ctx.globalAlpha = 0.55;
  ctx.fillText(text, x + w / 2, y + h / 2 + 3);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.shadowColor = color;
  ctx.shadowBlur = 10;
  ctx.strokeRect(x + 10, y + 10, w - 20, h - 20);
  ctx.shadowBlur = 0;
}

function billboard(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, text: string, i: number): void {
  const grads = [
    ['#f2932e', '#d8412f'],
    ['#1c2b45', '#3d5a8a'],
    ['#5fb8a5', '#2f7f86'],
    ['#ffb35c', '#f6e7c8'],
    ['#d8412f', '#6a2a3e'],
    ['#2b3a66', '#e8826a'],
  ][i % 6]!;
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, grads[0]!);
  g.addColorStop(1, grads[1]!);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  // sun stripes
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  for (let k = 0; k < 6; k++) ctx.fillRect(x, y + h * 0.55 + k * 14, w, 6);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const dark = i % 6 === 3;
  ctx.fillStyle = dark ? '#1c2b45' : '#fff8ec';
  const words = text.split(' ');
  let l1 = text;
  let l2 = '';
  if (text.length > 22) {
    const mid = Math.ceil(words.length / 2);
    l1 = words.slice(0, mid).join(' ');
    l2 = words.slice(mid).join(' ');
  }
  const fam = "'Anton', Impact, sans-serif";
  if (l2) {
    const s = Math.min(fitText(ctx, l1, w - 80, 96, fam), fitText(ctx, l2, w - 80, 96, fam));
    ctx.font = `${s}px ${fam}`;
    ctx.fillText(l1, x + w / 2, y + h * 0.33);
    ctx.fillText(l2, x + w / 2, y + h * 0.7);
  } else {
    fitText(ctx, l1, w - 80, 120, fam);
    ctx.fillText(l1, x + w / 2, y + h / 2);
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 10;
  ctx.strokeRect(x + 5, y + 5, w - 10, h - 10);
}

/** Collects sign quads and builds one mesh. */
export class SignBuilder {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];

  /** Quad centred at c, facing direction (fx, fz), size w x h. */
  add(c: Vector3, fx: number, fz: number, w: number, h: number, cellRef: SignCell): void {
    const rx = fz;
    const rz = -fx;
    const hw = w / 2;
    const hh = h / 2;
    // (rx, rz) is the viewer's right when looking at the sign
    const p = (sx: number, sy: number) => [c.x + rx * sx * hw, c.y + sy * hh, c.z + rz * sx * hw];
    const a = p(-1, -1);
    const b = p(1, -1);
    const cc = p(1, 1);
    const d = p(-1, 1);
    this.pos.push(...a, ...b, ...cc, ...a, ...cc, ...d);
    for (let i = 0; i < 6; i++) this.nor.push(fx, 0, fz);
    const { u0, v0, u1, v1 } = cellRef;
    // canvas y grows downward and flipY is off, so v0 is the top
    this.uv.push(u0, v1, u1, v1, u1, v0, u0, v1, u1, v0, u0, v0);
  }

  build(mat: MeshStandardMaterial): Mesh | null {
    if (!this.pos.length) return null;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    g.computeBoundingSphere();
    const m = new Mesh(g, mat);
    m.receiveShadow = true;
    return m;
  }
}
