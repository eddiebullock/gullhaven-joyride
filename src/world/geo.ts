// Flat-shaded, vertex-coloured geometry builder. Everything in the city and
// every vehicle is assembled from these primitives and merged into a single
// BufferGeometry per model, so a whole district is one or two draw calls.
//
// Each vertex also carries a `glow` value: 0 for plain surfaces, otherwise the
// strength of night-time light (windows, lamps, headlights). The shared
// material turns it on with a uniform.

import { BufferAttribute, BufferGeometry, Color, Matrix4, Vector3 } from 'three';

const _c = new Color();
const _a = new Vector3();
const _b = new Vector3();
const _d = new Vector3();
const _n = new Vector3();
const _m = new Matrix4();
const _v = new Vector3();

export interface BoxOpts {
  bevel?: number;
  /** Top face scale in x and z (taper), 1 = straight sides. */
  taperX?: number;
  taperZ?: number;
  /** Shift of the top face along z (raked windscreens). */
  shearZ?: number;
  glow?: number;
  /** Colour of the top face, if different. */
  topColor?: number;
  /** Colour of the bottom face, if different. */
  skipBottom?: boolean;
}

export class GeoBuilder {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  glow: number[] = [];
  private stack: Matrix4[] = [];
  private mat = new Matrix4();
  private normalMat = new Matrix4();
  private identity = true;

  get vertexCount(): number {
    return this.pos.length / 3;
  }

  /** Push a transform applied to everything added until `pop`. */
  push(m: Matrix4): this {
    this.stack.push(this.mat.clone());
    this.mat.multiply(m);
    this.updateNormalMat();
    return this;
  }

  pushTRS(x: number, y: number, z: number, rotY = 0, scale = 1): this {
    _m.makeRotationY(rotY);
    _m.setPosition(x, y, z);
    if (scale !== 1) _m.scale(_v.set(scale, scale, scale));
    return this.push(_m);
  }

  pop(): this {
    const m = this.stack.pop();
    if (m) this.mat.copy(m);
    this.updateNormalMat();
    return this;
  }

  private updateNormalMat(): void {
    this.identity = this.stack.length === 0 && this.mat.equals(new Matrix4());
    this.normalMat.copy(this.mat).invert().transpose();
  }

  /** Add one triangle with a flat normal (computed after transform). */
  tri(a: Vector3, b: Vector3, c: Vector3, color: number, glow = 0): void {
    _c.set(color);
    const pa = _a.copy(a);
    const pb = _b.copy(b);
    const pc = _d.copy(c);
    if (!this.identity) {
      pa.applyMatrix4(this.mat);
      pb.applyMatrix4(this.mat);
      pc.applyMatrix4(this.mat);
    }
    _n.subVectors(pc, pb).cross(_v.subVectors(pa, pb)).normalize();
    this.pos.push(pa.x, pa.y, pa.z, pb.x, pb.y, pb.z, pc.x, pc.y, pc.z);
    for (let i = 0; i < 3; i++) {
      this.nor.push(_n.x, _n.y, _n.z);
      this.col.push(_c.r, _c.g, _c.b);
      this.glow.push(glow);
    }
  }

  quad(a: Vector3, b: Vector3, c: Vector3, d: Vector3, color: number, glow = 0): void {
    this.tri(a, b, c, color, glow);
    this.tri(a, c, d, color, glow);
  }

  /**
   * Box centred at (cx, cy, cz) with full size (sx, sy, sz), optionally
   * chamfered, tapered and rotated about Y. Triangles face outward.
   */
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, color: number, o: BoxOpts = {}, rotY = 0): void {
    const hx = sx / 2;
    const hy = sy / 2;
    const hz = sz / 2;
    const b = Math.min(o.bevel ?? 0, hx * 0.9, hy * 0.9, hz * 0.9);
    const tx = o.taperX ?? 1;
    const tz = o.taperZ ?? 1;
    const shear = o.shearZ ?? 0;
    const glow = o.glow ?? 0;
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const P = (sxn: number, syn: number, szn: number, axis: 0 | 1 | 2): Vector3 => {
      const ix = axis === 0 ? 0 : b;
      const iy = axis === 1 ? 0 : b;
      const iz = axis === 2 ? 0 : b;
      let x = sxn * (hx - ix);
      const y = syn * (hy - iy);
      let z = szn * (hz - iz);
      // taper and shear scale with height (top at full effect)
      const f = (y + hy) / (2 * hy || 1);
      x *= 1 + (tx - 1) * f;
      z *= 1 + (tz - 1) * f;
      z += shear * f;
      return new Vector3(cx + x * cos + z * sin, cy + y, cz - x * sin + z * cos);
    };
    const centre = new Vector3(cx, cy, cz);
    const add = (pts: Vector3[], color2: number) => {
      // orient outward using the centroid relative to box centre
      const c0 = pts[0]!;
      for (let i = 1; i + 1 < pts.length; i++) {
        const p1 = pts[i]!;
        const p2 = pts[i + 1]!;
        _n.subVectors(p2, p1).cross(_v.subVectors(c0, p1));
        const cen = _a.copy(c0).add(p1).add(p2).divideScalar(3).sub(centre);
        if (_n.dot(cen) < 0) this.tri(c0, p2, p1, color2, glow);
        else this.tri(c0, p1, p2, color2, glow);
      }
    };
    const s = [-1, 1];
    // Faces
    for (const sg of s) {
      // X faces
      add([P(sg, -1, -1, 0), P(sg, 1, -1, 0), P(sg, 1, 1, 0), P(sg, -1, 1, 0)], color);
      // Z faces
      add([P(-1, -1, sg, 2), P(1, -1, sg, 2), P(1, 1, sg, 2), P(-1, 1, sg, 2)], color);
      // Y faces
      if (sg > 0 || !o.skipBottom) {
        add([P(-1, sg, -1, 1), P(1, sg, -1, 1), P(1, sg, 1, 1), P(-1, sg, 1, 1)], sg > 0 ? (o.topColor ?? color) : color);
      }
    }
    if (b <= 0) return;
    // Edges
    for (const a of s) {
      for (const c of s) {
        // edges parallel to z: between x face and y face
        add([P(a, c, -1, 0), P(a, c, 1, 0), P(a, c, 1, 1), P(a, c, -1, 1)], color);
        // edges parallel to x: between y face and z face
        add([P(-1, a, c, 1), P(1, a, c, 1), P(1, a, c, 2), P(-1, a, c, 2)], color);
        // edges parallel to y: between x face and z face
        add([P(a, -1, c, 0), P(a, 1, c, 0), P(a, 1, c, 2), P(a, -1, c, 2)], color);
      }
    }
    // Corners
    for (const a of s) for (const c of s) for (const d of s) add([P(a, c, d, 0), P(a, c, d, 1), P(a, c, d, 2)], color);
  }

  /** Cylinder along an axis with flat-shaded sides and caps. */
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
  ): void {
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
      if (_n.dot(cen) < 0) this.tri(a, c, b, colr, glow);
      else this.tri(a, b, c, colr, glow);
    };
    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      const b0 = pt(a0, -h, radius);
      const b1 = pt(a1, -h, radius);
      const t0 = pt(a0, h, radiusTop);
      const t1 = pt(a1, h, radiusTop);
      orient(b0, b1, t1, color);
      orient(b0, t1, t0, color);
      if (radiusTop > 0) orient(ctop, t0, t1, capColor);
      orient(cbot, b1, b0, capColor);
    }
  }

  /** Triangular prism (gable roof) along z: width x, height y, length z. */
  gable(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, color: number, endColor: number, rotY = 0, overhang = 0): void {
    const hx = sx / 2 + overhang;
    const hz = sz / 2 + overhang * 0.5;
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const T = (x: number, y: number, z: number) => new Vector3(cx + x * cos + z * sin, cy + y, cz - x * sin + z * cos);
    const l0 = T(-hx, 0, -hz);
    const r0 = T(hx, 0, -hz);
    const t0 = T(0, sy, -hz);
    const l1 = T(-hx, 0, hz);
    const r1 = T(hx, 0, hz);
    const t1 = T(0, sy, hz);
    const centre = new Vector3(cx, cy + sy / 3, cz);
    const orient = (a: Vector3, b: Vector3, c: Vector3, colr: number) => {
      _n.subVectors(c, b).cross(_v.subVectors(a, b));
      const cen = _a.copy(a).add(b).add(c).divideScalar(3).sub(centre);
      if (_n.dot(cen) < 0) this.tri(a, c, b, colr);
      else this.tri(a, b, c, colr);
    };
    orient(l0, t0, t1, color);
    orient(l0, t1, l1, color);
    orient(r0, r1, t1, color);
    orient(r0, t1, t0, color);
    orient(l0, r0, t0, endColor);
    orient(l1, t1, r1, endColor);
    orient(l0, l1, r1, endColor);
    orient(l0, r1, r0, endColor);
  }

  /** Append another builder's triangles. */
  append(other: GeoBuilder): void {
    for (let i = 0; i < other.pos.length; i++) {
      this.pos.push(other.pos[i]!);
      this.nor.push(other.nor[i]!);
      this.col.push(other.col[i]!);
    }
    for (let i = 0; i < other.glow.length; i++) this.glow.push(other.glow[i]!);
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('glow', new BufferAttribute(new Float32Array(this.glow), 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}
