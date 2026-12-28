// The road network: smooth curves through the layout's nodes, height
// profiles that agree at every junction and crossing, terrain flattening,
// and the visible asphalt, markings, kerbs and pavements (with physics).

import { Box3, CatmullRomCurve3, Group, Vector3, type Mesh } from 'three';
import { PALETTE } from '../config/palette';
import { GROUPS, RAPIER, type Physics } from '../core/physics';
import type { Pose } from '../core/types';
import { ChunkBuilder, GeoBuilder, SURFACES, type Surface } from './geo';
import { districtAt, HIGHWATER_X, NODES, ROADS, type DistrictId, type RoadDef } from './layout';
import { decalMaterial, worldMaterial } from './materials';
import type { Flattener, Terrain } from './terrain';

const STEP = 2;
const KERB_H = 0.12;
const LIFT = 0.035;

export interface RoadSample {
  x: number;
  z: number;
  y: number;
  /** Unit tangent. */
  tx: number;
  tz: number;
  s: number;
  district: DistrictId;
  /** Inside a junction disc (no ribbon, no markings). */
  inJunction: boolean;
  /** On a bridge, clear of the land under it (world/bridges builds its deck). */
  span?: boolean;
}

export interface Road {
  def: RoadDef;
  index: number;
  half: number;
  pts: RoadSample[];
  closed: boolean;
  length: number;
  /** Node id -> sample index. */
  nodes: Map<string, number>;
  maxGrade: number;
  pavement: number;
}

/** A strip of pavement people can walk along: points down its middle. */
export interface Walkway {
  road: number;
  side: number;
  /** Points down the middle; (ox, oz) points away from the road. */
  pts: { x: number; y: number; z: number; ox: number; oz: number }[];
  /** Pavement width. */
  width: number;
  district: DistrictId;
}

export interface Junction {
  id: string;
  x: number;
  z: number;
  y: number;
  /** Furthest corner from the centre, for quick rejection. */
  radius: number;
  /** Convex outline (x, z), counter-clockwise seen from above. */
  poly: [number, number][];
  roads: { road: number; i: number }[];
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const TOWN: Record<DistrictId, boolean> = { front: true, market: true, steps: true, docks: false, head: false, downs: false, city: true, camp: false, zoo: true };

interface SegHit {
  road: Road;
  i: number;
  d: number;
  t: number;
  side: number;
}

/** Road meshes are built in square tiles this wide (DECISIONS 106). */
const ROAD_TILE = 360;

export class RoadNetwork implements Flattener {
  readonly roads: Road[] = [];
  readonly junctions: Junction[] = [];
  /** Filled in by buildMeshes. */
  readonly walkways: Walkway[] = [];
  private buckets = new Map<number, number[]>();
  private bucketSize = 16;
  private reach = 30;

  constructor(private base: (x: number, z: number) => number) {
    for (const def of ROADS) this.roads.push(this.buildRoad(def, this.roads.length));
    this.index();
    this.profiles();
  }

  private buildRoad(def: RoadDef, index: number): Road {
    const ctrl: Vector3[] = [];
    const ids: (string | null)[] = [];
    let closed = false;
    def.path.forEach((p, k) => {
      if (typeof p === 'string') {
        if (k === def.path.length - 1 && p === def.path[0]) {
          closed = true;
          return;
        }
        const n = NODES[p];
        if (!n) throw new Error(`unknown road node ${p}`);
        ctrl.push(new Vector3(n[0], 0, n[1]));
        ids.push(p);
      } else {
        ctrl.push(new Vector3(p[0], 0, p[1]));
        ids.push(null);
      }
    });
    const curve = new CatmullRomCurve3(ctrl, closed, 'centripetal', 0.5);
    const len = curve.getLength();
    const n = Math.max(2, Math.round(len / STEP));
    const raw = curve.getSpacedPoints(n);
    if (closed) raw.pop();
    const pts: RoadSample[] = raw.map((p, i) => ({
      x: p.x,
      z: p.z,
      y: 0,
      tx: 0,
      tz: 1,
      s: (i * len) / n,
      district: districtAt(p.x, p.z),
      inJunction: false,
    }));
    const m = pts.length;
    for (let i = 0; i < m; i++) {
      const a = pts[closed ? (i - 1 + m) % m : Math.max(0, i - 1)]!;
      const b = pts[closed ? (i + 1) % m : Math.min(m - 1, i + 1)]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const l = Math.hypot(dx, dz) || 1;
      pts[i]!.tx = dx / l;
      pts[i]!.tz = dz / l;
    }
    const nodes = new Map<string, number>();
    ids.forEach((id, k) => {
      if (!id) return;
      const c = ctrl[k]!;
      let best = 0;
      let bd = Infinity;
      for (let i = 0; i < m; i++) {
        const d = (pts[i]!.x - c.x) ** 2 + (pts[i]!.z - c.z) ** 2;
        if (d < bd) {
          bd = d;
          best = i;
        }
      }
      nodes.set(id, best);
    });
    const maxGrade = def.kind === 'main' ? 0.12 : def.kind === 'lane' ? 0.2 : 0.16;
    const pavement = def.kind === 'main' || def.kind === 'street' ? 3.2 : def.kind === 'lane' ? 1.8 : 0;
    return { def, index, half: def.width / 2, pts, closed, length: len, nodes, maxGrade, pavement };
  }

  private key(cx: number, cz: number): number {
    return (cx + 1000) * 4096 + (cz + 1000);
  }

  private index(): void {
    const B = this.bucketSize;
    for (const r of this.roads) {
      const m = r.pts.length;
      const segs = r.closed ? m : m - 1;
      const pad = r.half + r.pavement + this.reach;
      for (let i = 0; i < segs; i++) {
        const a = r.pts[i]!;
        const b = r.pts[(i + 1) % m]!;
        const x0 = Math.floor((Math.min(a.x, b.x) - pad) / B);
        const x1 = Math.floor((Math.max(a.x, b.x) + pad) / B);
        const z0 = Math.floor((Math.min(a.z, b.z) - pad) / B);
        const z1 = Math.floor((Math.max(a.z, b.z) + pad) / B);
        for (let cx = x0; cx <= x1; cx++) {
          for (let cz = z0; cz <= z1; cz++) {
            const k = this.key(cx, cz);
            let list = this.buckets.get(k);
            if (!list) this.buckets.set(k, (list = []));
            list.push(r.index * 65536 + i);
          }
        }
      }
    }
  }

  /** Nearest point on each road near (x, z); calls back once per road with its closest segment. */
  private eachNear(x: number, z: number, cb: (h: SegHit) => void): void {
    const list = this.buckets.get(this.key(Math.floor(x / this.bucketSize), Math.floor(z / this.bucketSize)));
    if (!list) return;
    const best = new Map<number, SegHit>();
    for (const code of list) {
      const r = this.roads[code >> 16]!;
      const i = code & 0xffff;
      const a = r.pts[i]!;
      const b = r.pts[(i + 1) % r.pts.length]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / l2));
      const px = a.x + dx * t - x;
      const pz = a.z + dz * t - z;
      const d = Math.hypot(px, pz);
      const prev = best.get(r.index);
      if (!prev || d < prev.d) {
        // side: + is to the right of travel direction
        const side = Math.sign(dx * (z - a.z) - dz * (x - a.x)) || 1;
        best.set(r.index, { road: r, i, d, t, side: -side });
      }
    }
    best.forEach(cb);
  }

  private heightOn(r: Road, i: number, t: number): number {
    const a = r.pts[i]!;
    const b = r.pts[(i + 1) % r.pts.length]!;
    return a.y + (b.y - a.y) * t;
  }

  private profiles(): void {
    // 1. Raw heights from the land, smoothed along each road.
    for (const r of this.roads) {
      const m = r.pts.length;
      let y = r.pts.map((p) => this.base(p.x, p.z));
      if (r.def.bridge) {
        // one even line from end to end with a gentle rise in the middle; the
        // land at either end is brought to it, the water and cliffs are spanned
        const y0 = y[0]!;
        const y1 = y[m - 1]!;
        y = r.pts.map((p) => {
          const t = p.s / r.length;
          return y0 + (y1 - y0) * t + (r.def.arch ?? 2.2) * Math.sin(Math.PI * t);
        });
      }
      for (let pass = 0; pass < 3; pass++) {
        const next = new Array<number>(m);
        for (let i = 0; i < m; i++) {
          let s = 0;
          let c = 0;
          for (let k = -8; k <= 8; k++) {
            let j = i + k;
            if (r.closed) j = (j + m) % m;
            else if (j < 0 || j >= m) continue;
            s += y[j]!;
            c++;
          }
          next[i] = s / c;
        }
        y = next;
      }
      r.pts.forEach((p, i) => (p.y = y[i]!));
    }
    // 2. Pins: shared nodes and unmarked crossings get one agreed height.
    const pins = new Map<string, { y: number; at: { road: number; i: number }[]; x: number; z: number }>();
    for (const r of this.roads) {
      r.nodes.forEach((i, id) => {
        let p = pins.get(id);
        const s = r.pts[i]!;
        if (!p) pins.set(id, (p = { y: 0, at: [], x: NODES[id]![0], z: NODES[id]![1] }));
        p.at.push({ road: r.index, i });
        p.y += s.y;
      });
    }
    this.findCrossings(pins);
    pins.forEach((p) => (p.y /= p.at.length));
    // 3. Correct each road to pass through its pins, then limit the grade.
    for (const r of this.roads) {
      const m = r.pts.length;
      const mine: { i: number; dy: number; y: number }[] = [];
      pins.forEach((p) => {
        for (const a of p.at) if (a.road === r.index) mine.push({ i: a.i, dy: p.y - r.pts[a.i]!.y, y: p.y });
      });
      mine.sort((a, b) => a.i - b.i);
      const fixed = new Map<number, number>();
      for (const q of mine) fixed.set(q.i, q.y);
      if (mine.length) {
        for (let i = 0; i < m; i++) {
          let prev = mine[mine.length - 1]!;
          let next = mine[0]!;
          for (const q of mine) {
            if (q.i <= i) prev = q;
            if (q.i >= i) {
              next = q;
              break;
            }
          }
          let dy: number;
          if (!r.closed && (i <= mine[0]!.i || i >= mine[mine.length - 1]!.i)) {
            dy = i <= mine[0]!.i ? mine[0]!.dy : mine[mine.length - 1]!.dy;
          } else {
            let span = next.i - prev.i;
            let off = i - prev.i;
            if (span <= 0) span += m;
            if (off < 0) off += m;
            dy = span === 0 ? prev.dy : prev.dy + ((next.dy - prev.dy) * off) / span;
          }
          r.pts[i]!.y += dy;
        }
      }
      const g = r.maxGrade * STEP;
      for (let pass = 0; pass < 2; pass++) {
        const order = pass === 0 ? [...Array(m).keys()] : [...Array(m).keys()].reverse();
        let last: number | null = null;
        for (const i of order) {
          const p = r.pts[i]!;
          const f = fixed.get(i);
          if (f !== undefined) p.y = f;
          else if (last !== null) p.y = Math.min(last + g, Math.max(last - g, p.y));
          last = p.y;
        }
      }
      if (r.def.deckHeight !== undefined) {
        const y0 = r.pts[0]!.y;
        const deck = Math.max(r.def.deckHeight, y0);
        for (const p of r.pts) p.y = y0 + (deck - y0) * smoothstep(12, 32, p.s);
      }
      if (r.def.bridge) for (const p of r.pts) p.span = p.y - this.base(p.x, p.z) > 1.2;
    }
    // 4. Junctions: the outline joins each road's edges where it leaves the
    // others' carriageways; samples inside are paved by the junction itself.
    pins.forEach((p, id) => {
      if (p.at.length < 2) return;
      const corners: [number, number][] = [];
      for (const a of p.at) {
        const r = this.roads[a.road]!;
        const m = r.pts.length;
        let other = 0;
        for (const b of p.at) if (b.road !== a.road) other = Math.max(other, this.roads[b.road]!.half);
        const R = (other || r.half) + 1.2;
        for (const dir of [-1, 1]) {
          let found = -1;
          for (let k = 0; k < 80; k++) {
            let j = a.i + dir * k;
            if (r.closed) j = (j + m) % m;
            else if (j < 0 || j >= m) break;
            const s = r.pts[j]!;
            if (Math.hypot(s.x - p.x, s.z - p.z) >= R) {
              found = j;
              break;
            }
            s.inJunction = true;
          }
          if (found < 0) continue;
          const s = r.pts[found]!;
          corners.push([s.x - s.tz * r.half, s.z + s.tx * r.half], [s.x + s.tz * r.half, s.z - s.tx * r.half]);
        }
      }
      if (corners.length < 3) return;
      const poly = convexHull(corners);
      let radius = 0;
      for (const [x, z] of poly) radius = Math.max(radius, Math.hypot(x - p.x, z - p.z));
      this.junctions.push({ id, x: p.x, z: p.z, y: p.y, radius, poly, roads: p.at });
    });
  }

  private findCrossings(pins: Map<string, { y: number; at: { road: number; i: number }[]; x: number; z: number }>): void {
    const roads = this.roads;
    for (let ai = 0; ai < roads.length; ai++) {
      for (let bi = ai + 1; bi < roads.length; bi++) {
        const A = roads[ai]!;
        const B = roads[bi]!;
        const shared = [...A.nodes.keys()].filter((k) => B.nodes.has(k)).map((k) => NODES[k]!);
        const segA = A.closed ? A.pts.length : A.pts.length - 1;
        const segB = B.closed ? B.pts.length : B.pts.length - 1;
        for (let i = 0; i < segA; i++) {
          const a0 = A.pts[i]!;
          const a1 = A.pts[(i + 1) % A.pts.length]!;
          for (let j = 0; j < segB; j++) {
            const b0 = B.pts[j]!;
            const b1 = B.pts[(j + 1) % B.pts.length]!;
            const d1x = a1.x - a0.x;
            const d1z = a1.z - a0.z;
            const d2x = b1.x - b0.x;
            const d2z = b1.z - b0.z;
            const den = d1x * d2z - d1z * d2x;
            if (Math.abs(den) < 1e-9) continue;
            const t = ((b0.x - a0.x) * d2z - (b0.z - a0.z) * d2x) / den;
            const u = ((b0.x - a0.x) * d1z - (b0.z - a0.z) * d1x) / den;
            if (t < 0 || t > 1 || u < 0 || u > 1) continue;
            const x = a0.x + d1x * t;
            const z = a0.z + d1z * t;
            if (shared.some((n) => Math.hypot(n[0] - x, n[1] - z) < 14)) continue;
            const ia = t < 0.5 ? i : (i + 1) % A.pts.length;
            const ib = u < 0.5 ? j : (j + 1) % B.pts.length;
            pins.set(`x${ai}-${bi}-${i}`, {
              y: A.pts[ia]!.y + B.pts[ib]!.y,
              at: [
                { road: ai, i: ia },
                { road: bi, i: ib },
              ],
              x,
              z,
            });
          }
        }
      }
    }
  }

  // ---- Flattener -------------------------------------------------------------

  flatten(x: number, z: number, out: { h: number; w: number; paved: number }): void {
    out.w = 0;
    out.h = 0;
    out.paved = 0;
    let bestScore = Infinity;
    let baseH: number | null = null;
    this.eachNear(x, z, (hit) => {
      const r = hit.road;
      const s = r.pts[hit.i]!;
      if ((r.def.deckHeight !== undefined && s.s > 10) || s.span) return;
      const hp = this.heightOn(r, hit.i, hit.t);
      const core = r.half + Math.max(r.pavement, 1.5);
      if (hit.d > core + this.reach) return;
      if (baseH === null) baseH = this.base(x, z);
      const blend = Math.min(16, 4 + Math.abs(baseH - hp) * 1.3);
      const w = hit.d <= core ? 1 : 1 - smoothstep(core, core + blend, hit.d);
      const score = hit.d - core - w * 100;
      if (w > 0 && score < bestScore) {
        bestScore = score;
        out.w = w;
        out.h = hp;
        out.paved = TOWN[s.district] || r.def.kind === 'plaza' ? 1 - smoothstep(core, core + 2, hit.d) : 0;
      }
    });
  }

  /** Distance to the nearest carriageway edge (negative inside a road). */
  clearance(x: number, z: number, ignore = -1): number {
    let best = Infinity;
    this.eachNear(x, z, (hit) => {
      if (hit.road.index === ignore) return;
      best = Math.min(best, hit.d - hit.road.half);
    });
    for (const j of this.junctions) {
      if (Math.hypot(x - j.x, z - j.z) - j.radius > best) continue;
      best = Math.min(best, polyDistance(j.poly, x, z));
    }
    return best;
  }

  /** Clearance from roads including their pavements; `town`: as the town's houses see them (see RoadDef.afterTown). */
  lotClearance(x: number, z: number, town = false): number {
    let best = Infinity;
    this.eachNear(x, z, (hit) => {
      if (town && hit.road.def.afterTown) return;
      best = Math.min(best, hit.d - hit.road.half - hit.road.pavement);
    });
    return best;
  }

  /** Nearest pose on a carriageway, in the left-hand lane. */
  nearestPose(x: number, z: number, heading?: number, town = false): Pose | null {
    let best: SegHit | null = null;
    let radius = 0;
    // widen the search if nothing is close
    for (const step of [0, 1, 2, 4, 8, 16]) {
      radius = step * this.bucketSize;
      const offsets = step === 0 ? [[0, 0]] : ringOffsets(radius, this.bucketSize);
      for (const [ox, oz] of offsets) {
        this.eachNear(x + ox!, z + oz!, (hit) => {
          if (hit.road.def.kind === 'pier' || hit.road.def.kind === 'plaza') return;
          if (town && hit.road.def.afterTown) return;
          const a = hit.road.pts[hit.i]!;
          const b = hit.road.pts[(hit.i + 1) % hit.road.pts.length]!;
          const px = a.x + (b.x - a.x) * hit.t;
          const pz = a.z + (b.z - a.z) * hit.t;
          const d = Math.hypot(px - x, pz - z);
          if (!best || d < best.d) best = { ...hit, d };
        });
      }
      if (best) break;
    }
    if (!best) return null;
    const hit = best as SegHit;
    const r = hit.road;
    const a = r.pts[hit.i]!;
    const b = r.pts[(hit.i + 1) % r.pts.length]!;
    let tx = a.tx;
    let tz = a.tz;
    // Face the way the player was going, if given.
    if (heading !== undefined && Math.sin(heading) * tx + Math.cos(heading) * tz < 0) {
      tx = -tx;
      tz = -tz;
    }
    const px = a.x + (b.x - a.x) * hit.t;
    const pz = a.z + (b.z - a.z) * hit.t;
    // drive on the left: lane centre is to the left of travel
    const lane = r.half > 4 ? r.half * 0.5 : 0;
    const lx = tz;
    const lz = -tx;
    return {
      x: px + lx * lane,
      y: a.y + (b.y - a.y) * hit.t,
      z: pz + lz * lane,
      yaw: Math.atan2(tx, tz),
    };
  }

  // ---- Visuals and kerbs -----------------------------------------------------

  buildMeshes(terrain: Terrain, physics: Physics): Group {
    const root = new Group();
    // big tiles: roads are cheap in triangles but were one draw call per 180 m tile, twice.
    // Highwater's dense grid gets small ones, so from the old town it can sit out past the fog.
    const fine = { x: HIGHWATER_X - 40, size: 240 };
    const deck = new ChunkBuilder(ROAD_TILE, fine);
    const solid = new ChunkBuilder(ROAD_TILE, fine);
    const ground = (x: number, z: number) => terrain.heightAt(x, z);
    const kerbBody = physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    for (const r of this.roads) {
      if (r.def.kind === 'pier') continue;
      const surf: Surface =
        r.def.kind === 'plaza' ? SURFACES.cobble : r.def.kind === 'yard' ? SURFACES.concrete : SURFACES.asphalt;
      const color = r.def.kind === 'plaza' ? PALETTE.cobble : PALETTE.asphalt;
      for (const run of runs(r, (s) => !s.inJunction)) this.ribbon(deck, r, run, -r.half, r.half, LIFT, surf, color, ground);
      if (r.def.kind === 'plaza' || r.def.kind === 'yard') continue;
      this.markings(deck, r, ground);
      if (r.pavement > 0) this.pavements(deck, solid, r, ground, physics, kerbBody);
    }
    for (const j of this.junctions) {
      const g = deck.at(j.x, j.z);
      let cx = 0;
      let cz = 0;
      for (const [x, z] of j.poly) {
        cx += x;
        cz += z;
      }
      cx /= j.poly.length;
      cz /= j.poly.length;
      const lift = LIFT + 0.004;
      const c = new Vector3(cx, ground(cx, cz) + lift, cz);
      const n = j.poly.length;
      for (let k = 0; k < n; k++) {
        const [ax, az] = j.poly[k]!;
        const [bx, bz] = j.poly[(k + 1) % n]!;
        // subdivide long edges so the patch follows the ground
        const parts = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 3));
        for (let q = 0; q < parts; q++) {
          const t0 = q / parts;
          const t1 = (q + 1) / parts;
          const p0x = ax + (bx - ax) * t0;
          const p0z = az + (bz - az) * t0;
          const p1x = ax + (bx - ax) * t1;
          const p1z = az + (bz - az) * t1;
          g.tri(
            c,
            new Vector3(p1x, ground(p1x, p1z) + lift, p1z),
            new Vector3(p0x, ground(p0x, p0z) + lift, p0z),
            PALETTE.asphalt,
            0,
            undefined,
            undefined,
            SURFACES.asphalt,
          );
        }
      }
    }
    for (const m of [...deck.meshes(decalMaterial()), ...solid.meshes(worldMaterial())]) {
      m.receiveShadow = true;
      root.add(m);
      m.geometry.computeBoundingBox();
      this.tiles.push({ mesh: m, box: m.geometry.boundingBox ?? new Box3() });
    }
    return root;
  }

  /** The tiles drawn, with their ground rectangles. */
  private tiles: { mesh: Mesh; box: Box3 }[] = [];
  private cullAt = { x: 1e9, z: 1e9, d: 0 };

  /**
   * Leave out the tiles wholly past `beyond` metres from the camera: flat on the
   * ground there, the fog has already made them the colour of the sky.
   */
  cullFar(x: number, z: number, beyond: number): void {
    if (Math.hypot(x - this.cullAt.x, z - this.cullAt.z) < 8 && beyond === this.cullAt.d) return;
    this.cullAt = { x, z, d: beyond };
    for (const t of this.tiles) {
      const b = t.box;
      const d = Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z));
      t.mesh.visible = t.mesh.visible ? d < beyond + 10 : d < beyond;
    }
  }

  private ribbon(
    cb: ChunkBuilder,
    r: Road,
    run: number[],
    o0: number,
    o1: number,
    lift: number,
    surf: Surface,
    color: number,
    ground: (x: number, z: number) => number,
  ): void {
    if (run.length < 2) return;
    const cols = Math.max(1, Math.ceil((o1 - o0) / 3));
    const inv = 1 / surf.scale;
    for (let k = 0; k + 1 < run.length; k++) {
      const a = r.pts[run[k]!]!;
      const b = r.pts[run[k + 1]!]!;
      const g = cb.at(a.x, a.z);
      for (let c = 0; c < cols; c++) {
        const u0 = o0 + ((o1 - o0) * c) / cols;
        const u1 = o0 + ((o1 - o0) * (c + 1)) / cols;
        const P = (s: RoadSample, u: number) => {
          // right of travel is (tz, -tx) negated: left = (tz, -tx)
          const x = s.x - s.tz * u;
          const z = s.z + s.tx * u;
          // a bridge lies on its own deck (the land at its ends is flattened to it)
          return new Vector3(x, (r.def.bridge ? s.y : ground(x, z)) + lift, z);
        };
        const a0 = P(a, u0);
        const a1 = P(a, u1);
        const b0 = P(b, u0);
        const b1 = P(b, u1);
        const uv = (u: number, s: number) => [u * inv, s * inv];
        g.tri(a0, b1, b0, color, 0, [...uv(u0, a.s), ...uv(u1, b.s), ...uv(u0, b.s)], undefined, surf);
        g.tri(a0, a1, b1, color, 0, [...uv(u0, a.s), ...uv(u1, a.s), ...uv(u1, b.s)], undefined, surf);
      }
    }
  }

  private markings(cb: ChunkBuilder, r: Road, ground: (x: number, z: number) => number): void {
    const paint = SURFACES.gloss;
    const line = (u: number, w: number, dash: number, gap: number, color: number) => {
      const keep = (s: RoadSample) => !s.inJunction && (dash === 0 || s.s % (dash + gap) < dash);
      for (const run of runs(r, keep)) this.ribbon(cb, r, run, u - w / 2, u + w / 2, LIFT + 0.012, paint, color, ground);
    };
    if (r.def.kind === 'main') {
      line(0, 0.16, 3, 5, PALETTE.roadLine);
      line(-r.half + 0.55, 0.14, 0, 0, PALETTE.roadLine);
      line(r.half - 0.55, 0.14, 0, 0, PALETTE.roadLine);
    } else if (r.def.kind === 'street') {
      line(0, 0.14, 2, 4, PALETTE.roadLine);
      // double yellow lines: no parking near the kerb on one side
      line(r.half - 0.35, 0.09, 0, 0, PALETTE.roadLineYellow);
      line(r.half - 0.55, 0.09, 0, 0, PALETTE.roadLineYellow);
    }
  }

  private pavements(
    deck: ChunkBuilder,
    solid: ChunkBuilder,
    r: Road,
    ground: (x: number, z: number) => number,
    physics: Physics,
    body: RAPIER.RigidBody,
  ): void {
    for (const side of [-1, 1]) {
      const inner = r.half;
      const outer = r.half + r.pavement;
      const keep = (s: RoadSample) => {
        if (!TOWN[s.district]) return false;
        for (const u of [inner + 0.3, (inner + outer) / 2, outer - 0.2]) {
          const x = s.x - s.tz * u * side;
          const z = s.z + s.tx * u * side;
          if (this.clearance(x, z, r.index) < 0.4) return false;
          if (ground(x, z) < 0.6) return false;
        }
        return true;
      };
      for (const run of runs(r, keep)) {
        if (run.length < 3) continue;
        const mid = (inner + outer) / 2;
        this.walkways.push({
          road: r.index,
          side,
          pts: run.map((i) => {
            const q = r.pts[i]!;
            return { x: q.x - q.tz * mid * side, y: q.y + KERB_H, z: q.z + q.tx * mid * side, ox: -q.tz * side, oz: q.tx * side };
          }),
          width: outer - inner,
          district: r.pts[run[Math.floor(run.length / 2)]!]!.district,
        });
        const verts: number[] = [];
        const idx: number[] = [];
        const top = (s: RoadSample, u: number) => {
          const x = s.x - s.tz * u * side;
          const z = s.z + s.tx * u * side;
          return new Vector3(x, s.y + KERB_H, z);
        };
        const low = (s: RoadSample, u: number) => {
          const x = s.x - s.tz * u * side;
          const z = s.z + s.tx * u * side;
          return new Vector3(x, Math.min(s.y, ground(x, z)) + LIFT - 0.05, z);
        };
        for (let k = 0; k + 1 < run.length; k++) {
          const a = r.pts[run[k]!]!;
          const b = r.pts[run[k + 1]!]!;
          const g = deck.at(a.x, a.z);
          const sg = solid.at(a.x, a.z);
          const flip = side > 0;
          const t = (p: Vector3, q: Vector3, w: Vector3, color: number, s: Surface, gg: GeoBuilder) =>
            flip ? gg.tri(p, q, w, color, 0, undefined, undefined, s) : gg.tri(p, w, q, color, 0, undefined, undefined, s);
          // pavement top
          const ai = top(a, inner + 0.25);
          const ao = top(a, outer);
          const bi = top(b, inner + 0.25);
          const bo = top(b, outer);
          t(ai, bo, bi, PALETTE.pavement, SURFACES.pavement, g);
          t(ai, ao, bo, PALETTE.pavement, SURFACES.pavement, g);
          // kerb stone: top and face
          const ak = top(a, inner);
          const bk = top(b, inner);
          t(ak, bi, bk, PALETTE.kerb, SURFACES.stone, sg);
          t(ak, ai, bi, PALETTE.kerb, SURFACES.stone, sg);
          const al = low(a, inner);
          const bl = low(b, inner);
          t(al, bk, bl, PALETTE.kerb, SURFACES.stone, sg);
          t(al, ak, bk, PALETTE.kerb, SURFACES.stone, sg);
          // outer skirt down to the ground (hides gaps on slopes)
          const aol = low(a, outer);
          const bol = low(b, outer);
          t(ao, bol, bo, PALETTE.kerb, SURFACES.stone, sg);
          t(ao, aol, bol, PALETTE.kerb, SURFACES.stone, sg);
        }
        // physics: a strip of quads, kerb face and top
        for (const i of run) {
          const s = r.pts[i]!;
          const p0 = low(s, inner);
          const p1 = top(s, inner);
          const p2 = top(s, outer);
          verts.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
        }
        for (let k = 0; k + 1 < run.length; k++) {
          const a = k * 3;
          const b = (k + 1) * 3;
          idx.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
        }
        physics.world.createCollider(
          RAPIER.ColliderDesc.trimesh(new Float32Array(verts), new Uint32Array(idx), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
            .setFriction(0.9)
            .setCollisionGroups(GROUPS.static),
          body,
        );
      }
    }
  }
}

/** Andrew's monotone chain; returns the hull counter-clockwise seen from above (x right, z down). */
function convexHull(pts: [number, number][]): [number, number][] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: [number, number][] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, q) <= 0) upper.pop();
    upper.push(q);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

/** Signed distance to a convex polygon: negative inside. */
function polyDistance(poly: [number, number][], x: number, z: number): number {
  let inside = true;
  let best = Infinity;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const [ax, az] = poly[i]!;
    const [bx, bz] = poly[(i + 1) % n]!;
    const dx = bx - ax;
    const dz = bz - az;
    if (dx * (z - az) - dz * (x - ax) < 0) inside = false;
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / l2));
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return inside ? -best : best;
}

/** Consecutive sample indices that pass `keep`. Closed roads wrap. */
function runs(r: Road, keep: (s: RoadSample) => boolean): number[][] {
  const out: number[][] = [];
  let cur: number[] = [];
  const m = r.pts.length;
  for (let i = 0; i < m; i++) {
    if (keep(r.pts[i]!)) cur.push(i);
    else if (cur.length) {
      out.push(cur);
      cur = [];
    }
  }
  if (cur.length) {
    if (r.closed && out.length && out[0]![0] === 0) out[0] = [...cur, ...out[0]!];
    else if (r.closed && cur.length === m) {
      cur.push(0);
      out.push(cur);
    } else out.push(cur);
  }
  return out;
}

function ringOffsets(radius: number, step: number): number[][] {
  const out: number[][] = [];
  for (let x = -radius; x <= radius; x += step) {
    out.push([x, -radius], [x, radius]);
  }
  for (let z = -radius + step; z < radius; z += step) {
    out.push([-radius, z], [radius, z]);
  }
  return out;
}

