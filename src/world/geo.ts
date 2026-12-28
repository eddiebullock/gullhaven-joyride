// Geometry builder for everything made in code: buildings, props, vehicles.
//
// Each vertex carries:
//   color  albedo tint (linear)
//   glow   night light: >0 warm window light, <0 lamp in its own colour;
//          |glow| is the darkness level at which it switches on
//   surf   (texture layer, roughness, metalness)
//   suv    texture coordinates in metres / surface scale, projected in the
//          shape's own frame so rotated walls do not stretch
// Shapes are merged into one BufferGeometry per model (one draw call).

import { BufferAttribute, BufferGeometry, Color, Matrix4, Mesh, Vector3, type Material } from 'three';
import { SURF } from './textures';

export interface Surface {
  layer: number;
  rough: number;
  metal: number;
  /** Metres per texture repeat. */
  scale: number;
}

export const SURFACES = {
  plain: { layer: SURF.plain, rough: 0.8, metal: 0, scale: 1 },
  matte: { layer: SURF.plain, rough: 0.95, metal: 0, scale: 1 },
  gloss: { layer: SURF.plain, rough: 0.3, metal: 0, scale: 1 },
  paint: { layer: SURF.plaster, rough: 0.88, metal: 0, scale: 3.2 },
  brick: { layer: SURF.brick, rough: 0.92, metal: 0, scale: 2.6 },
  stone: { layer: SURF.stone, rough: 0.9, metal: 0, scale: 3.5 },
  wood: { layer: SURF.wood, rough: 0.8, metal: 0, scale: 1.6 },
  metal: { layer: SURF.metal, rough: 0.5, metal: 0.6, scale: 2.2 },
  roofTile: { layer: SURF.roofTile, rough: 0.85, metal: 0, scale: 2.2 },
  slate: { layer: SURF.slate, rough: 0.7, metal: 0, scale: 2.4 },
  asphalt: { layer: SURF.asphalt, rough: 0.92, metal: 0, scale: 5 },
  pavement: { layer: SURF.pavement, rough: 0.9, metal: 0, scale: 3 },
  cobble: { layer: SURF.cobble, rough: 0.85, metal: 0, scale: 3 },
  sand: { layer: SURF.sand, rough: 0.95, metal: 0, scale: 4 },
  grass: { layer: SURF.grass, rough: 0.95, metal: 0, scale: 4 },
  rock: { layer: SURF.rock, rough: 0.9, metal: 0, scale: 7 },
  concrete: { layer: SURF.concrete, rough: 0.9, metal: 0, scale: 6 },
  window: { layer: SURF.window, rough: 0.6, metal: 0.1, scale: 1 },
  shopfront: { layer: SURF.shopfront, rough: 0.6, metal: 0.1, scale: 1 },
  fabric: { layer: SURF.fabric, rough: 0.95, metal: 0, scale: 0.8 },
  chrome: { layer: SURF.plain, rough: 0.12, metal: 1, scale: 1 },
  steel: { layer: SURF.plain, rough: 0.35, metal: 0.85, scale: 1 },
  glass: { layer: SURF.plain, rough: 0.04, metal: 0.6, scale: 1 },
  rubber: { layer: SURF.plain, rough: 0.92, metal: 0, scale: 1 },
  carPaint: { layer: SURF.plain, rough: 0.28, metal: 0.35, scale: 1 },
  lamp: { layer: SURF.plain, rough: 0.3, metal: 0, scale: 1 },
} satisfies Record<string, Surface>;

const _c = new Color();
const _a = new Vector3();
const _b = new Vector3();
const _d = new Vector3();
const _n = new Vector3();
const _ln = new Vector3();
const _m = new Matrix4();
const _v = new Vector3();
const _off = new Vector3();
const _bd = new Vector3();
const _bu = new Vector3();
const _bx = new Vector3();
const _bm = new Matrix4();

export interface BoxOpts {
  bevel?: number;
  /** Top face scale in x and z (taper), 1 = straight sides. */
  taperX?: number;
  taperZ?: number;
  /** Shift of the top face along z (raked windscreens). */
  shearZ?: number;
  glow?: number;
  topColor?: number;
  skipBottom?: boolean;
  skipTop?: boolean;
  surf?: Surface;
  topSurf?: Surface;
  /** Darken toward the bottom (baked ambient occlusion), 0..1. */
  ao?: number;
  /** Map 0..1 across each face (windows, signs) instead of world scale. */
  unitUV?: boolean;
}

export class GeoBuilder {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  glow: number[] = [];
  surf: number[] = [];
  suv: number[] = [];
  surface: Surface = SURFACES.plain;
  /**
   * Below 1, round things get fewer sides (never under four) and boxes lose
   * their bevels: the same model for a distance.
   */
  detail = 1;
  private stack: { mat: Matrix4; off: Vector3 }[] = [];
  private mat = new Matrix4();
  private identity = true;
  /** Added to local positions when projecting texture coordinates. */
  private uvOffset = new Vector3();

  get vertexCount(): number {
    return this.pos.length / 3;
  }

  setSurface(s: Surface): this {
    this.surface = s;
    return this;
  }

  push(m: Matrix4, uvOffset?: Vector3): this {
    this.stack.push({ mat: this.mat.clone(), off: this.uvOffset.clone() });
    this.mat.multiply(m);
    if (uvOffset) this.uvOffset.copy(uvOffset);
    this.identity = false;
    return this;
  }

  /** Translate and rotate about Y. Texture coordinates continue in world space along the rotated axes. */
  pushTRS(x: number, y: number, z: number, rotY = 0, scale = 1): this {
    _m.makeRotationY(rotY);
    _m.setPosition(x, y, z);
    if (scale !== 1) _m.scale(_v.set(scale, scale, scale));
    const c = Math.cos(-rotY);
    const s = Math.sin(-rotY);
    _off.set(x * c + z * s, y, -x * s + z * c);
    return this.push(_m, _off.add(this.uvOffset));
  }

  pop(): this {
    const e = this.stack.pop();
    if (e) {
      this.mat.copy(e.mat);
      this.uvOffset.copy(e.off);
    }
    this.identity = this.stack.length === 0;
    return this;
  }

  /**
   * Add one triangle (local coordinates). Texture coordinates are projected
   * from the local face normal unless given; `shade` darkens per vertex.
   */
  tri(
    a: Vector3,
    b: Vector3,
    c: Vector3,
    color: number,
    glow = 0,
    uv?: number[],
    shade?: number[],
    surface: Surface = this.surface,
  ): void {
    _c.set(color);
    _ln.subVectors(c, b).cross(_v.subVectors(a, b));
    const lnLen = _ln.length();
    if (lnLen < 1e-9) return;
    _ln.divideScalar(lnLen);
    let uvs = uv;
    if (!uvs) {
      const ax = Math.abs(_ln.x);
      const ay = Math.abs(_ln.y);
      const az = Math.abs(_ln.z);
      const o = this.uvOffset;
      const inv = 1 / surface.scale;
      const proj = (p: Vector3): [number, number] => {
        const x = p.x + o.x;
        const y = p.y + o.y;
        const z = p.z + o.z;
        if (ay >= ax && ay >= az) return [x * inv, z * inv];
        if (ax >= az) return [(_ln.x > 0 ? -z : z) * inv, y * inv];
        return [(_ln.z > 0 ? x : -x) * inv, y * inv];
      };
      const pa = proj(a);
      const pb = proj(b);
      const pc = proj(c);
      uvs = [pa[0], pa[1], pb[0], pb[1], pc[0], pc[1]];
    }
    const wa = _a.copy(a);
    const wb = _b.copy(b);
    const wc = _d.copy(c);
    if (!this.identity) {
      wa.applyMatrix4(this.mat);
      wb.applyMatrix4(this.mat);
      wc.applyMatrix4(this.mat);
    }
    _n.subVectors(wc, wb).cross(_v.subVectors(wa, wb)).normalize();
    this.pos.push(wa.x, wa.y, wa.z, wb.x, wb.y, wb.z, wc.x, wc.y, wc.z);
    for (let i = 0; i < 3; i++) {
      const k = shade ? shade[i]! : 1;
      this.nor.push(_n.x, _n.y, _n.z);
      this.col.push(_c.r * k, _c.g * k, _c.b * k);
      this.glow.push(glow);
      this.surf.push(surface.layer, surface.rough, surface.metal);
      this.suv.push(uvs[i * 2]!, uvs[i * 2 + 1]!);
    }
  }

  quad(a: Vector3, b: Vector3, c: Vector3, d: Vector3, color: number, glow = 0, unitUV = false, surface?: Surface): void {
    if (unitUV) {
      this.tri(a, b, c, color, glow, [0, 0, 1, 0, 1, 1], undefined, surface);
      this.tri(a, c, d, color, glow, [0, 0, 1, 1, 0, 1], undefined, surface);
    } else {
      this.tri(a, b, c, color, glow, undefined, undefined, surface);
      this.tri(a, c, d, color, glow, undefined, undefined, surface);
    }
  }

  /**
   * Box centred at (cx, cy, cz), full size (sx, sy, sz), optionally chamfered,
   * tapered and rotated about Y. Triangles face outward.
   */
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, color: number, o: BoxOpts = {}, rotY = 0): void {
    this.pushTRS(cx, cy, cz, rotY);
    this.boxLocal(sx, sy, sz, color, o);
    this.pop();
  }

  private boxLocal(sx: number, sy: number, sz: number, color: number, o: BoxOpts): void {
    const hx = sx / 2;
    const hy = sy / 2;
    const hz = sz / 2;
    const b = this.detail < 1 ? 0 : Math.min(o.bevel ?? 0, hx * 0.9, hy * 0.9, hz * 0.9);
    const tx = o.taperX ?? 1;
    const tz = o.taperZ ?? 1;
    const shear = o.shearZ ?? 0;
    const glow = o.glow ?? 0;
    const surf = o.surf ?? this.surface;
    const topSurf = o.topSurf ?? surf;
    const ao = o.ao ?? 0;
    const P = (sxn: number, syn: number, szn: number, axis: 0 | 1 | 2): Vector3 => {
      const ix = axis === 0 ? 0 : b;
      const iy = axis === 1 ? 0 : b;
      const iz = axis === 2 ? 0 : b;
      let x = sxn * (hx - ix);
      const y = syn * (hy - iy);
      let z = szn * (hz - iz);
      const f = (y + hy) / (2 * hy || 1);
      x *= 1 + (tx - 1) * f;
      z *= 1 + (tz - 1) * f;
      z += shear * f;
      return new Vector3(x, y, z);
    };
    const shadeOf = (p: Vector3) => (ao > 0 ? 1 - ao * (1 - (p.y + hy) / (2 * hy || 1)) ** 2 : 1);
    const centre = new Vector3(0, 0, shear * 0.5);
    const add = (pts: Vector3[], color2: number, s: Surface, unit: boolean, faceU?: (p: Vector3) => [number, number]) => {
      const c0 = pts[0]!;
      for (let i = 1; i + 1 < pts.length; i++) {
        let p1 = pts[i]!;
        let p2 = pts[i + 1]!;
        _n.subVectors(p2, p1).cross(_v.subVectors(c0, p1));
        const cen = _a.copy(c0).add(p1).add(p2).divideScalar(3).sub(centre);
        if (_n.dot(cen) < 0) {
          const t = p1;
          p1 = p2;
          p2 = t;
        }
        let uv: number[] | undefined;
        if (unit && faceU) {
          const u0 = faceU(c0);
          const u1 = faceU(p1);
          const u2 = faceU(p2);
          uv = [u0[0], u0[1], u1[0], u1[1], u2[0], u2[1]];
        }
        this.tri(c0, p1, p2, color2, glow, uv, ao > 0 ? [shadeOf(c0), shadeOf(p1), shadeOf(p2)] : undefined, s);
      }
    };
    const unit = !!o.unitUV;
    const s = [-1, 1];
    for (const sg of s) {
      // X faces: u along z, v along y
      add([P(sg, -1, -1, 0), P(sg, 1, -1, 0), P(sg, 1, 1, 0), P(sg, -1, 1, 0)], color, surf, unit, (p) => [
        sg > 0 ? (hz - p.z) / (2 * hz) : (p.z + hz) / (2 * hz),
        (p.y + hy) / (2 * hy),
      ]);
      // Z faces: u along x, v along y
      add([P(-1, -1, sg, 2), P(1, -1, sg, 2), P(1, 1, sg, 2), P(-1, 1, sg, 2)], color, surf, unit, (p) => [
        sg > 0 ? (p.x + hx) / (2 * hx) : (hx - p.x) / (2 * hx),
        (p.y + hy) / (2 * hy),
      ]);
      if ((sg > 0 && !o.skipTop) || (sg < 0 && !o.skipBottom)) {
        add(
          [P(-1, sg, -1, 1), P(1, sg, -1, 1), P(1, sg, 1, 1), P(-1, sg, 1, 1)],
          sg > 0 ? (o.topColor ?? color) : color,
          sg > 0 ? topSurf : surf,
          unit,
          (p) => [(p.x + hx) / (2 * hx), (p.z + hz) / (2 * hz)],
        );
      }
    }
    if (b <= 0) return;
    for (const a of s) {
      for (const c of s) {
        add([P(a, c, -1, 0), P(a, c, 1, 0), P(a, c, 1, 1), P(a, c, -1, 1)], c > 0 ? (o.topColor ?? color) : color, surf, false);
        add([P(-1, a, c, 1), P(1, a, c, 1), P(1, a, c, 2), P(-1, a, c, 2)], a > 0 ? (o.topColor ?? color) : color, surf, false);
        add([P(a, -1, c, 0), P(a, 1, c, 0), P(a, 1, c, 2), P(a, -1, c, 2)], color, surf, false);
      }
    }
    for (const a of s) for (const c of s) for (const d of s) add([P(a, c, d, 0), P(a, c, d, 1), P(a, c, d, 2)], color, surf, false);
  }

  /**
   * A square beam of width w and height h from a to b, at any angle: posts,
   * braces, arch ribs, ropes. Its height stays as upright as the line allows.
   */
  beam(a: Vector3, b: Vector3, w: number, h: number, color: number, o: BoxOpts = {}): void {
    const len = a.distanceTo(b);
    if (len < 1e-6) return;
    _bd.subVectors(b, a).divideScalar(len);
    _bu.set(0, 1, 0);
    if (Math.abs(_bd.y) > 0.98) _bu.set(1, 0, 0);
    _bx.crossVectors(_bu, _bd).normalize();
    _bu.crossVectors(_bd, _bx);
    _bm.makeBasis(_bx, _bu, _bd);
    _bm.setPosition((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    this.push(_bm.clone());
    this.boxLocal(w, h, len, color, o);
    this.pop();
  }

  /** Cylinder (or cone when radiusTop differs) along an axis. */
  cylinder(
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    length: number,
    segments: number,
    color: number,
    axis: 'x' | 'y' | 'z' = 'y',
    capColor = color,
    radiusTop = radius,
    glow = 0,
    surface: Surface = this.surface,
  ): void {
    if (this.detail < 1) segments = Math.max(4, Math.round(segments * this.detail));
    const pt = (ang: number, h: number, r: number): Vector3 => {
      const u = Math.cos(ang) * r;
      const v = Math.sin(ang) * r;
      if (axis === 'y') return new Vector3(cx + u, cy + h, cz + v);
      if (axis === 'x') return new Vector3(cx + h, cy + u, cz + v);
      return new Vector3(cx + u, cy + v, cz + h);
    };
    const h = length / 2;
    const ctop = axis === 'y' ? new Vector3(cx, cy + h, cz) : axis === 'x' ? new Vector3(cx + h, cy, cz) : new Vector3(cx, cy, cz + h);
    const cbot = axis === 'y' ? new Vector3(cx, cy - h, cz) : axis === 'x' ? new Vector3(cx - h, cy, cz) : new Vector3(cx, cy, cz - h);
    const centre = new Vector3(cx, cy, cz);
    const orient = (a: Vector3, b: Vector3, c: Vector3, colr: number) => {
      _n.subVectors(c, b).cross(_v.subVectors(a, b));
      const cen = _a.copy(a).add(b).add(c).divideScalar(3).sub(centre);
      if (_n.dot(cen) < 0) this.tri(a, c, b, colr, glow, undefined, undefined, surface);
      else this.tri(a, b, c, colr, glow, undefined, undefined, surface);
    };
    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      const b0 = pt(a0, -h, radius);
      const b1 = pt(a1, -h, radius);
      const t0 = pt(a0, h, radiusTop);
      const t1 = pt(a1, h, radiusTop);
      orient(b0, b1, t1, color);
      if (radiusTop > 0) orient(b0, t1, t0, color);
      if (radiusTop > 0) orient(ctop, t0, t1, capColor);
      orient(cbot, b1, b0, capColor);
    }
  }

  /** Ellipsoid (lat-long), optionally only the upper part (cap from 0 = top to 1 = full). */
  sphere(
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
    color: number,
    surface: Surface = this.surface,
    seg = 10,
    rings = 7,
    cap = 1,
    glow = 0,
  ): void {
    if (this.detail < 1) {
      seg = Math.max(4, Math.round(seg * this.detail));
      rings = Math.max(3, Math.round(rings * this.detail));
    }
    const P = (i: number, j: number) => {
      const th = (j / rings) * Math.PI * cap;
      const ph = (i / seg) * Math.PI * 2;
      return new Vector3(cx + Math.sin(th) * Math.cos(ph) * rx, cy + Math.cos(th) * ry, cz + Math.sin(th) * Math.sin(ph) * rz);
    };
    for (let j = 0; j < rings; j++) {
      for (let i = 0; i < seg; i++) {
        const a = P(i, j);
        const b = P(i + 1, j);
        const c = P(i + 1, j + 1);
        const d = P(i, j + 1);
        if (j > 0) this.tri(a, b, c, color, glow, undefined, undefined, surface);
        this.tri(a, c, d, color, glow, undefined, undefined, surface);
      }
    }
  }

  /** Triangular prism (gable roof) along local z. */
  gable(
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    color: number,
    endColor: number,
    rotY = 0,
    overhang = 0,
    roofSurf: Surface = SURFACES.roofTile,
    endSurf: Surface = this.surface,
  ): void {
    const hx = sx / 2 + overhang;
    const hz = sz / 2 + overhang * 0.5;
    this.pushTRS(cx, cy, cz, rotY);
    const l0 = new Vector3(-hx, 0, -hz);
    const r0 = new Vector3(hx, 0, -hz);
    const t0 = new Vector3(0, sy, -hz);
    const l1 = new Vector3(-hx, 0, hz);
    const r1 = new Vector3(hx, 0, hz);
    const t1 = new Vector3(0, sy, hz);
    const centre = new Vector3(0, sy / 3, 0);
    const slope = Math.hypot(hx, sy);
    const inv = 1 / roofSurf.scale;
    const orient = (a: Vector3, b: Vector3, c: Vector3, colr: number, s: Surface, roof: boolean) => {
      _n.subVectors(c, b).cross(_v.subVectors(a, b));
      const cen = _a.copy(a).add(b).add(c).divideScalar(3).sub(centre);
      let p = a;
      let q = b;
      let r = c;
      if (_n.dot(cen) < 0) {
        q = c;
        r = b;
      }
      // Roof planes: rows run along the ridge, v climbs the slope.
      const uv = roof
        ? [p, q, r].flatMap((v) => [v.z * inv, ((sy - v.y) / sy) * slope * inv])
        : undefined;
      this.tri(p, q, r, colr, 0, uv, undefined, s);
    };
    orient(l0, t0, t1, color, roofSurf, true);
    orient(l0, t1, l1, color, roofSurf, true);
    orient(r0, r1, t1, color, roofSurf, true);
    orient(r0, t1, t0, color, roofSurf, true);
    orient(l0, r0, t0, endColor, endSurf, false);
    orient(l1, t1, r1, endColor, endSurf, false);
    orient(l0, l1, r1, endColor, endSurf, false);
    orient(l0, r1, r0, endColor, endSurf, false);
    this.pop();
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('glow', new BufferAttribute(new Float32Array(this.glow), 1));
    g.setAttribute('surf', new BufferAttribute(new Float32Array(this.surf), 3));
    g.setAttribute('suv', new BufferAttribute(new Float32Array(this.suv), 2));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/** One GeoBuilder per square tile, so big merged geometry can still be culled. */
export class ChunkBuilder {
  private tiles = new Map<number, GeoBuilder>();
  /** `fine`: east of x, tiles of a smaller size (so far ones can be left out). */
  constructor(
    readonly size: number,
    private fine?: { x: number; size: number },
  ) {}

  at(x: number, z: number): GeoBuilder {
    const f = this.fine && x > this.fine.x ? this.fine.size : 0;
    const size = f || this.size;
    const k = (f ? 1e7 : 0) + (Math.floor(x / size) + 500) * 1000 + (Math.floor(z / size) + 500);
    let g = this.tiles.get(k);
    if (!g) this.tiles.set(k, (g = new GeoBuilder()));
    return g;
  }

  meshes(mat: Material): Mesh[] {
    const out: Mesh[] = [];
    this.tiles.forEach((g) => {
      if (g.vertexCount === 0) return;
      out.push(new Mesh(g.build(), mat));
    });
    return out;
  }

  get triangles(): number {
    let n = 0;
    this.tiles.forEach((g) => (n += g.vertexCount / 3));
    return n;
  }
}
