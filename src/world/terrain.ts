// Terrain: shaped from the coastline and district rules, flattened under
// roads and zones, then used for both the Rapier heightfield and the visible
// ground (same grid, same triangle diagonals, so nothing ever floats).

import { BufferAttribute, BufferGeometry, Color, Group, Mesh } from 'three';
import { PALETTE } from '../config/palette';
import { GROUPS, RAPIER, type Physics } from '../core/physics';
import { CAMP, COASTS, districtAt, GULL_PARK, HIGHWATER_X, MAP, ZONES, ZOO_Z, type CoastType } from './layout';
import { terrainMaterial } from './terrainMaterial';
import { farmTint } from './farmPlan';
import { FLOOR_TINT, penAt } from './zooPlan';

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Chunks further than this from the camera (to their nearest edge) draw every other vertex. */
const TERRAIN_NEAR = 170;
/** How far a far chunk's skirt hangs below its edges. */
const SKIRT_DROP = 4;
/** Ground wholly further than this is drawn four by four chunks, through every fourth vertex. */
const SUPER_FAR = 330;

/** Signed distance to the nearest coastline (positive on land) and the nearest segment's type. */
export function coastInfo(x: number, z: number): { d: number; type: CoastType } {
  let inside = false;
  let best = Infinity;
  let type: CoastType = 'none';
  for (const coast of COASTS) {
  const n = coast.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [xi, zi] = coast[i]!;
    const [xj, zj, tj] = coast[j]!;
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
  }
  const dist = Math.sqrt(best);
  return { d: inside ? dist : -dist, type };
}

/** Where the Notch, the gap through the north ridge, runs at this z. */
export function notchX(z: number): number {
  return 12 + 6 * Math.sin(z * 0.02);
}

/** The Downs: high rolling grass behind the ridge, closed by a second ridge to the north. */
function downsHeight(x: number, z: number): number {
  let h = MAP.downsLevel + 2.2 * Math.sin(x * 0.009 + 0.6) * Math.cos(z * 0.011 + 1.7) + 0.9 * Math.sin(x * 0.027 + z * 0.019);
  const start = -655 + 10 * Math.sin(x * 0.015 + 2.2);
  if (z < start) {
    const ridge = 38 + 14 * Math.sin(x * 0.019 + 1.1) + 7 * Math.sin(x * 0.051 + 0.4);
    const rise = (start - z) * (1.4 + 0.5 * Math.sin(x * 0.037 + 2));
    h += Math.min(ridge, rise) + Math.max(0, rise - ridge) * 0.1 + 3 * Math.sin(x * 0.047) * Math.cos(z * 0.06) * smoothstep(0, 20, rise - ridge);
  }
  return h;
}

/**
 * Highwater: downtown flat on the waterfront, then a long grass bank up to
 * the heights (Downs level) where Camp Kittiwake is.
 */
function islandHeight(x: number, z: number): number {
  if (z > ZOO_Z) return zooHeight(x, z);
  const city = MAP.cityLevel + 0.15 * Math.sin(x * 0.02) * Math.cos(z * 0.02);
  const heights = MAP.downsLevel + 1.6 * Math.sin(x * 0.011 + 0.4) * Math.cos(z * 0.013 + 1.1) + 0.6 * Math.sin(x * 0.03 + z * 0.02);
  return lerp(city, heights, smoothstep(-340, -500, z));
}

/**
 * The zoo island: nearly flat, so the pens, pools and walks sit true, with
 * a gentle roll across the Safari Plains for the trail to ride over.
 */
function zooHeight(x: number, z: number): number {
  let h = MAP.zooLevel + 0.18 * Math.sin(x * 0.031 + 0.4) * Math.cos(z * 0.027 + 1.2);
  const plains = smoothstep(600, 614, x) * smoothstep(222, 238, z) * smoothstep(700, 690, x) * smoothstep(428, 414, z);
  if (plains > 0) h += plains * (0.9 + 0.9 * Math.sin(x * 0.052 + 0.7) * Math.cos(z * 0.041 + 0.3));
  return h;
}

/** Height of the land ignoring the coast. */
export function inlandHeight(x: number, z: number): number {
  if (x > HIGHWATER_X) return islandHeight(x, z);
  let h = MAP.townLevel + 0.5 * Math.sin(x * 0.012 + 1.3) * Math.cos(z * 0.01 + 0.4);
  const hill = smoothstep(-28, -238, z);
  h += hill * MAP.stepsRise + hill * 1.2 * Math.sin(x * 0.03);
  // North ridge: a ragged green wall with rock faces between the town and the Downs
  const start = -232 + 9 * Math.sin(x * 0.017 + 1.2);
  if (z < start) {
    const ridge = 34 + 15 * Math.sin(x * 0.021 + 0.7) + 8 * Math.sin(x * 0.057 + 2.1) + 4 * Math.sin(x * 0.13 + 0.3);
    const rise = (start - z) * (1.55 + 0.55 * Math.sin(x * 0.043 + 0.9));
    const wall = Math.min(ridge, rise) + Math.max(0, rise - ridge) * 0.08 + 3 * Math.sin(x * 0.05) * Math.cos(z * 0.07) * smoothstep(0, 20, rise - ridge);
    // the Notch cuts it to the floor, with rock walls either side of the road
    h += wall * smoothstep(15, 58, Math.abs(x - notchX(z)));
    // behind the crest it eases down onto the Downs
    h = lerp(h, downsHeight(x, z), smoothstep(-298, -352, z));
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
  return shapedHeight(x, z, coastInfo(x, z));
}

/** baseHeight, given the coast already measured there. */
function shapedHeight(x: number, z: number, coast: { d: number; type: CoastType }): number {
  const { d, type } = coast;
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
  /** Cells across (x) and down (z). */
  readonly nx: number;
  readonly nz: number;
  readonly cell: number;
  /** The grid's north-west corner, and its size in metres. */
  readonly x0: number;
  readonly z0: number;
  readonly width: number;
  readonly depth: number;
  /** Per grid point, row by row from the north: (nx + 1) * (nz + 1). */
  readonly heights: Float32Array;
  readonly coastD: Float32Array;
  readonly paved: Float32Array;
  readonly root = new Group();

  constructor(physics: Physics, roads: Flattener) {
    const g = MAP.grid;
    this.cell = MAP.cell;
    this.x0 = g.minX;
    this.z0 = g.minZ;
    this.width = g.maxX - g.minX;
    this.depth = g.maxZ - g.minZ;
    this.nx = Math.round(this.width / this.cell);
    this.nz = Math.round(this.depth / this.cell);
    const vx = this.nx + 1;
    const count = vx * (this.nz + 1);
    this.heights = new Float32Array(count);
    this.coastD = new Float32Array(count);
    this.paved = new Float32Array(count);
    const tmp = { h: 0, w: 0, paved: 0 };
    for (let iz = 0; iz <= this.nz; iz++) {
      const z = this.z0 + iz * this.cell;
      for (let ix = 0; ix <= this.nx; ix++) {
        const x = this.x0 + ix * this.cell;
        const ci = coastInfo(x, z);
        let h = shapedHeight(x, z, ci);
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
        const i = iz * vx + ix;
        this.heights[i] = h;
        this.coastD[i] = ci.d;
        this.paved[i] = tmp.paved;
      }
    }
    this.buildCollider(physics);
    this.buildMeshes();
  }

  private buildCollider(physics: Physics): void {
    const vx = this.nx + 1;
    const vz = this.nz + 1;
    // Rapier: rows along z, columns along x, column-major, centred on its body.
    const hf = new Float32Array(vx * vz);
    for (let iz = 0; iz <= this.nz; iz++) for (let ix = 0; ix <= this.nx; ix++) hf[iz + ix * vz] = this.heights[iz * vx + ix]!;
    const cx = this.x0 + this.width / 2;
    const cz = this.z0 + this.depth / 2;
    const body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(cx, 0, cz));
    physics.world.createCollider(
      // the internal-edge fix stops wheels and hulls catching the seams between triangles
      RAPIER.ColliderDesc.heightfield(this.nz, this.nx, hf, { x: this.width, y: 1, z: this.depth }, RAPIER.HeightFieldFlags.FIX_INTERNAL_EDGES)
        .setFriction(0.9)
        .setCollisionGroups(GROUPS.static),
      body,
    );
    // Invisible walls at the map edge, belt and braces (high enough for the aircraft).
    const hw = this.width / 2;
    const hd = this.depth / 2;
    for (const [x, z, hx, hz] of [
      [0, -hd + 30, hw, 2],
      [0, hd - 2, hw, 2],
      [-hw + 2, 0, 2, hd],
      [hw - 2, 0, 2, hd],
    ] as const) {
      physics.world.createCollider(
        RAPIER.ColliderDesc.cuboid(hx, 200, hz).setTranslation(x, 150, z).setCollisionGroups(GROUPS.static),
        body,
      );
    }
  }

  h(ix: number, iz: number): number {
    ix = ix < 0 ? 0 : ix > this.nx ? this.nx : ix;
    iz = iz < 0 ? 0 : iz > this.nz ? this.nz : iz;
    return this.heights[iz * (this.nx + 1) + ix]!;
  }

  /** Exact surface height, matching the physics triangles. */
  heightAt(x: number, z: number): number {
    const fx = (x - this.x0) / this.cell;
    const fz = (z - this.z0) / this.cell;
    let ix = Math.floor(fx);
    let iz = Math.floor(fz);
    ix = Math.max(0, Math.min(this.nx - 1, ix));
    iz = Math.max(0, Math.min(this.nz - 1, iz));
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
    const ix = Math.round((x - this.x0) / this.cell);
    const iz = Math.round((z - this.z0) / this.cell);
    if (ix < 0 || iz < 0 || ix > this.nx || iz > this.nz) return -100;
    return this.coastD[iz * (this.nx + 1) + ix]!;
  }

  /** Each chunk's full mesh, its cheap far shape, and its ground rectangle (for the swap). */
  private chunks: { near: Mesh; far: Mesh; x0: number; z0: number; x1: number; z1: number; merged?: boolean }[] = [];
  /**
   * Two by two chunks as one far shape: the whole island is in view from the
   * hills, and every far chunk was a draw call of its own. Used when none of
   * the four is near.
   */
  private blocks: { far: Mesh; chunks: number[] }[] = [];
  /** Four by four chunks, every fourth vertex, for ground further than SUPER_FAR. */
  private supers: { far: Mesh; chunks: number[] }[] = [];
  private lodAt = { x: 1e9, z: 1e9, zoom: 0, beyond: 0 };

  /**
   * `x`, `z`, `zoom`: the camera. Chunks more than TERRAIN_NEAR metres away
   * (further when the camera zooms in) draw their far shape: every other
   * vertex, a quarter of the triangles.
   */
  updateLod(x: number, z: number, zoom = 1, beyond = Infinity): void {
    if (Math.hypot(x - this.lodAt.x, z - this.lodAt.z) < 6 && Math.abs(zoom - this.lodAt.zoom) < 0.1 && beyond === this.lodAt.beyond) return;
    this.lodAt = { x, z, zoom, beyond };
    const near = TERRAIN_NEAR * zoom;
    for (const c of this.chunks) {
      const dx = Math.max(c.x0 - x, 0, x - c.x1);
      const dz = Math.max(c.z0 - z, 0, z - c.z1);
      const d = Math.hypot(dx, dz);
      // a few metres either way before it swaps back, so it never flickers on the line
      const isNear = c.near.visible ? d < near + 12 : d < near;
      // wholly past the fog: not drawn at all (the sky dome is the fog's colour down there)
      const shown = c.near.visible || c.far.visible || c.merged ? d < beyond + 10 : d < beyond;
      c.near.visible = shown && isNear;
      c.far.visible = shown && !isNear;
      c.merged = false;
    }
    // a far group stands in for its chunks when none of them is near and some are drawn;
    // the biggest first, and only well out
    const merge = (groups: { far: Mesh; chunks: number[] }[], from: number) => {
      for (const b of groups) {
        const cs = b.chunks.map((i) => this.chunks[i]!);
        const use = cs.every((c) => !c.near.visible && !c.merged && Math.hypot(Math.max(c.x0 - x, 0, x - c.x1), Math.max(c.z0 - z, 0, z - c.z1)) > from) && cs.some((c) => c.far.visible);
        b.far.visible = use;
        if (use)
          for (const c of cs) {
            c.far.visible = false;
            c.merged = true;
          }
      }
    };
    merge(this.supers, SUPER_FAR * zoom);
    merge(this.blocks, 0);
  }

  private buildMeshes(): void {
    const { nx, nz } = this;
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
    /** One vertex of the grid at (ix, iz), written at slot k; `drop` lowers it (a skirt). */
    const vertex = (ix: number, iz: number, k: number, pos: Float32Array, nor: Float32Array, col: Float32Array, tw: Float32Array, drop = 0) => {
      const x = this.x0 + ix * this.cell;
      const z = this.z0 + iz * this.cell;
      const y = this.h(ix, iz);
      pos[k * 3] = x;
      pos[k * 3 + 1] = y - drop;
      pos[k * 3 + 2] = z;
      const dx = (this.h(ix + 1, iz) - this.h(ix - 1, iz)) / (2 * this.cell);
      const dz = (this.h(ix, iz + 1) - this.h(ix, iz - 1)) / (2 * this.cell);
      const len = Math.hypot(dx, 1, dz);
      const ny = 1 / len;
      nor[k * 3] = -dx / len;
      nor[k * 3 + 1] = ny;
      nor[k * 3 + 2] = -dz / len;
      // Surface weights: sand, grass, rock, paved
      const i = iz * (nx + 1) + ix;
      const cd = this.coastD[i]!;
      const district = districtAt(x, z);
      const steep = smoothstep(0.86, 0.68, ny);
      const paved = this.paved[i]!;
      let sand = cd < 40 && y < 3.0 && (district === 'front' || cd < 0) ? 1 : 0;
      if (cd < 0) sand = 1;
      // the zoo's pens have their own floors: sand and snow take the sand texture
      const pen = district === 'zoo' && cd > 0 ? penAt(x, z) : null;
      if (pen && (pen.floor === 'sand' || pen.floor === 'snow')) sand = 1;
      const park = x > GULL_PARK.x0 && x < GULL_PARK.x1 && z > GULL_PARK.z0 && z < GULL_PARK.z1;
      const dense = district === 'market' || district === 'docks' || (district === 'city' && !park) || (district === 'front' && z < 200);
      // the camp's yard is concrete inside the fence
      const yard = district === 'camp' && x > CAMP.x0 - 2 && x < CAMP.x1 + 2 && z > CAMP.z0 - 2 && z < CAMP.z1 + 2;
      const pave = Math.max(dense && (z > -40 || district === 'city') ? 0.85 : 0, yard ? 0.92 : 0, paved) * (1 - sand);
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
      c.add(_tmp.copy(district === 'docks' || district === 'camp' ? colConcrete : colPave).multiplyScalar(tw[k * 4 + 3]!));
      // and are painted them: sand, savanna, mud, snow
      if (pen && pen.floor !== 'grass') c.lerp(_tmp.setHex(FLOOR_TINT[pen.floor]), 0.85 * (1 - rock));
      // the farm on the Downs: its yard and lane, the pig field's mud, the wheat's stubble, a patchwork of grazing
      const farm = district === 'downs' ? farmTint(x, z) : null;
      if (farm) c.lerp(_tmp.setHex(farm[0]), farm[1] * (1 - rock));
      col[k * 3] = c.r;
      col[k * 3 + 1] = c.g;
      col[k * 3 + 2] = c.b;
    };
    /**
     * A chunk's mesh through the grid lines in xs and zs. A far shape also
     * gets a skirt hanging from its edges, so the gaps where it meets a
     * finer neighbour never show the sky through the ground.
     */
    const build = (xs: number[], zs: number[], skirt: boolean, drop = SKIRT_DROP): Mesh => {
      const vw = xs.length;
      const vd = zs.length;
      const edge: number[] = [];
      if (skirt) {
        for (let j = 0; j < vw; j++) edge.push(j);
        for (let r = 1; r < vd; r++) edge.push(r * vw + vw - 1);
        for (let j = vw - 2; j >= 0; j--) edge.push((vd - 1) * vw + j);
        for (let r = vd - 2; r >= 1; r--) edge.push(r * vw);
      }
      const count = vw * vd + edge.length;
      const pos = new Float32Array(count * 3);
      const nor = new Float32Array(count * 3);
      const col = new Float32Array(count * 3);
      const tw = new Float32Array(count * 4);
      let k = 0;
      for (const iz of zs) for (const ix of xs) vertex(ix, iz, k++, pos, nor, col, tw);
      for (const e of edge) vertex(xs[e % vw]!, zs[Math.floor(e / vw)]!, k++, pos, nor, col, tw, drop);
      // Indices with the physics diagonal: (a, c, b) and (b, c, d)
      const idx = new Uint32Array((vw - 1) * (vd - 1) * 6 + edge.length * 12);
      let t = 0;
      for (let r = 0; r < vd - 1; r++) {
        for (let j = 0; j < vw - 1; j++) {
          const a = r * vw + j;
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
      // the skirt: a strip down from each edge, both faces, so either side hides a gap
      const base = vw * vd;
      for (let e = 0; e < edge.length; e++) {
        const a = edge[e]!;
        const b = edge[(e + 1) % edge.length]!;
        const a2 = base + e;
        const b2 = base + ((e + 1) % edge.length);
        idx.set([a, b, a2, b, b2, a2, a, a2, b, b, a2, b2], t);
        t += 12;
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(pos, 3));
      g.setAttribute('normal', new BufferAttribute(nor, 3));
      g.setAttribute('color', new BufferAttribute(col, 3));
      g.setAttribute('tw', new BufferAttribute(tw, 4));
      g.setIndex(new BufferAttribute(idx.subarray(0, t), 1));
      g.computeBoundingSphere();
      const m = new Mesh(g, mat);
      m.receiveShadow = true;
      return m;
    };
    const line = (from: number, n: number, step: number) => {
      const out: number[] = [];
      for (let i = 0; i < n; i += step) out.push(from + i);
      out.push(from + n);
      return out;
    };
    const index = new Map<number, number>();
    for (let cz = 0; cz < nz; cz += chunk) {
      for (let cx = 0; cx < nx; cx += chunk) {
        const w = Math.min(chunk, nx - cx);
        const d = Math.min(chunk, nz - cz);
        const near = build(line(cx, w, 1), line(cz, d, 1), false);
        const far = build(line(cx, w, 2), line(cz, d, 2), true);
        far.visible = false;
        this.root.add(near, far);
        index.set((cz / chunk) * 1000 + cx / chunk, this.chunks.length);
        this.chunks.push({
          near,
          far,
          x0: this.x0 + cx * this.cell,
          z0: this.z0 + cz * this.cell,
          x1: this.x0 + (cx + w) * this.cell,
          z1: this.z0 + (cz + d) * this.cell,
        });
      }
    }
    // groups of n by n chunks as one far mesh through every step-th vertex
    const group = (n: number, step: number, into: { far: Mesh; chunks: number[] }[]) => {
      for (let cz = 0; cz < nz; cz += chunk * n) {
        for (let cx = 0; cx < nx; cx += chunk * n) {
          const w = Math.min(chunk * n, nx - cx);
          const d = Math.min(chunk * n, nz - cz);
          const ids: number[] = [];
          for (let b = 0; b < n; b++)
            for (let a = 0; a < n; a++) {
              const i = index.get((cz / chunk + b) * 1000 + cx / chunk + a);
              if (i !== undefined) ids.push(i);
            }
          if (ids.length < 2) continue;
          // a coarser shape needs a deeper skirt to hide the gap to a finer neighbour on a slope
          const far = build(line(cx, w, step), line(cz, d, step), true, SKIRT_DROP * (step / 2) ** 2);
          far.visible = false;
          this.root.add(far);
          into.push({ far, chunks: ids });
        }
      }
    };
    group(2, 2, this.blocks);
    group(4, 4, this.supers);
  }
}

const _tmp = new Color();
