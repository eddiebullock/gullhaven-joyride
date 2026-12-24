// Procedural surface textures, generated at load into two texture arrays:
// a detail map (RGB multiplier on the vertex colour, alpha = glass mask) and a
// normal map. Every layer tiles seamlessly. No image files, nothing to license.

import {
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
} from 'three';

export const SURF = {
  plain: 0,
  plaster: 1,
  brick: 2,
  wood: 3,
  metal: 4,
  roofTile: 5,
  asphalt: 6,
  pavement: 7,
  cobble: 8,
  sand: 9,
  grass: 10,
  rock: 11,
  concrete: 12,
  window: 13,
  shopfront: 14,
  fabric: 15,
  slate: 16,
  stone: 17,
} as const;

export type SurfLayer = (typeof SURF)[keyof typeof SURF];
export const LAYER_COUNT = 18;
const N = 256;

function hash2(x: number, y: number, seed: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Periodic value noise on the unit square with `period` lattice cells. */
function vnoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const xa = ((x0 % period) + period) % period;
  const xb = (xa + 1) % period;
  const ya = ((y0 % period) + period) % period;
  const yb = (ya + 1) % period;
  const a = hash2(xa, ya, seed);
  const b = hash2(xb, ya, seed);
  const c = hash2(xa, yb, seed);
  const d = hash2(xb, yb, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function fbm(u: number, v: number, period: number, seed: number, oct = 4): number {
  let s = 0;
  let amp = 0.5;
  let p = period;
  let norm = 0;
  for (let i = 0; i < oct; i++) {
    s += amp * vnoise(u, v, p, seed + i * 17);
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return s / norm;
}

/** Periodic Voronoi: distance to nearest and second-nearest jittered point, plus cell id. */
function voronoi(u: number, v: number, cells: number, seed: number): [number, number, number] {
  const x = u * cells;
  const y = v * cells;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let d1 = 9;
  let d2 = 9;
  let id = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const cx = xi + i;
      const cy = yi + j;
      const wx = ((cx % cells) + cells) % cells;
      const wy = ((cy % cells) + cells) % cells;
      const px = cx + 0.15 + 0.7 * hash2(wx, wy, seed);
      const py = cy + 0.15 + 0.7 * hash2(wx, wy, seed + 9);
      const d = Math.hypot(px - x, py - y);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        id = hash2(wx, wy, seed + 3);
      } else if (d < d2) d2 = d;
    }
  }
  return [d1, d2, id];
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

interface Texel {
  /** height 0..1 for the normal map */
  h: number;
  /** albedo multiplier */
  r: number;
  g: number;
  b: number;
  /** glass mask */
  a: number;
}

type LayerFn = (u: number, v: number, out: Texel) => void;

const layers: { fn: LayerFn; normal: number }[] = [];
layers[SURF.plain] = {
  normal: 0,
  fn: (_u, _v, o) => {
    o.h = 0;
    o.r = o.g = o.b = 1;
    o.a = 0;
  },
};
layers[SURF.plaster] = {
  normal: 1.2,
  fn: (u, v, o) => {
    const n = fbm(u, v, 8, 11, 5);
    const stain = smooth(0.55, 0.8, fbm(u, v, 3, 12, 3));
    o.h = n;
    const k = 0.9 + n * 0.14 - stain * 0.06;
    o.r = k;
    o.g = k;
    o.b = k * 0.99;
    o.a = 0;
  },
};
layers[SURF.brick] = {
  normal: 3,
  fn: (u, v, o) => {
    const rows = 16;
    const y = v * rows;
    const row = Math.floor(y);
    const x = u * 8 + (row % 2) * 0.5;
    const col = Math.floor(x);
    const fx = x - col;
    const fy = y - row;
    const mortar = Math.min(fx, 1 - fx) * 8 < 0.35 || Math.min(fy, 1 - fy) * 16 < 1.1 ? 1 : 0;
    const id = hash2(((col % 8) + 8) % 8, row % rows, 21);
    const n = fbm(u, v, 32, 22, 3);
    o.h = mortar ? 0.1 : 0.75 + n * 0.25;
    const k = mortar ? 1.08 : 0.72 + id * 0.24 + n * 0.1;
    o.r = k;
    o.g = k * (mortar ? 1 : 0.93);
    o.b = k * (mortar ? 0.98 : 0.88);
    o.a = 0;
  },
};
layers[SURF.wood] = {
  normal: 2.2,
  fn: (u, v, o) => {
    const planks = 6;
    const y = v * planks;
    const p = Math.floor(y);
    const fy = y - p;
    const gap = Math.min(fy, 1 - fy) < 0.05 ? 1 : 0;
    const id = hash2(p, 0, 31);
    const grain = fbm(u * 1 + id, v * 6, 4, 32 + p, 4);
    const stripes = 0.5 + 0.5 * Math.sin((u * 40 + grain * 6) * Math.PI);
    o.h = gap ? 0 : 0.6 + stripes * 0.2;
    const k = gap ? 0.45 : 0.78 + id * 0.18 + stripes * 0.08;
    o.r = k;
    o.g = k * 0.95;
    o.b = k * 0.9;
    o.a = 0;
  },
};
layers[SURF.metal] = {
  normal: 2.5,
  fn: (u, v, o) => {
    const ridge = 0.5 + 0.5 * Math.cos(u * Math.PI * 2 * 16);
    const streak = fbm(u * 4, v, 8, 41, 3);
    const rust = smooth(0.62, 0.85, fbm(u, v, 5, 42, 4));
    o.h = ridge;
    const k = 0.82 + ridge * 0.14 - streak * 0.08;
    o.r = k + rust * 0.05;
    o.g = k - rust * 0.12;
    o.b = k - rust * 0.2;
    o.a = 0;
  },
};
layers[SURF.roofTile] = {
  normal: 3,
  fn: (u, v, o) => {
    const rows = 10;
    const y = v * rows;
    const row = Math.floor(y);
    const fy = y - row;
    const x = u * 12 + (row % 2) * 0.5;
    const fx = x - Math.floor(x);
    const curve = Math.sin(fx * Math.PI);
    const id = hash2(Math.floor(x) % 12, row, 51);
    o.h = curve * 0.6 + fy * 0.4;
    const shade = 0.62 + fy * 0.38;
    const k = shade * (0.85 + id * 0.2) * (0.85 + curve * 0.15);
    o.r = k;
    o.g = k * 0.96;
    o.b = k * 0.94;
    o.a = 0;
  },
};
layers[SURF.slate] = {
  normal: 2.4,
  fn: (u, v, o) => {
    const rows = 12;
    const y = v * rows;
    const row = Math.floor(y);
    const fy = y - row;
    const x = u * 8 + (row % 2) * 0.5;
    const col = Math.floor(x);
    const fx = x - col;
    const edge = Math.min(fx, 1 - fx) < 0.04 ? 1 : 0;
    const id = hash2(((col % 8) + 8) % 8, row, 61);
    const n = fbm(u, v, 16, 62, 3);
    o.h = edge ? 0.2 : 0.4 + fy * 0.6;
    const k = (edge ? 0.6 : 0.78 + id * 0.2) * (0.75 + fy * 0.25) + n * 0.06;
    o.r = k;
    o.g = k;
    o.b = k * 1.03;
    o.a = 0;
  },
};
layers[SURF.asphalt] = {
  normal: 1.4,
  fn: (u, v, o) => {
    const n = fbm(u, v, 16, 71, 5);
    const speck = hash2(Math.floor(u * N), Math.floor(v * N), 72);
    const patch = smooth(0.6, 0.75, fbm(u, v, 3, 73, 3));
    const crack = Math.abs(fbm(u, v, 4, 74, 4) - 0.5) < 0.008 ? 1 : 0;
    o.h = n * 0.6 + (speck > 0.92 ? 0.3 : 0);
    let k = 0.86 + n * 0.16 + (speck > 0.9 ? 0.12 : 0) - patch * 0.08 - crack * 0.25;
    k = Math.max(0.5, k);
    o.r = k;
    o.g = k;
    o.b = k * 1.02;
    o.a = 0;
  },
};
layers[SURF.pavement] = {
  normal: 2.2,
  fn: (u, v, o) => {
    const x = u * 4;
    const y = v * 4;
    const fx = x - Math.floor(x);
    const fy = y - Math.floor(y);
    const groove = Math.min(fx, 1 - fx, fy, 1 - fy) < 0.025 ? 1 : 0;
    const id = hash2(Math.floor(x), Math.floor(y), 81);
    const n = fbm(u, v, 16, 82, 4);
    o.h = groove ? 0 : 0.7 + n * 0.3;
    const k = groove ? 0.7 : 0.88 + id * 0.1 + n * 0.08;
    o.r = k;
    o.g = k;
    o.b = k * 0.98;
    o.a = 0;
  },
};
layers[SURF.cobble] = {
  normal: 3.2,
  fn: (u, v, o) => {
    const [d1, d2, id] = voronoi(u, v, 10, 91);
    const edge = d2 - d1;
    const stone = smooth(0.02, 0.18, edge);
    o.h = stone * (1 - d1 * 0.6);
    const k = (0.55 + stone * 0.4) * (0.85 + id * 0.25);
    o.r = k;
    o.g = k * 0.97;
    o.b = k * 0.93;
    o.a = 0;
  },
};
layers[SURF.sand] = {
  normal: 1.3,
  fn: (u, v, o) => {
    const n = fbm(u, v, 24, 101, 4);
    const ripple = 0.5 + 0.5 * Math.sin((v * 10 + fbm(u, v, 4, 102, 3) * 2.5) * Math.PI * 2);
    const grain = hash2(Math.floor(u * N), Math.floor(v * N), 103);
    o.h = ripple * 0.5 + n * 0.3;
    const k = 0.9 + n * 0.1 + ripple * 0.04 + (grain - 0.5) * 0.08;
    o.r = k;
    o.g = k;
    o.b = k * 0.97;
    o.a = 0;
  },
};
layers[SURF.grass] = {
  normal: 1.6,
  fn: (u, v, o) => {
    const n = fbm(u, v, 8, 111, 5);
    const blade = hash2(Math.floor(u * N), Math.floor(v * N * 0.5), 112);
    const clump = fbm(u, v, 3, 113, 3);
    o.h = blade * 0.5 + n * 0.5;
    const k = 0.78 + n * 0.22 + (blade - 0.5) * 0.14;
    o.r = k * (0.92 + clump * 0.16);
    o.g = k;
    o.b = k * (0.88 + clump * 0.1);
    o.a = 0;
  },
};
layers[SURF.rock] = {
  normal: 3,
  fn: (u, v, o) => {
    const strata = 0.5 + 0.5 * Math.sin((v * 7 + fbm(u, v, 4, 121, 4) * 3) * Math.PI * 2);
    const n = fbm(u, v, 12, 122, 5);
    const [d1, d2] = voronoi(u, v, 6, 123);
    const crack = smooth(0.0, 0.08, d2 - d1);
    o.h = n * 0.6 + strata * 0.2 + crack * 0.2;
    const k = (0.72 + n * 0.25 + strata * 0.08) * (0.75 + crack * 0.25);
    o.r = k;
    o.g = k * 0.97;
    o.b = k * 0.94;
    o.a = 0;
  },
};
layers[SURF.concrete] = {
  normal: 1.2,
  fn: (u, v, o) => {
    const n = fbm(u, v, 10, 131, 5);
    const blot = smooth(0.55, 0.75, fbm(u, v, 4, 132, 3));
    const joint = Math.min(u, 1 - u, v, 1 - v) < 0.008 ? 1 : 0;
    o.h = joint ? 0 : 0.6 + n * 0.3;
    const k = joint ? 0.6 : 0.88 + n * 0.12 - blot * 0.08;
    o.r = k;
    o.g = k;
    o.b = k * 0.99;
    o.a = 0;
  },
};
layers[SURF.window] = {
  normal: 1.8,
  fn: (u, v, o) => {
    // One window per tile: frame, two panes and a sill line.
    const f = 0.09;
    const inFrame = u < f || u > 1 - f || v < f || v > 1 - f;
    const mullion = Math.abs(u - 0.5) < 0.025 || Math.abs(v - 0.58) < 0.022;
    if (inFrame || mullion) {
      o.h = 1;
      o.r = o.g = o.b = 1;
      o.a = 0;
      return;
    }
    // glass: dark with a soft vertical reflection gradient and a hint of curtain
    const curtain = u < 0.2 || u > 0.8 ? 0.25 : 0;
    const grad = 0.25 + v * 0.25;
    o.h = 0.2;
    o.r = grad * 0.55 + curtain * 0.3;
    o.g = grad * 0.68 + curtain * 0.2;
    o.b = grad * 0.9 + curtain * 0.1;
    o.a = 1;
  },
};
layers[SURF.shopfront] = {
  normal: 1.5,
  fn: (u, v, o) => {
    const f = 0.05;
    const kick = v < 0.18;
    const inFrame = u < f || u > 1 - f || v > 1 - f || (v > 0.18 && v < 0.22);
    const mull = Math.abs(u - 0.5) < 0.015;
    if (kick || inFrame || mull) {
      o.h = kick ? 0.6 : 1;
      o.r = o.g = o.b = kick ? 0.75 : 1;
      o.a = 0;
      return;
    }
    const shelf = Math.abs(((v - 0.22) * 5) % 1) < 0.08 && u > 0.1 && u < 0.9 ? 0.35 : 0;
    const grad = 0.3 + v * 0.2;
    o.h = 0.2;
    o.r = grad * 0.62 + shelf;
    o.g = grad * 0.72 + shelf * 0.8;
    o.b = grad * 0.85 + shelf * 0.5;
    o.a = 1;
  },
};
layers[SURF.fabric] = {
  normal: 1,
  fn: (u, v, o) => {
    const w = 0.5 + 0.25 * (Math.sin(u * Math.PI * 2 * 64) + Math.sin(v * Math.PI * 2 * 64));
    const n = fbm(u, v, 8, 151, 3);
    o.h = w;
    const k = 0.9 + w * 0.08 + n * 0.05;
    o.r = o.g = o.b = k;
    o.a = 0;
  },
};
layers[SURF.stone] = {
  normal: 2.8,
  fn: (u, v, o) => {
    const rows = 5;
    const y = v * rows;
    const row = Math.floor(y);
    const x = u * 3 + hash2(row, 0, 171) * 0.7;
    const col = Math.floor(x);
    const fx = x - col;
    const fy = y - row;
    const joint = Math.min(fx, 1 - fx) * 3 < 0.04 || Math.min(fy, 1 - fy) * 5 < 0.12 ? 1 : 0;
    const id = hash2(col % 3, row, 172);
    const n = fbm(u, v, 16, 173, 4);
    o.h = joint ? 0 : 0.6 + n * 0.4;
    const k = joint ? 0.55 : 0.75 + id * 0.2 + n * 0.12;
    o.r = k;
    o.g = k * 0.98;
    o.b = k * 0.95;
    o.a = 0;
  },
};

let cache: { albedo: DataArrayTexture; normal: DataArrayTexture } | null = null;

/** Build (once) and return the surface texture arrays. */
export function surfaceTextures(): { albedo: DataArrayTexture; normal: DataArrayTexture } {
  if (cache) return cache;
  const albedo = new Uint8Array(N * N * 4 * LAYER_COUNT);
  const normal = new Uint8Array(N * N * 4 * LAYER_COUNT);
  const heights = new Float32Array(N * N);
  const t: Texel = { h: 0, r: 1, g: 1, b: 1, a: 0 };
  for (let l = 0; l < LAYER_COUNT; l++) {
    const layer = layers[l];
    if (!layer) throw new Error(`missing surface layer ${l}`);
    const base = l * N * N * 4;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        layer.fn(x / N, y / N, t);
        const i = base + (y * N + x) * 4;
        albedo[i] = Math.round(clamp01(t.r * 0.8) * 255);
        albedo[i + 1] = Math.round(clamp01(t.g * 0.8) * 255);
        albedo[i + 2] = Math.round(clamp01(t.b * 0.8) * 255);
        albedo[i + 3] = Math.round(clamp01(t.a) * 255);
        heights[y * N + x] = t.h;
      }
    }
    const s = layer.normal;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const xl = heights[y * N + ((x + N - 1) % N)]!;
        const xr = heights[y * N + ((x + 1) % N)]!;
        const yu = heights[((y + N - 1) % N) * N + x]!;
        const yd = heights[((y + 1) % N) * N + x]!;
        let nx = (xl - xr) * s;
        let ny = (yu - yd) * s;
        let nz = 1;
        const len = Math.hypot(nx, ny, nz);
        nx /= len;
        ny /= len;
        nz /= len;
        const i = base + (y * N + x) * 4;
        normal[i] = Math.round((nx * 0.5 + 0.5) * 255);
        normal[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        normal[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        normal[i + 3] = 255;
      }
    }
  }
  const make = (data: Uint8Array) => {
    const tex = new DataArrayTexture(data, N, N, LAYER_COUNT);
    tex.format = RGBAFormat;
    tex.type = UnsignedByteType;
    tex.wrapS = RepeatWrapping;
    tex.wrapT = RepeatWrapping;
    tex.magFilter = LinearFilter;
    tex.minFilter = LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.colorSpace = NoColorSpace;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  };
  cache = { albedo: make(albedo), normal: make(normal) };
  return cache;
}

/** Albedo multiplier: the shader scales detail by this to undo the 0.8 storage headroom. */
export const DETAIL_GAIN = 1.25;
