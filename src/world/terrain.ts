// Terrain: shaped from the coastline and district rules, flattened under
// roads and zones, then used for both the Rapier heightfield and the visible
// ground (same grid, same triangle diagonals, so nothing ever floats).

import { BufferAttribute, BufferGeometry, Color, Group, Mesh } from 'three';
import { PALETTE } from '../config/palette';
import { GROUPS, RAPIER, type Physics } from '../core/physics';
import { COAST, districtAt, MAP, ZONES, type CoastType } from './layout';
import { terrainMaterial } from './terrainMaterial';

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Signed distance to the coastline (positive inland) and the nearest segment's type. */
export function coastInfo(x: number, z: number): { d: number; type: CoastType } {
  let inside = false;
  let best = Infinity;
  let type: CoastType = 'none';
  const n = COAST.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [xi, zi] = COAST[i]!;
    const [xj, zj, tj] = COAST[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    // distance to segment j -> i (type belongs to its start point j)
    const dx = xi - xj;
    const dz = zi - zj;
    const len2 = dx * dx + dz * dz;
    const t = len2 > 0 ? Math.min(1, Math.max(0, ((x - xj) * dx + (z - zj) * dz) / len2)) : 0;
    const px = xj + dx * t - x;
    const pz = zj + dz * t - z;
    const d = px * px + pz * pz;
    if (d < best && tj !== 'none') {
      best = d;
      type = tj;
    }
  }
  const dist = Math.sqrt(best);
  return { d: inside ? dist : -dist, type };
}

/** Height of the land ignoring the coast. */
export function inlandHeight(x: number, z: number): number {
  let h = MAP.townLevel + 0.5 * Math.sin(x * 0.012 + 1.3) * Math.cos(z * 0.01 + 0.4);
  const hill = smoothstep(-28, -238, z);
  h += hill * MAP.stepsRise + hill * 1.2 * Math.sin(x * 0.03);
  // North ridge: a ragged green wall with rock faces, closing the map
  const start = -232 + 9 * Math.sin(x * 0.017 + 1.2);
  if (z < start) {
    const ridge = 34 + 15 * Math.sin(x * 0.021 + 0.7) + 8 * Math.sin(x * 0.057 + 2.1) + 4 * Math.sin(x * 0.13 + 0.3);
    const rise = (start - z) * (1.55 + 0.55 * Math.sin(x * 0.043 + 0.9));
    h += Math.min(ridge, rise) + Math.max(0, rise - ridge) * 0.08 + 3 * Math.sin(x * 0.05) * Math.cos(z * 0.07) * smoothstep(0, 20, rise - ridge);
    // ease down behind the crest so the map edge never shows
    h = lerp(h, MAP.townLevel + 40, smoothstep(-320, -358, z));
  }
  // Lighthouse Head plateau
  const wHead = smoothstep(-112, -178, x);
  if (wHead > 0) h = lerp(h, Math.max(h, MAP.headLevel + 1.2 * Math.sin(z * 0.03)), wHead);
  // Docks: flat concrete
  const wDock = smoothstep(126, 156, x) * (1 - hill);
  if (wDock > 0) h = lerp(h, MAP.dockLevel, wDock);
  return h;
}

/** Land shaped by the coast: beaches, cliffs, quays and the sea floor. */
export function baseHeight(x: number, z: number): number {
  const { d, type } = coastInfo(x, z);
  const inland = inlandHeight(x, z);
  if (d >= 0) {
    switch (type) {
      case 'beach': {
        const beach = 0.35 + d * 0.06;
        return lerp(Math.min(beach, inland), inland, smoothstep(29, 37, d));
      }
      case 'cliff':
        return Math.min(inland, -1.5 + d * 2.3);
      case 'quay':
        return d < 2 ? lerp(-3.5, inland, d / 2) : inland;
      default:
        return inland;
    }
  }
  switch (type) {
    case 'beach':
      return Math.max(-7, 0.35 + d * 0.085);
    case 'cliff':
      return Math.max(-14, -1.5 + d * 0.9);
    case 'quay':
      return Math.max(-6, -3.5 + d * 0.5);
    default:
      return -8;
  }
}

/** Road flattening source: returns height and weight (0 = no influence). */
export interface Flattener {
  flatten(x: number, z: number, out: { h: number; w: number; paved: number }): void;
}

export class Terrain {
  readonly n: number;
  readonly cell: number;
  readonly size: number;
  readonly half: number;
  readonly heights: Float32Array;
  readonly coastD: Float32Array;
  readonly paved: Float32Array;
  readonly root = new Group();

  constructor(physics: Physics, roads: Flattener) {
    this.cell = MAP.cell;
    this.size = MAP.size;
    this.half = this.size / 2;
    this.n = Math.round(this.size / this.cell);
    const n1 = this.n + 1;
    this.heights = new Float32Array(n1 * n1);
    this.coastD = new Float32Array(n1 * n1);
    this.paved = new Float32Array(n1 * n1);
    const tmp = { h: 0, w: 0, paved: 0 };
    for (let iz = 0; iz <= this.n; iz++) {
      const z = -this.half + iz * this.cell;
      for (let ix = 0; ix <= this.n; ix++) {
        const x = -this.half + ix * this.cell;
        const ci = coastInfo(x, z);
        let h = baseHeight(x, z);
        // Flat zones
        for (const zn of ZONES) {
          const m = 6;
          const dx = Math.max(zn.x0 - x, 0, x - zn.x1);
          const dz = Math.max(zn.z0 - z, 0, z - zn.z1);
          const dd = Math.hypot(dx, dz);
          if (dd < m && ci.d > 1) {
            const zh = zn.height === 'auto' ? baseHeight((zn.x0 + zn.x1) / 2, (zn.z0 + zn.z1) / 2) : zn.height;
            h = lerp(h, zh, 1 - smoothstep(0, m, dd));
          }
        }
        roads.flatten(x, z, tmp);
        if (tmp.w > 0) h = lerp(h, tmp.h, tmp.w);
        const i = iz * n1 + ix;
        this.heights[i] = h;
        this.coastD[i] = ci.d;
        this.paved[i] = tmp.paved;
      }
    }
    this.buildCollider(physics);
    this.buildMeshes();
  }

  private buildCollider(physics: Physics): void {
    const n1 = this.n + 1;
    // Rapier: rows along z, columns along x, column-major.
    const hf = new Float32Array(n1 * n1);
    for (let iz = 0; iz <= this.n; iz++) for (let ix = 0; ix <= this.n; ix++) hf[iz + ix * n1] = this.heights[iz * n1 + ix]!;
    const body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    physics.world.createCollider(
      RAPIER.ColliderDesc.heightfield(this.n, this.n, hf, { x: this.size, y: 1, z: this.size })
        .setFriction(0.9)
        .setCollisionGroups(GROUPS.static),
      body,
    );
    // Invisible walls at the map edge, belt and braces.
    for (const [x, z, hx, hz] of [
      [0, -this.half + 30, this.half, 2],
      [0, this.half - 2, this.half, 2],
      [-this.half + 2, 0, 2, this.half],
      [this.half - 2, 0, 2, this.half],
    ] as const) {
      physics.world.createCollider(
        RAPIER.ColliderDesc.cuboid(hx, 150, hz).setTranslation(x, 100, z).setCollisionGroups(GROUPS.static),
        body,
      );
    }
  }

  h(ix: number, iz: number): number {
    const n = this.n;
    ix = ix < 0 ? 0 : ix > n ? n : ix;
    iz = iz < 0 ? 0 : iz > n ? n : iz;
    return this.heights[iz * (n + 1) + ix]!;
  }

  /** Exact surface height, matching the physics triangles. */
  heightAt(x: number, z: number): number {
    const fx = (x + this.half) / this.cell;
    const fz = (z + this.half) / this.cell;
    let ix = Math.floor(fx);
    let iz = Math.floor(fz);
    ix = Math.max(0, Math.min(this.n - 1, ix));
    iz = Math.max(0, Math.min(this.n - 1, iz));
    const u = Math.max(0, Math.min(1, fx - ix));
    const v = Math.max(0, Math.min(1, fz - iz));
    const h00 = this.h(ix, iz);
    const h10 = this.h(ix + 1, iz);
    const h01 = this.h(ix, iz + 1);
    const h11 = this.h(ix + 1, iz + 1);
    if (u + v <= 1) return h00 + (h10 - h00) * u + (h01 - h00) * v;
    return h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
  }

  coastDistance(x: number, z: number): number {
    const ix = Math.round((x + this.half) / this.cell);
    const iz = Math.round((z + this.half) / this.cell);
    const n = this.n;
    if (ix < 0 || iz < 0 || ix > n || iz > n) return -100;
    return this.coastD[iz * (n + 1) + ix]!;
  }

  private buildMeshes(): void {
    const n = this.n;
    const chunk = 45;
    const mat = terrainMaterial();
    const c = new Color();
    const colSand = new Color(PALETTE.sand);
    const colWet = new Color(PALETTE.wetSand);
    const colGrass = new Color(PALETTE.grass);
    const colGrassDark = new Color(PALETTE.grassDark);
    const colRock = new Color(PALETTE.cliff);
    const colRockDark = new Color(PALETTE.cliffDark);
    const colPave = new Color(PALETTE.pavement);
    const colConcrete = new Color(PALETTE.concrete);
    for (let cz = 0; cz < n; cz += chunk) {
      for (let cx = 0; cx < n; cx += chunk) {
        const w = Math.min(chunk, n - cx);
        const d = Math.min(chunk, n - cz);
        const vw = w + 1;
        const count = vw * (d + 1);
        const pos = new Float32Array(count * 3);
        const nor = new Float32Array(count * 3);
        const col = new Float32Array(count * 3);
        const tw = new Float32Array(count * 4);
        let k = 0;
        for (let iz = cz; iz <= cz + d; iz++) {
          for (let ix = cx; ix <= cx + w; ix++) {
            const x = -this.half + ix * this.cell;
            const z = -this.half + iz * this.cell;
            const y = this.h(ix, iz);
            pos[k * 3] = x;
            pos[k * 3 + 1] = y;
            pos[k * 3 + 2] = z;
            const dx = (this.h(ix + 1, iz) - this.h(ix - 1, iz)) / (2 * this.cell);
            const dz = (this.h(ix, iz + 1) - this.h(ix, iz - 1)) / (2 * this.cell);
            const len = Math.hypot(dx, 1, dz);
            const ny = 1 / len;
            nor[k * 3] = -dx / len;
            nor[k * 3 + 1] = ny;
            nor[k * 3 + 2] = -dz / len;
            // Surface weights: sand, grass, rock, paved
            const i = iz * (n + 1) + ix;
            const cd = this.coastD[i]!;
            const district = districtAt(x, z);
            const steep = smoothstep(0.86, 0.68, ny);
            const paved = this.paved[i]!;
            let sand = cd < 40 && y < 3.0 && (district === 'front' || cd < 0) ? 1 : 0;
            if (cd < 0) sand = 1;
            const dense = district === 'market' || district === 'docks' || (district === 'front' && z < 200);
            const pave = Math.max(dense && z > -40 ? 0.85 : 0, paved) * (1 - sand);
            const grass = (1 - pave) * (1 - sand);
            const rock = steep;
            const sum = sand + grass + pave + 1e-3;
            const f = 1 - rock;
            tw[k * 4] = (sand / sum) * f;
            tw[k * 4 + 1] = (grass / sum) * f;
            tw[k * 4 + 2] = rock;
            tw[k * 4 + 3] = (pave / sum) * f;
            // Tint
            c.setRGB(0, 0, 0);
            c.add(_tmp.copy(y < 0.9 ? colWet : colSand).multiplyScalar(tw[k * 4]!));
            c.add(_tmp.copy(colGrass).lerp(colGrassDark, 0.5 + 0.5 * Math.sin(x * 0.05) * Math.cos(z * 0.04)).multiplyScalar(tw[k * 4 + 1]!));
            c.add(_tmp.copy(colRock).lerp(colRockDark, 0.5 + 0.5 * Math.sin(x * 0.09 + z * 0.05)).multiplyScalar(rock));
            c.add(_tmp.copy(district === 'docks' ? colConcrete : colPave).multiplyScalar(tw[k * 4 + 3]!));
            col[k * 3] = c.r;
            col[k * 3 + 1] = c.g;
            col[k * 3 + 2] = c.b;
            k++;
          }
        }
        // Indices with the physics diagonal: (a, c, b) and (b, c, d)
        const idx = new Uint32Array(w * d * 6);
        let t = 0;
        for (let z0 = 0; z0 < d; z0++) {
          for (let x0 = 0; x0 < w; x0++) {
            const a = z0 * vw + x0;
            const b = a + 1;
            const cc = a + vw;
            const dd = cc + 1;
            idx[t++] = a;
            idx[t++] = cc;
            idx[t++] = b;
            idx[t++] = b;
            idx[t++] = cc;
            idx[t++] = dd;
          }
        }
        const g = new BufferGeometry();
        g.setAttribute('position', new BufferAttribute(pos, 3));
        g.setAttribute('normal', new BufferAttribute(nor, 3));
        g.setAttribute('color', new BufferAttribute(col, 3));
        g.setAttribute('tw', new BufferAttribute(tw, 4));
        g.setIndex(new BufferAttribute(idx, 1));
        g.computeBoundingSphere();
        const m = new Mesh(g, mat);
        m.receiveShadow = true;
        this.root.add(m);
      }
    }
  }
}

const _tmp = new Color();
