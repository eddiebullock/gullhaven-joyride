// Lanes for traffic, built from the road network: every traffic road is cut
// at its junctions into segments, and each segment gives two directed lanes
// (driving on the left). Lanes ending at a junction link to the lanes
// leaving it; dead ends link back to their own reverse.

import type { RoadNetwork } from '../world/roads';
import type { RoadKind } from '../world/layout';

export interface LanePoint {
  x: number;
  y: number;
  z: number;
  /** Unit tangent in the direction of travel. */
  tx: number;
  tz: number;
}

export interface Lane {
  id: number;
  road: number;
  kind: RoadKind;
  /** Cruising speed, m/s. */
  speed: number;
  pts: LanePoint[];
  length: number;
  from: string | null;
  to: string | null;
  next: number[];
  reverse: number;
}

const SPEED: Partial<Record<RoadKind, number>> = { main: 14, street: 10.5, lane: 8 };

/** Kerbside offset from the centre line, as a fraction of the half width. */
const LANE_OFFSET = 0.48;

export class LaneGraph {
  readonly lanes: Lane[] = [];
  private buckets = new Map<number, [number, number][]>();
  private readonly cell = 20;
  private totalLength = 0;

  constructor(net: RoadNetwork) {
    const junctionsByRoad = new Map<number, { i: number; id: string }[]>();
    for (const j of net.junctions) {
      for (const a of j.roads) {
        let l = junctionsByRoad.get(a.road);
        if (!l) junctionsByRoad.set(a.road, (l = []));
        if (!l.some((q) => q.i === a.i)) l.push({ i: a.i, id: j.id });
      }
    }
    for (const r of net.roads) {
      const speed = SPEED[r.def.kind];
      if (!r.def.traffic || speed === undefined || r.def.deckHeight !== undefined) continue;
      const m = r.pts.length;
      const cuts = (junctionsByRoad.get(r.index) ?? []).slice().sort((a, b) => a.i - b.i);
      const stops: { i: number; id: string | null }[] = cuts.map((c) => ({ i: c.i, id: c.id }));
      if (!r.closed) {
        if (!stops.length || stops[0]!.i > 1) stops.unshift({ i: 0, id: null });
        if (stops[stops.length - 1]!.i < m - 2) stops.push({ i: m - 1, id: null });
      }
      if (stops.length < (r.closed ? 1 : 2)) continue;
      const segs = r.closed ? stops.length : stops.length - 1;
      for (let k = 0; k < segs; k++) {
        const a = stops[k]!;
        const b = stops[(k + 1) % stops.length]!;
        const idx: number[] = [];
        let span = b.i - a.i;
        if (span <= 0) span += m;
        for (let s = 0; s <= span; s++) idx.push((a.i + s) % m);
        // drop the samples paved by the junctions at either end
        let lo = 0;
        let hi = idx.length - 1;
        while (lo < hi - 2 && r.pts[idx[lo]!]!.inJunction && a.id) lo++;
        while (hi > lo + 2 && r.pts[idx[hi]!]!.inJunction && b.id) hi--;
        const use = idx.slice(lo, hi + 1);
        if (use.length < 3) continue;
        const off = r.half * LANE_OFFSET;
        const fwd: LanePoint[] = use.map((i) => {
          const p = r.pts[i]!;
          // left of travel is (tz, -tx)
          return { x: p.x + p.tz * off, y: p.y, z: p.z - p.tx * off, tx: p.tx, tz: p.tz };
        });
        const back: LanePoint[] = use
          .slice()
          .reverse()
          .map((i) => {
            const p = r.pts[i]!;
            return { x: p.x - p.tz * off, y: p.y, z: p.z + p.tx * off, tx: -p.tx, tz: -p.tz };
          });
        const f = this.add(r.index, r.def.kind, speed, fwd, a.id, b.id);
        const bk = this.add(r.index, r.def.kind, speed, back, b.id, a.id);
        f.reverse = bk.id;
        bk.reverse = f.id;
      }
    }
    // connections
    const leaving = new Map<string, number[]>();
    for (const l of this.lanes) {
      if (!l.from) continue;
      let arr = leaving.get(l.from);
      if (!arr) leaving.set(l.from, (arr = []));
      arr.push(l.id);
    }
    for (const l of this.lanes) {
      const out = l.to ? (leaving.get(l.to) ?? []) : [];
      const choices = out.filter((id) => id !== l.reverse);
      l.next = choices.length ? choices : [l.reverse];
    }
    for (const l of this.lanes) {
      l.pts.forEach((p, i) => {
        const key = this.key(p.x, p.z);
        let b = this.buckets.get(key);
        if (!b) this.buckets.set(key, (b = []));
        b.push([l.id, i]);
      });
    }
  }

  private add(road: number, kind: RoadKind, speed: number, pts: LanePoint[], from: string | null, to: string | null): Lane {
    let length = 0;
    for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.z - pts[i - 1]!.z);
    const lane: Lane = { id: this.lanes.length, road, kind, speed, pts, length, from, to, next: [], reverse: -1 };
    this.lanes.push(lane);
    this.totalLength += length;
    return lane;
  }

  private key(x: number, z: number): number {
    return (Math.floor(x / this.cell) + 512) * 4096 + (Math.floor(z / this.cell) + 512);
  }

  /** Nearest lane point, preferring lanes heading roughly along `heading` (radians) if given. */
  nearest(x: number, z: number, heading?: number, maxDist = 60): { lane: Lane; i: number; d: number } | null {
    let best: { lane: Lane; i: number; d: number } | null = null;
    let bestScore = Infinity;
    const hx = heading === undefined ? 0 : Math.sin(heading);
    const hz = heading === undefined ? 0 : Math.cos(heading);
    const rings = Math.ceil(maxDist / this.cell);
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    for (let r = 0; r <= rings; r++) {
      for (let ix = cx - r; ix <= cx + r; ix++) {
        for (let iz = cz - r; iz <= cz + r; iz++) {
          if (Math.max(Math.abs(ix - cx), Math.abs(iz - cz)) !== r) continue;
          const b = this.buckets.get((ix + 512) * 4096 + (iz + 512));
          if (!b) continue;
          for (const [id, i] of b) {
            const lane = this.lanes[id]!;
            const p = lane.pts[i]!;
            const d = Math.hypot(p.x - x, p.z - z);
            if (d > maxDist) continue;
            const align = heading === undefined ? 0 : (1 - (p.tx * hx + p.tz * hz)) * 6;
            const score = d + align;
            if (score < bestScore) {
              bestScore = score;
              best = { lane, i, d };
            }
          }
        }
      }
      // a ring past the best distance cannot do better
      if (best && (r - 1) * this.cell > bestScore) break;
    }
    return best;
  }

  /** A random lane point (uniform along length) from a seeded or Math.random source. */
  random(rand: () => number = Math.random): { lane: Lane; i: number } | null {
    if (!this.lanes.length) return null;
    let t = rand() * this.totalLength;
    for (const l of this.lanes) {
      if (t <= l.length) return { lane: l, i: Math.min(l.pts.length - 1, Math.floor((t / l.length) * l.pts.length)) };
      t -= l.length;
    }
    const l = this.lanes[this.lanes.length - 1]!;
    return { lane: l, i: 0 };
  }

  /** Points between two radii of (x, z): candidates for spawning. */
  ring(x: number, z: number, rMin: number, rMax: number, tries: number, rand: () => number = Math.random): { lane: Lane; i: number }[] {
    const out: { lane: Lane; i: number }[] = [];
    for (let k = 0; k < tries; k++) {
      const a = rand() * Math.PI * 2;
      const r = rMin + rand() * (rMax - rMin);
      const n = this.nearest(x + Math.cos(a) * r, z + Math.sin(a) * r, undefined, 30);
      if (!n) continue;
      const p = n.lane.pts[n.i]!;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d >= rMin && d <= rMax) out.push({ lane: n.lane, i: n.i });
    }
    return out;
  }
}
