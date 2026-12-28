// Highwater, the island across the strait: downtown's towers on a grid of
// avenues, Gull Park, the waterfront rail, Camp Kittiwake up on the heights,
// and the High Bridge's deck, piers, pylons and cables. Everything solid gets
// a box collider; the geometry merges into tiles like the rest of the town,
// so the whole island costs a handful of draw calls.
//
// Towers are cheap on purpose: each face of a shaft is a few big quads with
// the window texture tiled across them (one tile per window), split into
// bands so that after dark some floors are lit and some are not.

import { Group, Mesh, Vector3 } from 'three';
import { GROUPS, RAPIER, type Physics } from '../core/physics';
import { Rng } from '../core/rng';
import type { Lot } from './buildings';
import { ChunkBuilder, GeoBuilder, SURFACES, type Surface } from './geo';
import { CAMP, GULL_PARK, MAP, SEED } from './layout';
import { worldMaterial } from './materials';
import type { Road, RoadNetwork } from './roads';
import type { Terrain } from './terrain';

/** Avenue x and street z of the downtown grid (layout.ts NODES h11..h44, hq1..hq4). */
const AVENUES = [430, 510, 590, 670];
const STREETS = [-48, -120, -195, -265, -335];
const STOREY = 3.6;
const GLASS = [0x7fa9cf, 0x6fb4c0, 0x9aaebd, 0xd2b07a, 0x5f80a0, 0x8fc0ae, 0xb4c4d4, 0x6a8fb8];
const STONE = [0xddd5c5, 0xc4bbab, 0xa39d93, 0xe8e0d0, 0x8f949b, 0xb8a48c];
const OLIVE = 0x5b6a3a;
const OLIVE_DARK = 0x434f2a;
const SAND = 0xc9b48a;
/** Where the Zoo Bridge crosses the quay (layout.ts NODES hq2). */
const ZOO_BRIDGE_X = 510;

interface Face {
  /** Outward normal (axis-aligned). */
  nx: number;
  nz: number;
}
const FACES: Face[] = [
  { nx: 0, nz: 1 },
  { nx: 1, nz: 0 },
  { nx: 0, nz: -1 },
  { nx: -1, nz: 0 },
];

export class Highwater {
  readonly root = new Group();
  /** Tower footprints, for the maps. */
  readonly lots: Lot[] = [];
  private g = new ChunkBuilder(240);
  private body: RAPIER.RigidBody;
  private rng = new Rng(SEED ^ 0x41f7);
  private flag: Mesh | null = null;
  private radar: Mesh | null = null;
  private barrier: Mesh | null = null;
  private barrierLift = 0;
  private t = 0;

  constructor(
    private physics: Physics,
    private terrain: Terrain,
    roads: RoadNetwork,
  ) {
    this.body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    for (const r of roads.roads) if (r.def.bridge) this.bridge(r);
    this.downtown();
    this.park();
    this.waterfront();
    this.camp();
    for (const m of this.g.meshes(worldMaterial())) {
      m.castShadow = true;
      m.receiveShadow = true;
      this.root.add(m);
    }
  }

  /** Flag, radar and the gate barrier. `x`, `z`: the camera. */
  update(dt: number, x: number, z: number): void {
    this.t += dt;
    if (this.flag) this.flag.rotation.y = Math.PI / 2 + 0.25 * Math.sin(this.t * 1.7) + 0.1 * Math.sin(this.t * 4.1);
    if (this.radar) this.radar.rotation.y += dt * 0.9;
    if (this.barrier) {
      const near = Math.hypot(x - CAMP.gate.x, z - CAMP.gate.z) < 30;
      this.barrierLift += ((near ? 1 : 0) - this.barrierLift) * Math.min(1, dt * 2.5);
      // the arm lies along +z from its post; lifting it is a turn about x
      this.barrier.rotation.x = -this.barrierLift * 1.35;
    }
  }

  // ---- helpers -------------------------------------------------------------------

  private ground(x: number, z: number): number {
    return this.terrain.heightAt(x, z);
  }

  private collider(x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw = 0): void {
    this.physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2)
        .setTranslation(x, y, z)
        .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
        .setFriction(0.7)
        .setCollisionGroups(GROUPS.static),
      this.body,
    );
  }

  private solid(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, surf: Surface = SURFACES.plain, yaw = 0): void {
    this.g.at(x, z).box(x, y, z, sx, sy, sz, color, { surf }, yaw);
    this.collider(x, y, z, sx, sy, sz, yaw);
  }

  /**
   * One axis-aligned wall of a box, from y0 to y1, with a texture tiled
   * `cols` by `rows` times across it (unit UVs per tile).
   */
  private facade(
    g: GeoBuilder,
    cx: number,
    cz: number,
    hx: number,
    hz: number,
    f: Face,
    u0: number,
    u1: number,
    y0: number,
    y1: number,
    cols: number,
    rows: number,
    color: number,
    glow: number,
    surf: Surface,
    out = 0.02,
  ): void {
    // right of the face seen from outside is (nz, -nx)
    const rx = f.nz;
    const rz = -f.nx;
    const dist = (f.nx !== 0 ? hx : hz) + out;
    const P = (u: number, y: number) => new Vector3(cx + f.nx * dist + rx * u, y, cz + f.nz * dist + rz * u);
    const a = P(u0, y0);
    const b = P(u1, y0);
    const c = P(u1, y1);
    const d = P(u0, y1);
    g.tri(a, b, c, color, glow, [0, 0, cols, 0, cols, rows], undefined, surf);
    g.tri(a, c, d, color, glow, [0, 0, cols, rows, 0, rows], undefined, surf);
  }

  /** A thin ribbon between two points, seen from both sides (cables). */
  private cable(g: GeoBuilder, a: Vector3, b: Vector3, w: number, color: number): void {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    // widen sideways (across the line, in plan) so it reads from the road
    const sx = (-dz / l) * w * 0.5;
    const sz = (dx / l) * w * 0.5;
    const a0 = new Vector3(a.x - sx, a.y, a.z - sz);
    const a1 = new Vector3(a.x + sx, a.y, a.z + sz);
    const b0 = new Vector3(b.x - sx, b.y, b.z - sz);
    const b1 = new Vector3(b.x + sx, b.y, b.z + sz);
    g.tri(a0, b0, b1, color, 0, undefined, undefined, SURFACES.steel);
    g.tri(a0, b1, a1, color, 0, undefined, undefined, SURFACES.steel);
    g.tri(a0, b1, b0, color, 0, undefined, undefined, SURFACES.steel);
    g.tri(a0, a1, b1, color, 0, undefined, undefined, SURFACES.steel);
  }

  // ---- the High Bridge ------------------------------------------------------------

  /** A cable-stayed bridge: deck and parapets, piers to the sea bed, two H pylons and their fans of cables. */
  private bridge(r: Road): void {
    const pts = r.pts;
    let i0 = pts.findIndex((p) => p.span);
    let i1 = pts.length - 1 - [...pts].reverse().findIndex((p) => p.span);
    if (i0 < 0) return;
    i0 = Math.max(0, i0 - 3);
    i1 = Math.min(pts.length - 1, i1 + 3);
    const half = r.half + 1.2;
    const deckColor = 0xb9b6ac;
    const parapet = 0xd8d4c8;
    // deck slab: sides and underside under the road ribbon, and a collider on top
    const verts: number[] = [];
    const idx: number[] = [];
    for (let i = i0; i <= i1; i++) {
      const p = pts[i]!;
      // left of travel is (tz, -tx)... the road code puts u > 0 on the right: x - tz u, z + tx u
      verts.push(p.x + p.tz * half, p.y, p.z - p.tx * half, p.x - p.tz * half, p.y, p.z + p.tx * half);
      if (i > i0) {
        const k = (i - i0) * 2;
        idx.push(k - 2, k, k - 1, k - 1, k, k + 1);
      }
      if (i === i1) break;
      const q = pts[i + 1]!;
      const g = this.g.at(p.x, p.z);
      for (const side of [-1, 1]) {
        const ax = p.x - p.tz * half * side;
        const az = p.z + p.tx * half * side;
        const bx = q.x - q.tz * half * side;
        const bz = q.z + q.tx * half * side;
        // the slab's edge, 1.6 m deep
        const A = new Vector3(ax, p.y + 0.05, az);
        const B = new Vector3(bx, q.y + 0.05, bz);
        const C = new Vector3(bx, q.y - 1.6, bz);
        const D = new Vector3(ax, p.y - 1.6, az);
        // both faces, so it reads from the road and from a boat
        g.tri(A, D, C, deckColor, 0, undefined, undefined, SURFACES.concrete);
        g.tri(A, C, B, deckColor, 0, undefined, undefined, SURFACES.concrete);
        g.tri(A, C, D, deckColor, 0, undefined, undefined, SURFACES.concrete);
        g.tri(A, B, C, deckColor, 0, undefined, undefined, SURFACES.concrete);
        // the parapet, a low wall along each edge
        const mx = (ax + bx) / 2;
        const mz = (az + bz) / 2;
        const my = (p.y + q.y) / 2;
        const yaw = Math.atan2(q.x - p.x, q.z - p.z);
        const len = Math.hypot(bx - ax, bz - az) + 0.05;
        g.box(mx - p.tz * -0.25 * side, my + 0.55, mz + p.tx * -0.25 * side, 0.5, 1.1, len, parapet, { surf: SURFACES.concrete }, yaw);
      }
      // the underside
      const L0 = new Vector3(p.x + p.tz * half, p.y - 1.6, p.z - p.tx * half);
      const R0 = new Vector3(p.x - p.tz * half, p.y - 1.6, p.z + p.tx * half);
      const L1 = new Vector3(q.x + q.tz * half, q.y - 1.6, q.z - q.tx * half);
      const R1 = new Vector3(q.x - q.tz * half, q.y - 1.6, q.z + q.tx * half);
      g.tri(L0, L1, R1, 0x8f8c84, 0, undefined, undefined, SURFACES.concrete);
      g.tri(L0, R1, R0, 0x8f8c84, 0, undefined, undefined, SURFACES.concrete);
      g.tri(L0, R1, L1, 0x8f8c84, 0, undefined, undefined, SURFACES.concrete);
      g.tri(L0, R0, R1, 0x8f8c84, 0, undefined, undefined, SURFACES.concrete);
    }
    this.physics.world.createCollider(
      RAPIER.ColliderDesc.trimesh(new Float32Array(verts), new Uint32Array(idx)).setFriction(0.9).setCollisionGroups(GROUPS.static),
      this.body,
    );
    // parapet colliders, a box every 12 m a side
    for (let i = i0; i < i1; i += 6) {
      const p = pts[i]!;
      const q = pts[Math.min(i1, i + 6)]!;
      const yaw = Math.atan2(q.x - p.x, q.z - p.z);
      const len = Math.hypot(q.x - p.x, q.z - p.z) + 0.4;
      for (const side of [-1, 1]) {
        const off = half - 0.25;
        const mx = (p.x + q.x) / 2 - ((p.tz + q.tz) / 2) * off * side;
        const mz = (p.z + q.z) / 2 + ((p.tx + q.tx) / 2) * off * side;
        this.collider(mx, (p.y + q.y) / 2 + 0.55, mz, 0.5, 1.1, len, yaw);
      }
    }
    // piers down to the sea bed where the drop is big
    for (let i = i0 + 8; i < i1 - 4; i += 14) {
      const p = pts[i]!;
      const bed = Math.min(this.ground(p.x, p.z), 0) - 2;
      if (p.y - bed < 8) continue;
      for (const side of [-1, 1]) {
        const x = p.x - p.tz * (half - 1.6) * side;
        const z = p.z + p.tx * (half - 1.6) * side;
        const h = p.y - 1.6 - bed;
        this.solid(x, bed + h / 2, z, 2.2, h, 2.2, 0xa8a59c, SURFACES.concrete, Math.atan2(p.tx, p.tz));
      }
    }
    if (r.def.style === 'arch') this.archSpan(r, i0, i1, half);
    else if (r.def.style === 'truss') this.trussSides(r, i0, i1, half);
    else this.pylons(r, i0, i1, half);
  }

  /** Two H pylons a third and two thirds across, with fans of cables (the High Bridge). */
  private pylons(r: Road, i0: number, i1: number, half: number): void {
    const pts = r.pts;
    const spanLen = pts[i1]!.s - pts[i0]!.s;
    for (const frac of [0.3, 0.7]) {
      const s = pts[i0]!.s + spanLen * frac;
      const pi = pts.findIndex((p) => p.s >= s);
      const p = pts[pi]!;
      const yaw = Math.atan2(p.tx, p.tz);
      const top = p.y + 36;
      const bed = Math.min(this.ground(p.x, p.z), 0) - 2;
      const legOff = half + 1.4;
      const legs: Vector3[] = [];
      for (const side of [-1, 1]) {
        const x = p.x - p.tz * legOff * side;
        const z = p.z + p.tx * legOff * side;
        const h = top - bed;
        this.g.at(x, z).box(x, bed + h / 2, z, 2.6, h, 3.2, 0xe6e2d6, { surf: SURFACES.concrete, taperX: 0.7, taperZ: 0.7 }, yaw);
        this.collider(x, bed + h / 2, z, 2.6, h, 3.2, yaw);
        legs.push(new Vector3(x, top - 1.5, z));
        // a red light on top for the aircraft
        this.g.at(x, z).box(x, top + 0.5, z, 0.6, 0.6, 0.6, 0xff3a2a, { surf: SURFACES.plain, glow: 1 });
      }
      const g = this.g.at(p.x, p.z);
      // cross beams over the road and under the deck
      g.box(p.x, top - 2, p.z, legOff * 2, 1.6, 2.2, 0xe6e2d6, { surf: SURFACES.concrete }, yaw + Math.PI / 2);
      g.box(p.x, p.y - 2.6, p.z, legOff * 2, 1.4, 2.4, 0xd0ccc0, { surf: SURFACES.concrete }, yaw + Math.PI / 2);
      // fans: from each leg's top to the deck edge, ahead and behind
      for (const leg of legs) {
        const side = Math.sign((leg.x - p.x) * -p.tz + (leg.z - p.z) * p.tx) || 1;
        for (const dir of [-1, 1]) {
          for (let k = 1; k <= 5; k++) {
            const j = pi + dir * k * 4;
            const q = pts[Math.max(i0, Math.min(i1, j))]!;
            const ex = q.x - q.tz * (half - 0.6) * side;
            const ez = q.z + q.tx * (half - 0.6) * side;
            this.cable(this.g.at(ex, ez), new Vector3(leg.x, leg.y - k * 2.2, leg.z), new Vector3(ex, q.y + 1.1, ez), 0.22, 0xe8e4da);
          }
        }
      }
    }
  }

  /**
   * A tied steel arch over the middle of the span, one rib each side of the
   * deck, braced across the top, with hangers down to the deck edge (the
   * Harbour Bridge, in marmalade like the cranes).
   */
  private archSpan(r: Road, i0: number, i1: number, half: number): void {
    const pts = r.pts;
    const spanLen = pts[i1]!.s - pts[i0]!.s;
    const sA = pts[i0]!.s + spanLen * 0.2;
    const sB = pts[i0]!.s + spanLen * 0.8;
    const a = pts.findIndex((p) => p.s >= sA);
    const b = pts.findIndex((p) => p.s >= sB);
    const rise = 24;
    const color = 0xf2932e;
    const off = half + 0.5;
    const at = (i: number, side: number, lift: number) => {
      const p = pts[i]!;
      return new Vector3(p.x - p.tz * off * side, p.y + lift, p.z + p.tx * off * side);
    };
    const n = b - a;
    const height = (i: number) => {
      const t = (i - a) / n;
      return 1 + rise * 4 * t * (1 - t);
    };
    for (const side of [-1, 1]) {
      // the rib, in short straight pieces; its feet on the deck edge
      for (let i = a; i < b; i += 2) {
        const j = Math.min(b, i + 2);
        const A = at(i, side, height(i));
        const B = at(j, side, height(j));
        this.g.at(A.x, A.z).beam(A, B, 1.1, 1.6, color, { surf: SURFACES.metal });
      }
      // hangers every 8 m, and the feet
      for (let i = a + 4; i < b - 1; i += 4) {
        const top = at(i, side, height(i) - 0.5);
        const foot = at(i, side, 1.1);
        this.g.at(foot.x, foot.z).beam(top, foot, 0.14, 0.14, 0xf6e7c8, { surf: SURFACES.steel });
      }
      for (const i of [a, b]) {
        const foot = at(i, side, 0.6);
        this.g.at(foot.x, foot.z).box(foot.x, foot.y + 0.6, foot.z, 2.2, 2.4, 3.4, color, { surf: SURFACES.metal, bevel: 0.2 }, Math.atan2(pts[i]!.tx, pts[i]!.tz));
        this.collider(foot.x, foot.y + 0.6, foot.z, 2.2, 2.4, 3.4, Math.atan2(pts[i]!.tx, pts[i]!.tz));
      }
    }
    // braces across the top, and lamps along the crown
    for (let i = a + 6; i < b - 5; i += 6) {
      const L = at(i, -1, height(i) - 0.2);
      const R = at(i, 1, height(i) - 0.2);
      this.g.at(L.x, L.z).beam(L, R, 0.6, 0.7, color, { surf: SURFACES.metal });
    }
    const mid = Math.round((a + b) / 2);
    for (const side of [-1, 1]) {
      const top = at(mid, side, height(mid) + 1);
      this.g.at(top.x, top.z).box(top.x, top.y, top.z, 0.6, 0.6, 0.6, 0xff3a2a, { surf: SURFACES.plain, glow: 1 });
    }
  }

  /**
   * Steel truss sides along the span: a top chord on posts with crossed
   * diagonals (the Zoo Bridge, in sea glass), and lamps on the posts.
   */
  private trussSides(r: Road, i0: number, i1: number, half: number): void {
    const pts = r.pts;
    const color = 0x5fb8a5;
    const off = half + 0.35;
    const H = 4.2;
    const at = (i: number, side: number, lift: number) => {
      const p = pts[i]!;
      return new Vector3(p.x - p.tz * off * side, p.y + lift, p.z + p.tx * off * side);
    };
    const a = i0 + 2;
    const b = i1 - 2;
    for (const side of [-1, 1]) {
      for (let i = a; i < b; i += 3) {
        const j = Math.min(b, i + 3);
        const g = this.g.at(at(i, side, 0).x, at(i, side, 0).z);
        // a post, the top chord, and a cross of diagonals in each bay
        g.beam(at(i, side, 0.9), at(i, side, H), 0.32, 0.32, color, { surf: SURFACES.metal });
        g.beam(at(i, side, H), at(j, side, H), 0.4, 0.45, color, { surf: SURFACES.metal });
        g.beam(at(i, side, 1.0), at(j, side, H - 0.1), 0.18, 0.18, color, { surf: SURFACES.metal });
        g.beam(at(j, side, 1.0), at(i, side, H - 0.1), 0.18, 0.18, color, { surf: SURFACES.metal });
        if (((i - a) / 3) % 3 === 1) {
          const l = at(i, side, H + 0.5);
          g.box(l.x, l.y, l.z, 0.5, 0.35, 0.5, 0xffe2a8, { surf: SURFACES.lamp, glow: -0.22 });
        }
      }
      this.g.at(at(b, side, 0).x, at(b, side, 0).z).beam(at(b, side, 0.9), at(b, side, H), 0.32, 0.32, color, { surf: SURFACES.metal });
    }
    // portals across the road at each end
    for (const i of [a, b]) {
      const L = at(i, -1, H + 0.2);
      const R = at(i, 1, H + 0.2);
      this.g.at(L.x, L.z).beam(L, R, 0.45, 0.6, color, { surf: SURFACES.metal });
    }
  }

  // ---- downtown ---------------------------------------------------------------------

  private downtown(): void {
    const rng = this.rng;
    const inner = (i: number, j: number) => {
      const zS = STREETS[j]! - ((j === 0 ? 6 : 5) + 3.2 + 1.6);
      const zN = STREETS[j + 1]! + (5 + 3.2 + 1.6);
      return { x0: AVENUES[i]! + 6 + 3.2 + 1.6, x1: AVENUES[i + 1]! - 6 - 3.2 - 1.6, z0: zN, z1: zS };
    };
    const centre = { x: 550, z: -158 };
    for (let i = 0; i < AVENUES.length - 1; i++) {
      for (let j = 0; j < STREETS.length - 1; j++) {
        const b = inner(i, j);
        const cx = (b.x0 + b.x1) / 2;
        const cz = (b.z0 + b.z1) / 2;
        if (cx > GULL_PARK.x0 && cx < GULL_PARK.x1 && cz > GULL_PARK.z0 && cz < GULL_PARK.z1) continue;
        const w = b.x1 - b.x0;
        const d = b.z1 - b.z0;
        // the middle block: the Highwater Spire on a plaza
        if (Math.abs(cx - centre.x) < 5 && Math.abs(cz - centre.z) < 10) {
          this.plaza(b.x0, b.z0, b.x1, b.z1);
          this.tower(cx, cz, 26, 26, 172, 'spire');
          continue;
        }
        const close = 1 - Math.min(1, Math.hypot(cx - centre.x, cz - centre.z) / 260);
        const split = rng.pick([1, 2, 2, 4, 4]);
        const lots: { x: number; z: number; w: number; d: number }[] = [];
        if (split === 1) lots.push({ x: cx, z: cz, w: w - 4, d: d - 4 });
        else if (split === 2) {
          const along = w > d;
          for (const k of [-1, 1]) {
            lots.push(along ? { x: cx + (k * w) / 4, z: cz, w: w / 2 - 4, d: d - 4 } : { x: cx, z: cz + (k * d) / 4, w: w - 4, d: d / 2 - 4 });
          }
        } else {
          for (const kx of [-1, 1]) for (const kz of [-1, 1]) lots.push({ x: cx + (kx * w) / 4, z: cz + (kz * d) / 4, w: w / 2 - 4, d: d / 2 - 4 });
        }
        for (const l of lots) {
          // footprints a little smaller than the lot, never quite square to each other
          const fw = l.w * rng.range(0.78, 0.98);
          const fd = l.d * rng.range(0.78, 0.98);
          const h = (36 + 96 * close * close) * rng.range(0.6, 1.15) + (split === 1 ? 20 : 0);
          this.tower(l.x, l.z, fw, fd, h, rng.pick(['slab', 'slab', 'tiered', 'crown', 'tiered']));
        }
      }
    }
  }

  private plaza(x0: number, z0: number, x1: number, z1: number): void {
    const y = this.ground((x0 + x1) / 2, (z0 + z1) / 2) + 0.14;
    const g = this.g.at((x0 + x1) / 2, (z0 + z1) / 2);
    g.box((x0 + x1) / 2, y - 0.1, (z0 + z1) / 2, x1 - x0, 0.2, z1 - z0, 0xd6cdbb, { surf: SURFACES.pavement });
    // planters round the edge
    for (let x = x0 + 4; x < x1 - 2; x += 9) {
      for (const z of [z0 + 2.5, z1 - 2.5]) {
        this.solid(x, y + 0.4, z, 3, 0.8, 1.6, 0x8f949b, SURFACES.concrete);
        g.box(x, y + 0.95, z, 2.6, 0.3, 1.2, 0x4f8a3a, { surf: SURFACES.grass });
      }
    }
  }

  /** A tower: a stone podium with shopfronts, a glass shaft, and a roof. */
  private tower(cx: number, cz: number, w: number, d: number, h: number, kind: 'slab' | 'tiered' | 'crown' | 'spire'): void {
    const rng = this.rng;
    const g = this.g.at(cx, cz);
    let lo = Infinity;
    for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]] as const) lo = Math.min(lo, this.ground(cx + (dx * w) / 2, cz + (dz * d) / 2));
    const y0 = lo + 0.14;
    const glass = rng.pick(GLASS);
    const stone = rng.pick(STONE);
    const floors = Math.max(8, Math.round(h / STOREY));
    const top = y0 + floors * STOREY;
    // podium: two storeys of stone with shopfronts all round
    const pod = 2 * STOREY;
    g.box(cx, y0 + pod / 2 - 0.3, cz, w + 1.2, pod + 0.6, d + 1.2, stone, { surf: SURFACES.stone });
    for (const f of FACES) {
      const span = f.nx !== 0 ? d + 1.2 : w + 1.2;
      this.facade(g, cx, cz, (w + 1.2) / 2, (d + 1.2) / 2, f, -span / 2 + 1, span / 2 - 1, y0 + 0.2, y0 + 4.2, Math.max(1, Math.round(span / 5)), 1, 0xffffff, 0.8, SURFACES.shopfront);
    }
    this.collider(cx, y0 + pod / 2 - 0.3, cz, w + 1.2, pod + 0.6, d + 1.2);
    // the shaft, in tiers
    const tiers: { w: number; d: number; y0: number; y1: number }[] = [];
    if (kind === 'tiered') {
      const a = y0 + pod + (top - y0 - pod) * rng.range(0.45, 0.65);
      tiers.push({ w, d, y0: y0 + pod, y1: a });
      tiers.push({ w: w * 0.72, d: d * 0.72, y0: a, y1: top });
    } else {
      tiers.push({ w, d, y0: y0 + pod, y1: top });
    }
    for (const t of tiers) {
      const tf = Math.max(1, Math.round((t.y1 - t.y0) / STOREY));
      // the core (gives the shaft its volume and a roof to stand on)
      g.box(cx, (t.y0 + t.y1) / 2, cz, t.w, t.y1 - t.y0, t.d, stone, { surf: SURFACES.concrete, skipBottom: true });
      this.collider(cx, (t.y0 + t.y1) / 2, cz, t.w, t.y1 - t.y0, t.d);
      // the curtain wall: bands of floors, left and right halves, each lit or dark after dusk
      for (const f of FACES) {
        const span = f.nx !== 0 ? t.d : t.w;
        const cols = Math.max(2, Math.round(span / 3.2));
        const halfCols = Math.floor(cols / 2);
        for (let k = 0; k < tf; k += 6) {
          const rows = Math.min(6, tf - k);
          const ya = t.y0 + k * STOREY;
          const yb = ya + rows * STOREY;
          const split = -span / 2 + (span * halfCols) / cols;
          for (const [u0, u1, c] of [
            [-span / 2, split, halfCols],
            [split, span / 2, cols - halfCols],
          ] as const) {
            const lit = rng.chance(0.55) ? rng.range(0.45, 0.95) : 0;
            this.facade(g, cx, cz, t.w / 2, t.d / 2, f, u0, u1, ya, yb, c, rows, glass, lit, SURFACES.window);
          }
        }
        // corner fins
      }
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        g.box(cx + (sx * t.w) / 2, (t.y0 + t.y1) / 2, cz + (sz * t.d) / 2, 0.7, t.y1 - t.y0, 0.7, stone, { surf: SURFACES.stone });
      }
      // a parapet round each roof
      const ry = t.y1 + 0.5;
      g.box(cx, ry, cz + t.d / 2, t.w + 0.7, 1, 0.4, stone, { surf: SURFACES.stone });
      g.box(cx, ry, cz - t.d / 2, t.w + 0.7, 1, 0.4, stone, { surf: SURFACES.stone });
      g.box(cx + t.w / 2, ry, cz, 0.4, 1, t.d, stone, { surf: SURFACES.stone });
      g.box(cx - t.w / 2, ry, cz, 0.4, 1, t.d, stone, { surf: SURFACES.stone });
    }
    const last = tiers[tiers.length - 1]!;
    const roof = last.y1;
    // plant rooms on the roof
    const units = rng.int(1, 3);
    for (let u = 0; u < units; u++) {
      const uw = last.w * rng.range(0.18, 0.35);
      const ud = last.d * rng.range(0.18, 0.35);
      const ux = cx + rng.range(-0.3, 0.3) * last.w;
      const uz = cz + rng.range(-0.3, 0.3) * last.d;
      const uh = rng.range(2, 4.5);
      this.solid(ux, roof + uh / 2, uz, uw, uh, ud, 0x9a9890, SURFACES.metal);
    }
    if (kind === 'crown') {
      // a lit crown: a ring of fins round the top
      for (const f of FACES) {
        const span = f.nx !== 0 ? last.d : last.w;
        for (let u = -span / 2 + 1.5; u < span / 2 - 1; u += 3) {
          const x = cx + f.nx * (last.w / 2) + f.nz * u;
          const z = cz + f.nz * (last.d / 2) - f.nx * u;
          g.box(x, roof + 3, z, f.nx !== 0 ? 0.5 : 0.9, 6, f.nx !== 0 ? 0.9 : 0.5, 0xf2e6c8, { surf: SURFACES.plain, glow: 0.7 });
        }
      }
    }
    if (kind === 'spire') {
      // stepped crown and a needle with a beacon
      g.box(cx, roof + 5, cz, last.w * 0.7, 10, last.d * 0.7, glass, { surf: SURFACES.glass, glow: 0.4 });
      g.box(cx, roof + 13, cz, last.w * 0.4, 6, last.d * 0.4, stone, { surf: SURFACES.stone });
      g.box(cx, roof + 16 + 18, cz, 0.9, 36, 0.9, 0xd8dce2, { surf: SURFACES.steel, taperX: 0.3, taperZ: 0.3 });
      g.box(cx, roof + 52.5, cz, 1, 1, 1, 0xff3a2a, { surf: SURFACES.plain, glow: 1 });
      this.collider(cx, roof + 5, cz, last.w * 0.7, 10, last.d * 0.7);
      this.collider(cx, roof + 13, cz, last.w * 0.4, 6, last.d * 0.4);
    } else if (top - y0 > 90 && rng.chance(0.6)) {
      // a mast with a red light for the aircraft
      g.box(cx, roof + 9, cz, 0.5, 18, 0.5, 0xc8ccd2, { surf: SURFACES.steel });
      g.box(cx, roof + 18.3, cz, 0.7, 0.7, 0.7, 0xff3a2a, { surf: SURFACES.plain, glow: 1 });
    }
    this.lots.push({ x: cx, z: cz, yaw: 0, w: w + 1.2, d: d + 1.2, y0, yb: lo - 0.6, district: 'city', street: true, floors, height: top - y0 });
  }

  // ---- Gull Park and the waterfront --------------------------------------------------

  private park(): void {
    const P = GULL_PARK;
    const rng = this.rng;
    const cx = (P.x0 + P.x1) / 2;
    const cz = (P.z0 + P.z1) / 2;
    const y = this.ground(cx, cz);
    const g = this.g.at(cx, cz);
    // paths in a cross, and a fountain where they meet
    g.box(cx, y + 0.06, cz, P.x1 - P.x0, 0.08, 4, 0xd8ccb0, { surf: SURFACES.pavement });
    g.box(cx, y + 0.06, cz, 4, 0.08, P.z1 - P.z0, 0xd8ccb0, { surf: SURFACES.pavement });
    g.cylinder(cx, y + 0.4, cz, 7, 0.8, 20, 0xcfc6b4, 'y', 0xcfc6b4, 7, 0, SURFACES.stone);
    this.collider(cx, y + 0.4, cz, 12, 0.8, 12);
    g.cylinder(cx, y + 0.82, cz, 6.3, 0.06, 20, 0x4f9ab8, 'y', 0x4f9ab8, 6.3, 0, SURFACES.glass);
    g.cylinder(cx, y + 2, cz, 0.8, 2.4, 10, 0xcfc6b4, 'y', 0xcfc6b4, 0.5, 0, SURFACES.stone);
    g.cylinder(cx, y + 3.9, cz, 0.35, 1.6, 8, 0xeaf6ff, 'y', 0xeaf6ff, 0.05, 0.3, SURFACES.plain);
    // trees: trunks and round crowns, with a collider on each trunk
    for (let k = 0; k < 14; k++) {
      const tx = rng.range(P.x0 + 5, P.x1 - 5);
      const tz = rng.range(P.z0 + 5, P.z1 - 5);
      if (Math.abs(tx - cx) < 5 || Math.abs(tz - cz) < 5) continue;
      const ty = this.ground(tx, tz);
      const th = rng.range(3, 4.5);
      this.g.at(tx, tz).cylinder(tx, ty + th / 2, tz, 0.3, th, 6, 0x6a4a32, 'y', 0x6a4a32, 0.22, 0, SURFACES.wood);
      this.g.at(tx, tz).sphere(tx, ty + th + 1.6, tz, 2.4, 2.1, 2.4, rng.pick([0x4f8a3a, 0x5f9a42, 0x3f7a36]), SURFACES.grass, 8, 5);
      this.collider(tx, ty + th / 2, tz, 0.6, th, 0.6);
    }
    // benches along the paths
    for (const [bx, bz, yaw] of [
      [cx - 14, cz + 3.4, 0],
      [cx + 14, cz - 3.4, Math.PI],
      [cx + 3.4, cz + 14, Math.PI / 2],
      [cx - 3.4, cz - 14, -Math.PI / 2],
    ] as const) {
      this.solid(bx, y + 0.45, bz, 2.4, 0.12, 0.6, 0x8a5a3a, SURFACES.wood, yaw);
    }
  }

  private waterfront(): void {
    // a rail along the quay edge, a bench now and then
    const quay: [number, number][] = [
      [420, -12],
      [560, -10],
      [706, -30],
    ];
    for (let k = 0; k + 1 < quay.length; k++) {
      const [ax, az] = quay[k]!;
      const [bx, bz] = quay[k + 1]!;
      const len = Math.hypot(bx - ax, bz - az);
      const yaw = Math.atan2(bx - ax, bz - az);
      // inland of the edge by 2 m
      const nx = (bz - az) / len;
      const nz = -(bx - ax) / len;
      for (let s = 2; s < len - 2; s += 8) {
        const x = ax + ((bx - ax) * s) / len - nx * 2;
        const z = az + ((bz - az) * s) / len - nz * 2;
        const y = this.ground(x, z);
        if (y < 2) continue;
        // the Zoo Bridge leaves the quay here
        if (Math.abs(x + ((bx - ax) / len) * 4 - ZOO_BRIDGE_X) < 13) continue;
        const g = this.g.at(x, z);
        g.box(x, y + 0.55, z, 0.18, 1.1, 0.18, 0x2b3240, { surf: SURFACES.steel });
        g.box(x + ((bx - ax) / len) * 4, y + 1.05, z + ((bz - az) / len) * 4, 0.12, 0.1, 8.1, 0x2b3240, { surf: SURFACES.steel }, yaw);
        g.box(x + ((bx - ax) / len) * 4, y + 0.6, z + ((bz - az) / len) * 4, 0.08, 0.08, 8.1, 0x2b3240, { surf: SURFACES.steel }, yaw);
        this.collider(x + ((bx - ax) / len) * 4, y + 0.55, z + ((bz - az) / len) * 4, 0.3, 1.1, 8.1, yaw);
        if (Math.round(s / 8) % 5 === 2) this.solid(x - nx * 2, y + 0.45, z - nz * 2, 2.4, 0.12, 0.6, 0x8a5a3a, SURFACES.wood, yaw + Math.PI / 2);
      }
    }
  }

  // ---- Camp Kittiwake ------------------------------------------------------------------

  private camp(): void {
    const C = CAMP;
    const y = MAP.downsLevel;
    const rng = this.rng;
    // the fence: posts, two rails and a line of wire on top, with a collider wall a side; a gap for the gate
    const gateHalf = 7;
    const sides: [number, number, number, number][] = [
      [C.x0, C.z0, C.x1, C.z0],
      [C.x1, C.z0, C.x1, C.z1],
      [C.x1, C.z1, C.x0, C.z1],
      [C.x0, C.z1, C.x0, C.z0],
    ];
    for (const [ax, az, bx, bz] of sides) {
      const len = Math.hypot(bx - ax, bz - az);
      const ux = (bx - ax) / len;
      const uz = (bz - az) / len;
      const yaw = Math.atan2(ux, uz);
      // break the west side at the gate
      const runs: [number, number][] = [];
      if (ax === C.x0 && bx === C.x0) {
        const sg = Math.abs(C.gate.z - az);
        runs.push([0, sg - gateHalf], [sg + gateHalf, len]);
      } else runs.push([0, len]);
      for (const [s0, s1] of runs) {
        const mid = (s0 + s1) / 2;
        const mx = ax + ux * mid;
        const mz = az + uz * mid;
        const g = this.g.at(mx, mz);
        for (let s = s0; s <= s1 + 0.01; s += 4) {
          const px = ax + ux * s;
          const pz = az + uz * s;
          const py = this.ground(px, pz);
          g.box(px, py + 1.4, pz, 0.14, 2.8, 0.14, 0x5a6068, { surf: SURFACES.steel });
        }
        const gy = this.ground(mx, mz);
        for (const ry of [0.9, 2.0, 2.7]) g.box(mx, gy + ry, mz, 0.06, 0.06, s1 - s0, ry > 2.5 ? 0x8a8f96 : 0x5a6068, { surf: SURFACES.steel }, yaw);
        // the mesh: a dark see-through look from a tiled window texture would cost a material; a thin grey panel reads as chain-link at a distance
        g.box(mx, gy + 1.45, mz, 0.03, 1.9, s1 - s0, 0x7d848c, { surf: SURFACES.metal }, yaw);
        this.collider(mx, gy + 1.5, mz, 0.4, 3, s1 - s0, yaw);
      }
    }
    // the gate: a guard hut and a barrier arm that lifts when she comes near
    const gx = C.gate.x;
    const gz = C.gate.z;
    this.solid(gx + 4, y + 1.5, gz - gateHalf - 3, 4, 3, 4, 0xd8d0bc, SURFACES.paint);
    this.g.at(gx, gz).box(gx + 4, y + 3.15, gz - gateHalf - 3, 4.6, 0.3, 4.6, OLIVE_DARK, { surf: SURFACES.metal });
    this.g.at(gx, gz).box(gx + 6.05, y + 1.9, gz - gateHalf - 3, 0.05, 1, 2.6, 0x9ab8c8, { surf: SURFACES.glass, glow: 0.5 });
    this.solid(gx, y + 0.55, gz - gateHalf - 0.4, 0.8, 1.1, 0.8, 0xd8412f, SURFACES.paint);
    const arm = new GeoBuilder();
    for (let k = 0; k < 7; k++) arm.box(0, 0, k * 2 + 1, 0.22, 0.22, 2, k % 2 ? 0xf6f2e8 : 0xd8412f, { surf: SURFACES.paint });
    this.barrier = new Mesh(arm.build(), worldMaterial());
    this.barrier.position.set(gx, y + 1.05, gz - gateHalf - 0.4);
    this.root.add(this.barrier);
    // sandbags either side of the gate
    for (const side of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const sz = gz + side * (gateHalf + 2.5 + k * 1.3);
        this.solid(gx - 2.5, y + 0.4, sz, 1.4, 0.8, 1.2, SAND, SURFACES.fabric);
      }
    }
    // watchtowers in the corners
    for (const [tx, tz] of [
      [C.x0 + 6, C.z0 + 6],
      [C.x1 - 6, C.z0 + 6],
      [C.x1 - 6, C.z1 - 6],
      [C.x0 + 6, C.z1 - 6],
    ] as const) {
      const ty = this.ground(tx, tz);
      const g = this.g.at(tx, tz);
      for (const [lx, lz] of [[-1.6, -1.6], [1.6, -1.6], [1.6, 1.6], [-1.6, 1.6]] as const) {
        g.box(tx + lx, ty + 4, tz + lz, 0.3, 8, 0.3, 0x6a5a48, { surf: SURFACES.wood });
        this.collider(tx + lx, ty + 4, tz + lz, 0.3, 8, 0.3);
      }
      this.solid(tx, ty + 8.1, tz, 4.4, 0.25, 4.4, 0x7a6a52, SURFACES.wood);
      for (const [sx, sz, ww, dd] of [[0, 2.15, 4.4, 0.12], [0, -2.15, 4.4, 0.12], [2.15, 0, 0.12, 4.4], [-2.15, 0, 0.12, 4.4]] as const) {
        this.solid(tx + sx, ty + 8.8, tz + sz, ww, 1.1, dd, 0x7a6a52, SURFACES.wood);
      }
      for (const [lx, lz] of [[-2, -2], [2, -2], [2, 2], [-2, 2]] as const) g.box(tx + lx, ty + 10, tz + lz, 0.15, 2.4, 0.15, 0x6a5a48, { surf: SURFACES.wood });
      g.box(tx, ty + 11.3, tz, 5.2, 0.3, 5.2, OLIVE_DARK, { surf: SURFACES.metal, taperX: 0.6, taperZ: 0.6 });
      // a searchlight that glows after dark
      g.box(tx + 1.4, ty + 9.6, tz + 1.4, 0.6, 0.5, 0.8, 0xfff2c8, { surf: SURFACES.plain, glow: 1 });
    }
    // Nissen huts: two rows along the north side, doors facing the parade ground
    for (let k = 0; k < 10; k++) {
      const hx = C.x0 + 34 + (k % 5) * 20;
      const hz = C.z0 + 16 + Math.floor(k / 5) * 26;
      this.nissen(hx, hz, 8, 16);
    }
    // the vehicle shed on the south side: a roof on columns, three bays
    {
      const sx = C.x0 + 70;
      const sz = C.z1 - 14;
      const sw = 42;
      const sd = 14;
      const g = this.g.at(sx, sz);
      for (let k = 0; k <= 3; k++) {
        const px = sx - sw / 2 + (k * sw) / 3;
        for (const pz of [sz - sd / 2, sz + sd / 2]) {
          g.box(px, y + 2.6, pz, 0.5, 5.2, 0.5, 0x6a7078, { surf: SURFACES.steel });
          this.collider(px, y + 2.6, pz, 0.5, 5.2, 0.5);
        }
      }
      this.solid(sx, y + 5.35, sz, sw + 1, 0.3, sd + 1.5, OLIVE_DARK, SURFACES.metal);
      this.solid(sx, y + 2.6, sz + sd / 2 + 0.2, sw, 5.2, 0.3, OLIVE, SURFACES.metal);
    }
    // the parade ground: white lines on the concrete, and the flagpole at its head
    {
      const px = C.parade.x;
      const pz = C.parade.z;
      const g = this.g.at(px, pz);
      const pw = 60;
      const pd = 40;
      for (const [lx, lz, ww, dd] of [[0, -pd / 2, pw, 0.3], [0, pd / 2, pw, 0.3], [-pw / 2, 0, 0.3, pd], [pw / 2, 0, 0.3, pd]] as const) {
        g.box(px + lx, y + 0.04, pz + lz, ww, 0.04, dd, 0xf2f0e8, { surf: SURFACES.plain });
      }
      const fx = px - pw / 2 - 6;
      g.cylinder(fx, y + 0.3, pz, 1.4, 0.6, 12, 0xcfc6b4, 'y', 0xcfc6b4, 1.4, 0, SURFACES.stone);
      g.cylinder(fx, y + 8, pz, 0.12, 16, 8, 0xe8e8e8, 'y', 0xe8e8e8, 0.08, 0, SURFACES.steel);
      this.collider(fx, y + 4, pz, 0.4, 8, 0.4);
      // the camp flag: marmalade with a navy band and a white gull's chevron
      const flag = new GeoBuilder();
      const quad = (u0: number, v0: number, u1: number, v1: number, c: number) => {
        const a = new Vector3(u0, v0, 0);
        const b = new Vector3(u1, v0, 0);
        const cc = new Vector3(u1, v1, 0);
        const d = new Vector3(u0, v1, 0);
        flag.tri(a, b, cc, c, 0, undefined, undefined, SURFACES.fabric);
        flag.tri(a, cc, d, c, 0, undefined, undefined, SURFACES.fabric);
        flag.tri(a, cc, b, c, 0, undefined, undefined, SURFACES.fabric);
        flag.tri(a, d, cc, c, 0, undefined, undefined, SURFACES.fabric);
      };
      quad(0, 0, 3.6, 2.2, 0xd8732a);
      quad(0, 0.85, 3.6, 1.35, 0x1c2b45);
      const chev = (x: number, yy: number) => {
        const a = new Vector3(x, yy, 0.01);
        const b = new Vector3(x + 0.6, yy + 0.35, 0.01);
        const c = new Vector3(x + 1.2, yy, 0.01);
        const d = new Vector3(x + 0.6, yy + 0.15, 0.01);
        for (const [p, q, r] of [[a, b, d], [d, b, c], [a, d, b], [d, c, b]] as const) flag.tri(p, q, r, 0xf6f2e8, 0, undefined, undefined, SURFACES.fabric);
      };
      chev(1.2, 1.5);
      this.flag = new Mesh(flag.build(), worldMaterial());
      this.flag.position.set(fx, y + 13.6, pz);
      this.root.add(this.flag);
    }
    // the radar: a dish turning on a lattice mast
    {
      const rx = C.x1 - 30;
      const rz = C.z0 + 30;
      const g = this.g.at(rx, rz);
      for (const [lx, lz] of [[-1.5, -1.5], [1.5, -1.5], [1.5, 1.5], [-1.5, 1.5]] as const) {
        g.box(rx + lx, y + 6, rz + lz, 0.25, 12, 0.25, 0xc8ccd2, { surf: SURFACES.steel, taperX: 1, taperZ: 1 });
        this.collider(rx + lx, y + 6, rz + lz, 0.3, 12, 0.3);
      }
      for (let k = 2; k < 12; k += 3) g.box(rx, y + k, rz, 3.2, 0.15, 3.2, 0xc8ccd2, { surf: SURFACES.steel });
      const dish = new GeoBuilder();
      dish.box(0, 0.6, 0, 0.5, 1.2, 0.5, 0x8a8f96, { surf: SURFACES.steel });
      dish.box(0, 1.8, 0.6, 6, 2.6, 0.3, 0xe8e8e2, { surf: SURFACES.metal, taperX: 0.8 });
      dish.box(0, 1.8, 1.6, 0.3, 0.3, 2, 0x8a8f96, { surf: SURFACES.steel });
      this.radar = new Mesh(dish.build(), worldMaterial());
      this.radar.position.set(rx, y + 12, rz);
      this.root.add(this.radar);
    }
    // Camp HQ: two storeys of painted block with a row of windows, facing the parade ground
    {
      const hx = C.parade.x;
      const hz = C.z0 + 60;
      const hw = 34;
      const hd = 12;
      const hh = 7.6;
      const g = this.g.at(hx, hz);
      g.box(hx, y + hh / 2, hz, hw, hh, hd, 0xd8d0bc, { surf: SURFACES.paint });
      this.collider(hx, y + hh / 2, hz, hw, hh, hd);
      for (const f of FACES) {
        const span = f.nx !== 0 ? hd : hw;
        for (const [y0, y1] of [[y + 1.2, y + 2.8], [y + 4.6, y + 6.2]] as const) {
          this.facade(g, hx, hz, hw / 2, hd / 2, f, -span / 2 + 1.5, span / 2 - 1.5, y0, y1, Math.max(1, Math.round(span / 2.6)), 1, 0xffffff, 0.75, SURFACES.window);
        }
      }
      g.box(hx, y + hh + 0.25, hz, hw + 0.8, 0.5, hd + 0.8, OLIVE_DARK, { surf: SURFACES.metal });
      g.box(hx, y + 1.3, hz + hd / 2 + 0.1, 3, 2.6, 0.2, 0x3a4a2a, { surf: SURFACES.wood });
      g.box(hx, y + 3.1, hz + hd / 2 + 1.4, 6, 0.25, 2.8, OLIVE_DARK, { surf: SURFACES.metal });
      // a sign over the door: three bands, the camp's colours
      g.box(hx, y + 3.9, hz + hd / 2 + 0.15, 8, 1, 0.12, 0x1c2b45, { surf: SURFACES.plain });
      g.box(hx, y + 3.9, hz + hd / 2 + 0.22, 7.4, 0.25, 0.05, 0xd8732a, { surf: SURFACES.plain, glow: 0.6 });
    }
    // the assault course along the east fence: walls to vault, tyres, a beam and a frame to climb
    {
      const ox = C.x1 - 22;
      const g = this.g.at(ox, C.z0 + 80);
      for (let k = 0; k < 6; k++) {
        const oz = C.z0 + 52 + k * 14;
        const kind = k % 3;
        if (kind === 0) {
          this.solid(ox, y + 0.6, oz, 6, 1.2, 0.5, 0x8a6a4a, SURFACES.wood);
        } else if (kind === 1) {
          for (let t = 0; t < 6; t++) {
            const tx = ox - 2.5 + (t % 3) * 2.5;
            const tz = oz - 1 + Math.floor(t / 3) * 2;
            g.cylinder(tx, y + 0.18, tz, 0.8, 0.36, 10, 0x22252a, 'y', 0x22252a, 0.8, 0, SURFACES.rubber);
          }
        } else {
          this.solid(ox, y + 1.6, oz, 0.3, 3.2, 0.3, 0x6a5a48, SURFACES.wood);
          this.solid(ox + 4, y + 1.6, oz, 0.3, 3.2, 0.3, 0x6a5a48, SURFACES.wood);
          this.solid(ox + 2, y + 3.1, oz, 4.3, 0.25, 0.25, 0x6a5a48, SURFACES.wood);
          this.solid(ox - 4, y + 0.6, oz + 3, 0.3, 0.2, 8, 0x8a6a4a, SURFACES.wood);
        }
      }
    }
    // the firing range: a sand bank with targets, by the south fence
    {
      const rx = C.x1 - 40;
      const rz = C.z1 - 5;
      this.solid(rx, y + 1.4, rz, 30, 2.8, 3, SAND, SURFACES.sand);
      for (let k = 0; k < 6; k++) {
        const tx = rx - 12.5 + k * 5;
        const g = this.g.at(tx, rz);
        g.box(tx, y + 1.3, rz - 2, 0.15, 2.6, 0.15, 0x6a5a48, { surf: SURFACES.wood });
        g.cylinder(tx, y + 2.4, rz - 2.1, 0.75, 0.08, 16, 0xf6f2e8, 'z', 0xf6f2e8, 0.75, 0, SURFACES.paint);
        g.cylinder(tx, y + 2.4, rz - 2.16, 0.45, 0.06, 14, 0xd8412f, 'z', 0xd8412f, 0.45, 0, SURFACES.paint);
        g.cylinder(tx, y + 2.4, rz - 2.2, 0.16, 0.05, 10, 0x1c2b45, 'z', 0x1c2b45, 0.16, 0, SURFACES.paint);
      }
    }
    // a water tower by the huts
    {
      const wx = C.x0 + 20;
      const wz = C.z0 + 70;
      const g = this.g.at(wx, wz);
      for (const [lx, lz] of [[-1.8, -1.8], [1.8, -1.8], [1.8, 1.8], [-1.8, 1.8]] as const) {
        g.box(wx + lx, y + 6, wz + lz, 0.3, 12, 0.3, 0x6a7078, { surf: SURFACES.steel });
        this.collider(wx + lx, y + 6, wz + lz, 0.3, 12, 0.3);
      }
      g.cylinder(wx, y + 14, wz, 3.2, 4.5, 14, 0x8a9a7a, 'y', 0x6a7a5a, 3.2, 0, SURFACES.metal);
      g.cylinder(wx, y + 16.8, wz, 3.4, 1.2, 14, OLIVE_DARK, 'y', OLIVE_DARK, 0.3, 0, SURFACES.metal);
      this.collider(wx, y + 14, wz, 6.4, 4.5, 6.4);
    }
    // fuel tanks and crates by the shed
    for (let k = 0; k < 3; k++) {
      const fx = C.x0 + 112 + k * 7;
      const fz = C.z1 - 12;
      this.g.at(fx, fz).cylinder(fx, y + 1.6, fz, 1.6, 6, 12, 0xa8b098, 'x', 0x8a9078, 1.6, 0, SURFACES.metal);
      this.collider(fx, y + 1.6, fz, 6, 3.2, 3.2);
    }
    for (let k = 0; k < 10; k++) {
      const cx = rng.range(C.x0 + 120, C.x0 + 150);
      const cz = rng.range(C.z1 - 51, C.z1 - 36);
      const s = rng.range(1, 1.6);
      this.solid(cx, y + s / 2, cz, s, s, s, rng.chance(0.5) ? OLIVE : 0x7a6a4a, SURFACES.wood, rng.range(0, Math.PI));
    }
  }

  /** A Nissen hut: a corrugated half-cylinder with end walls and a door. */
  private nissen(cx: number, cz: number, w: number, l: number): void {
    const y = this.ground(cx, cz);
    const g = this.g.at(cx, cz);
    const r = w / 2;
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI;
      const a1 = ((i + 1) / n) * Math.PI;
      const p = (a: number, z: number) => new Vector3(cx + Math.cos(a) * r, y + Math.sin(a) * r, z);
      const A = p(a0, cz - l / 2);
      const B = p(a1, cz - l / 2);
      const C = p(a1, cz + l / 2);
      const D = p(a0, cz + l / 2);
      g.tri(A, B, C, OLIVE, 0, undefined, undefined, SURFACES.metal);
      g.tri(A, C, D, OLIVE, 0, undefined, undefined, SURFACES.metal);
    }
    // end walls (fans), the south one with a door and a lit window
    for (const end of [-1, 1]) {
      const z = cz + (end * l) / 2;
      const c = new Vector3(cx, y, z);
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI;
        const a1 = ((i + 1) / n) * Math.PI;
        const A = new Vector3(cx + Math.cos(a0) * r, y + Math.sin(a0) * r, z);
        const B = new Vector3(cx + Math.cos(a1) * r, y + Math.sin(a1) * r, z);
        if (end > 0) g.tri(c, A, B, 0xc8c0a8, 0, undefined, undefined, SURFACES.paint);
        else g.tri(c, B, A, 0xc8c0a8, 0, undefined, undefined, SURFACES.paint);
      }
    }
    g.box(cx, y + 1.1, cz + l / 2 + 0.05, 1.4, 2.2, 0.1, 0x3a4a2a, { surf: SURFACES.wood });
    g.box(cx + 2, y + 1.7, cz + l / 2 + 0.05, 1, 0.8, 0.1, 0x9ab8c8, { surf: SURFACES.glass, glow: 0.8 });
    this.collider(cx, y + r * 0.45, cz, w * 0.95, r * 0.9, l);
    this.collider(cx, y + r * 0.85, cz, w * 0.6, r * 0.3, l);
    this.lots.push({ x: cx, z: cz, yaw: 0, w, d: l, y0: y, yb: y - 0.5, district: 'camp', street: false, floors: 1, height: r });
  }
}
