// Wildacre Zoo's boards, painted into one canvas at load like the town's
// shop signs: the name over the main gate, the Safari Plains arch, a board
// for every pen (its name, its Latin line and a fact) and the buildings'
// name boards. One material, one draw call.

import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  type Vector3,
} from 'three';
import { NIGHT } from './materials';
import type { Pen } from './zooPlan';

export interface ZooSignCell {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  /** Width over height of the artwork. */
  aspect: number;
}

const W = 2048;
const H = 2560;
const BOARD_W = 512;
const BOARD_H = 240;
const TOP = 192;
const LABEL_Y = TOP + 7 * BOARD_H;
const LABEL_W = 512;
const LABEL_H = 88;
/** The zoo map boards: a plan of the zoo, under the name boards. */
const MAP_Y = 2048;
const MAP_S = 512;

/** The pens' board colours, by the kind of place (land, water, farm). */
const STYLES = [
  { bg: '#2e4a3a', band: '#f4d68a', fg: '#fff6e0', sub: '#cfe3c8' },
  { bg: '#1c3f5c', band: '#5fb8a5', fg: '#f6f1e4', sub: '#bfe0ea' },
  { bg: '#6a3a22', band: '#f2932e', fg: '#fff1dc', sub: '#f3d2b0' },
];

const FAMILY = "'Oswald Variable', 'Arial Narrow', sans-serif";
const DISPLAY = "'Anton', Impact, sans-serif";

export class ZooSigns {
  readonly material: MeshStandardMaterial;
  readonly pen = new Map<string, ZooSignCell>();
  readonly label = new Map<string, ZooSignCell>();
  gate: ZooSignCell;
  safari: ZooSignCell;
  /** A plan of the zoo with the walks and the pens (the map boards). */
  plan: ZooSignCell;
  private texture: CanvasTexture | null = null;
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];

  constructor(pens: readonly Pen[], labels: readonly string[], drawPlan?: (ctx: CanvasRenderingContext2D, x: number, y: number, s: number) => void) {
    const cell = (x: number, y: number, w: number, h: number): ZooSignCell => ({
      u0: (x + 2) / W,
      v0: (y + 2) / H,
      u1: (x + w - 2) / W,
      v1: (y + h - 2) / H,
      aspect: w / h,
    });
    this.gate = cell(0, 0, 1024, TOP);
    this.safari = cell(1024, 0, 1024, TOP);
    this.plan = cell(0, MAP_Y, MAP_S, MAP_S);
    pens.forEach((p, i) => this.pen.set(p.id, cell((i % 4) * BOARD_W, TOP + Math.floor(i / 4) * BOARD_H, BOARD_W, BOARD_H)));
    labels.forEach((t, i) => this.label.set(t, cell((i % 4) * LABEL_W, LABEL_Y + Math.floor(i / 4) * LABEL_H, LABEL_W, LABEL_H)));
    this.material = new MeshStandardMaterial({
      emissive: 0xffffff,
      emissiveIntensity: 0.1,
      roughness: 0.6,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    // no canvas outside a browser (the unit tests build the zoo too)
    if (typeof document === 'undefined') return;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    archBoard(ctx, 0, 0, 1024, TOP, 'WILDACRE ZOO', '#1c3f5c', '#f4d68a');
    archBoard(ctx, 1024, 0, 1024, TOP, 'SAFARI PLAINS', '#6a3a22', '#f2932e');
    pens.forEach((p, i) => {
      const water = p.pools && p.pools.length && (p.id === 'penguins' || p.id === 'sealions' || p.id === 'flamingos' || p.id === 'hippos' || p.id === 'crocodiles');
      const farm = p.id === 'farm' || p.id === 'pigs' || p.id === 'llamas' || p.id === 'tortoises';
      penBoard(ctx, (i % 4) * BOARD_W, TOP + Math.floor(i / 4) * BOARD_H, BOARD_W, BOARD_H, p, STYLES[water ? 1 : farm ? 2 : 0]!);
    });
    labels.forEach((t, i) => labelBoard(ctx, (i % 4) * LABEL_W, LABEL_Y + Math.floor(i / 4) * LABEL_H, LABEL_W, LABEL_H, t, i));
    drawPlan?.(ctx, 0, MAP_Y, MAP_S);
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = 8;
    tex.flipY = false;
    this.texture = tex;
    this.material.map = tex;
    this.material.emissiveMap = tex;
    this.material.needsUpdate = true;
  }

  /** A board centred at c facing (fx, fz), w by h. */
  add(c: Vector3, fx: number, fz: number, w: number, h: number, cell: ZooSignCell): void {
    const rx = fz;
    const rz = -fx;
    const hw = w / 2;
    const hh = h / 2;
    const p = (sx: number, sy: number) => [c.x + rx * sx * hw, c.y + sy * hh, c.z + rz * sx * hw];
    const a = p(-1, -1);
    const b = p(1, -1);
    const cc = p(1, 1);
    const d = p(-1, 1);
    this.pos.push(...a, ...b, ...cc, ...a, ...cc, ...d);
    for (let i = 0; i < 6; i++) this.nor.push(fx, 0, fz);
    const { u0, v0, u1, v1 } = cell;
    this.uv.push(u0, v1, u1, v1, u1, v0, u0, v1, u1, v0, u0, v0);
  }

  build(): Mesh | null {
    if (!this.pos.length) return null;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    g.computeBoundingSphere();
    const m = new Mesh(g, this.material);
    m.name = 'zoo signs';
    return m;
  }

  dispose(): void {
    this.texture?.dispose();
    this.material.dispose();
  }

  /** Boards light up a little after dark. */
  update(): void {
    this.material.emissiveIntensity = 0.08 + NIGHT.value * 0.9;
  }
}

function fit(ctx: CanvasRenderingContext2D, text: string, maxW: number, size: number, family: string, weight = ''): number {
  let s = size;
  ctx.font = `${weight}${s}px ${family}`;
  while (ctx.measureText(text).width > maxW && s > 10) {
    s -= 2;
    ctx.font = `${weight}${s}px ${family}`;
  }
  return s;
}

/** The big name over an arch: letters on a painted band with a bright edge and little paw prints. */
function archBoard(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, text: string, bg: string, edge: string): void {
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = edge;
  ctx.lineWidth = 10;
  ctx.strokeRect(x + 12, y + 12, w - 24, h - 24);
  ctx.fillStyle = edge;
  for (const px of [x + 70, x + w - 70]) paw(ctx, px, y + h / 2, 26);
  ctx.fillStyle = '#fff8ec';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  fit(ctx, text, w - 220, 128, DISPLAY);
  ctx.fillText(text, x + w / 2, y + h / 2 + 6);
}

function paw(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.ellipse(x, y + r * 0.35, r * 0.62, r * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
  for (const [dx, dy] of [
    [-0.62, -0.38],
    [-0.22, -0.72],
    [0.22, -0.72],
    [0.62, -0.38],
  ] as const) {
    ctx.beginPath();
    ctx.ellipse(x + dx * r, y + dy * r, r * 0.22, r * 0.27, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** A pen's board: a coloured band with the name, the Latin in italics and the fact underneath. */
function penBoard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  p: Pen,
  st: { bg: string; band: string; fg: string; sub: string },
): void {
  ctx.fillStyle = st.bg;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = st.band;
  ctx.fillRect(x, y, w, 76);
  ctx.strokeStyle = st.band;
  ctx.lineWidth = 5;
  ctx.strokeRect(x + 7, y + 7, w - 14, h - 14);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = st.bg;
  fit(ctx, p.name, w - 50, 54, FAMILY, '700 ');
  ctx.fillText(p.name, x + w / 2, y + 40);
  ctx.fillStyle = st.sub;
  fit(ctx, p.latin, w - 60, 30, FAMILY, 'italic 400 ');
  ctx.fillText(p.latin, x + w / 2, y + 104);
  ctx.fillStyle = st.fg;
  const words = p.fact.split(' ');
  // the fact on one or two lines
  let l1 = p.fact;
  let l2 = '';
  ctx.font = `400 30px ${FAMILY}`;
  if (ctx.measureText(p.fact).width > w - 60) {
    for (let k = words.length - 1; k > 0; k--) {
      const a = words.slice(0, k).join(' ');
      if (ctx.measureText(a).width <= w - 60) {
        l1 = a;
        l2 = words.slice(k).join(' ');
        break;
      }
    }
  }
  fit(ctx, l1, w - 60, 30, FAMILY, '400 ');
  ctx.fillText(l1, x + w / 2, y + (l2 ? 152 : 168));
  if (l2) {
    fit(ctx, l2, w - 60, 30, FAMILY, '400 ');
    ctx.fillText(l2, x + w / 2, y + 192);
  }
}

function labelBoard(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, text: string, i: number): void {
  const st = [
    ['#1c2b45', '#f6e7c8'],
    ['#d8412f', '#fff4e0'],
    ['#2e4a3a', '#f4d68a'],
    ['#f6e7c8', '#1c2b45'],
  ][i % 4]!;
  ctx.fillStyle = st[0]!;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = st[1]!;
  ctx.lineWidth = 4;
  ctx.strokeRect(x + 6, y + 6, w - 12, h - 12);
  ctx.fillStyle = st[1]!;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  fit(ctx, text, w - 40, 56, FAMILY, '700 ');
  ctx.fillText(text, x + w / 2, y + h / 2 + 2);
}
