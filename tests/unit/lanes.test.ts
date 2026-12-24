// Traffic lanes: every lane leads somewhere, lanes join up end to start, and
// a car can get from any lane to any other.

import { beforeAll, describe, expect, it } from 'vitest';
import { LaneGraph } from '../../src/ai/lanes';
import { RoadNetwork } from '../../src/world/roads';
import { baseHeight } from '../../src/world/terrain';

let graph: LaneGraph;

beforeAll(() => {
  graph = new LaneGraph(new RoadNetwork(baseHeight));
});

describe('lane graph', () => {
  it('has lanes in both directions', () => {
    expect(graph.lanes.length).toBeGreaterThan(20);
    for (const l of graph.lanes) {
      expect(l.reverse).toBeGreaterThanOrEqual(0);
      expect(graph.lanes[l.reverse]!.reverse).toBe(l.id);
      expect(l.pts.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('keeps to the left of the centre line', () => {
    for (const l of graph.lanes) {
      const r = graph.lanes[l.reverse]!;
      const a = l.pts[Math.floor(l.pts.length / 2)]!;
      // the reverse lane's nearest point should lie to the right of travel
      let best = r.pts[0]!;
      for (const p of r.pts) if (Math.hypot(p.x - a.x, p.z - a.z) < Math.hypot(best.x - a.x, best.z - a.z)) best = p;
      // right of travel = (-tz, tx)
      const side = (best.x - a.x) * -a.tz + (best.z - a.z) * a.tx;
      expect(side, `lane ${l.id}`).toBeGreaterThan(0.5);
    }
  });

  it('joins each lane to its successors without big gaps', () => {
    for (const l of graph.lanes) {
      expect(l.next.length, `lane ${l.id}`).toBeGreaterThan(0);
      const end = l.pts[l.pts.length - 1]!;
      for (const n of l.next) {
        const s = graph.lanes[n]!.pts[0]!;
        expect(Math.hypot(s.x - end.x, s.z - end.z), `lane ${l.id} -> ${n}`).toBeLessThan(40);
      }
    }
  });

  it('is strongly connected', () => {
    const reach = (start: number, rev: boolean) => {
      const seen = new Set([start]);
      const stack = [start];
      const into = new Map<number, number[]>();
      if (rev) for (const l of graph.lanes) for (const n of l.next) (into.get(n) ?? into.set(n, []).get(n)!).push(l.id);
      while (stack.length) {
        const id = stack.pop()!;
        for (const n of rev ? (into.get(id) ?? []) : graph.lanes[id]!.next) {
          if (!seen.has(n)) {
            seen.add(n);
            stack.push(n);
          }
        }
      }
      return seen.size;
    };
    expect(reach(0, false)).toBe(graph.lanes.length);
    expect(reach(0, true)).toBe(graph.lanes.length);
  });

  it('finds the nearest lane heading the right way', () => {
    const l = graph.lanes[0]!;
    const p = l.pts[Math.floor(l.pts.length / 2)]!;
    const n = graph.nearest(p.x, p.z, Math.atan2(p.tx, p.tz));
    expect(n).not.toBeNull();
    expect(n!.lane.id).toBe(l.id);
  });
});
