// The city's ground truth: roads agree at junctions, grades are drivable,
// the physics heightfield matches the visible terrain, and resets land on a road.

import { beforeAll, describe, expect, it } from 'vitest';
import { DROP_TARGET, resolveChallenges, skyCourses } from '../../src/challenges/challenges';
import type { WorldLike } from '../../src/core/types';
import { initPhysics, Physics } from '../../src/core/physics';
import { AIRFIELD, CAMP, GULL_PARK, LANDMARKS, MAP, NODES } from '../../src/world/layout';
import { RoadNetwork } from '../../src/world/roads';
import { baseHeight, Terrain } from '../../src/world/terrain';

let roads: RoadNetwork;
let terrain: Terrain;
let physics: Physics;
let buildMs = 0;

beforeAll(async () => {
  await initPhysics();
  physics = new Physics();
  const t0 = performance.now();
  roads = new RoadNetwork(baseHeight);
  terrain = new Terrain(physics, roads);
  buildMs = performance.now() - t0;
  physics.world.step();
});

describe('city layout', () => {
  it('builds roads and terrain quickly', () => {
    expect(roads.roads.length).toBeGreaterThan(10);
    expect(buildMs).toBeLessThan(4000);
  });

  it('roads meet at the same height at every junction', () => {
    for (const j of roads.junctions) {
      const ys = j.roads.map((a) => roads.roads[a.road]!.pts[a.i]!.y);
      const spread = Math.max(...ys) - Math.min(...ys);
      expect(spread, `junction ${j.id}`).toBeLessThan(0.05);
    }
  });

  it('keeps every road drivable', () => {
    for (const r of roads.roads) {
      let worst = 0;
      for (let i = 1; i < r.pts.length; i++) {
        const a = r.pts[i - 1]!;
        const b = r.pts[i]!;
        const ds = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        worst = Math.max(worst, Math.abs(b.y - a.y) / ds);
      }
      expect(worst, r.def.name).toBeLessThan(0.3);
      // no road dips under the sea
      for (const p of r.pts) expect(p.y, `${r.def.name} at ${p.x.toFixed(0)},${p.z.toFixed(0)}`).toBeGreaterThan(0.8);
    }
  });

  it('matches the physics heightfield to the visible terrain, town and Downs alike', () => {
    let worst = 0;
    let north = 0;
    for (let i = 0; i < 800; i++) {
      const x = -300 + ((i * 37) % 600) + 0.37;
      const z = -700 + ((i * 53) % 1040) + 0.71;
      if (z < -300) north++;
      const phys = physics.groundHeight(x, z);
      if (phys === null) continue;
      const vis = terrain.heightAt(x, z);
      // kerbs and pavements sit on top of the terrain; ignore hits clearly above it
      if (phys > vis + 0.05) continue;
      worst = Math.max(worst, Math.abs(phys - vis));
    }
    expect(north).toBeGreaterThan(200);
    expect(worst).toBeLessThan(0.02);
  });

  it('reaches the Downs through the Notch, with a flat airfield and sea all round the island', () => {
    const names = roads.roads.map((r) => r.def.name);
    expect(names).toContain('The Notch');
    expect(names).toContain('Downs Ring');
    // the runway is level, up on the Downs
    const rw = AIRFIELD.runway;
    const ys: number[] = [];
    for (let x = rw.x0; x <= rw.x1; x += 8) for (const dz of [-rw.width / 2, 0, rw.width / 2]) ys.push(terrain.heightAt(x, rw.z + dz));
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(0.05);
    expect(ys[0]!).toBeGreaterThan(MAP.townLevel + 20);
    // sea past the coast on every side, the north included
    for (const [x, z] of [[0, 345], [345, -300], [-345, -500], [0, MAP.grid.minZ + 4]] as const) expect(terrain.heightAt(x, z), `${x},${z}`).toBeLessThan(-2);
  });

  it('flies the sky courses clear of the ground, inside the map', () => {
    const courses = skyCourses();
    expect(courses.length).toBeGreaterThanOrEqual(2);
    const b = MAP.bounds;
    for (const c of courses) {
      let prev: [number, number, number] = [c.start.x, terrain.heightAt(c.start.x, c.start.z), c.start.z];
      let worst = Infinity;
      let where = '';
      c.rings.forEach((r, k) => {
        expect(r[0], `${c.id} ring ${k + 1}`).toBeGreaterThan(b.minX + 20);
        expect(r[0], `${c.id} ring ${k + 1}`).toBeLessThan(b.maxX - 20);
        expect(r[2], `${c.id} ring ${k + 1}`).toBeGreaterThan(b.minZ + 20);
        expect(r[2], `${c.id} ring ${k + 1}`).toBeLessThan(b.maxZ - 20);
        // every ring clear of the ground under it, and the straight line to it
        // too (after the first, which starts on the runway)
        expect(r[1] - Math.max(0, terrain.heightAt(r[0], r[2])), `${c.id} ring ${k + 1} height`).toBeGreaterThan(6);
        for (let t = k === 0 ? 0.5 : 0; t <= 1; t += 0.02) {
          const x = prev[0] + (r[0] - prev[0]) * t;
          const y = prev[1] + (r[1] - prev[1]) * t;
          const z = prev[2] + (r[2] - prev[2]) * t;
          const gap = y - Math.max(0, terrain.heightAt(x, z));
          if (gap < worst) {
            worst = gap;
            where = `ring ${k + 1} at ${x.toFixed(0)}, ${z.toFixed(0)}`;
          }
        }
        prev = r;
      });
      console.log(`${c.id}: closest to the ground ${worst.toFixed(1)} m, ${where}`);
      expect(worst, `${c.id} ${where}`).toBeGreaterThan(5);
    }
  });

  it('puts the Drop Zone target on flat, dry grass away from the roads', () => {
    const { x, z } = DROP_TARGET;
    let lo = Infinity;
    let hi = -Infinity;
    for (const r of [0, 8, 16, 25])
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        const h = terrain.heightAt(x + Math.cos(a) * r, z + Math.sin(a) * r);
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
    expect(lo, 'above the sea').toBeGreaterThan(2);
    expect(hi - lo, 'flat enough to land on').toBeLessThan(2);
    let road = Infinity;
    for (const rd of roads.roads) for (const p of rd.pts) road = Math.min(road, Math.hypot(p.x - x, p.z - z));
    expect(road, 'clear of the roads').toBeGreaterThan(28);
  });

  it('flattens the ground under the roads', () => {
    for (const id of ['fm1', 'ma2', 'mc3', 'hc', 'dm']) {
      const [x, z] = NODES[id]!;
      const j = roads.junctions.find((jj) => jj.id === id);
      const y = j ? j.y : terrain.heightAt(x, z);
      expect(Math.abs(terrain.heightAt(x, z) - y), id).toBeLessThan(0.3);
    }
  });

  it('puts resets on a road in the left-hand lane', () => {
    const p = roads.nearestPose(LANDMARKS.market.x + 30, LANDMARKS.market.z + 20);
    expect(p).not.toBeNull();
    expect(roads.clearance(p!.x, p!.z)).toBeLessThan(0);
    const spawn = LANDMARKS.spawn;
    expect(terrain.heightAt(spawn.x, spawn.z)).toBeGreaterThan(1.5);
  });

  it('keeps the town above water and the sea below it', () => {
    expect(terrain.heightAt(20, 85)).toBeGreaterThan(1.5);
    expect(terrain.heightAt(0, 300)).toBeLessThan(-1);
    expect(terrain.heightAt(-330, 0)).toBeLessThan(-1);
  });
});

describe('Highwater', () => {
  /** Steepest rise or fall between samples along a road. */
  function worstGrade(name: string): number {
    const r = roads.roads.find((x) => x.def.name === name)!;
    expect(r, name).toBeTruthy();
    let worst = 0;
    for (let i = 1; i < r.pts.length; i++) {
      const a = r.pts[i - 1]!;
      const b = r.pts[i]!;
      worst = Math.max(worst, Math.abs(b.y - a.y) / (Math.hypot(b.x - a.x, b.z - a.z) || 1));
    }
    return worst;
  }

  it('lays downtown flat by the water, with sea in the strait between it and the old town', () => {
    for (const [x, z] of [
      [470, -84],
      [550, -158],
      [630, -84],
      [470, -300],
      [630, -300],
      [(GULL_PARK.x0 + GULL_PARK.x1) / 2, (GULL_PARK.z0 + GULL_PARK.z1) / 2],
    ] as const)
      expect(Math.abs(terrain.heightAt(x, z) - MAP.cityLevel), `${x},${z}`).toBeLessThan(0.6);
    for (const z of [-100, -250, -400, -600]) expect(terrain.heightAt(355, z), `strait at z ${z}`).toBeLessThan(-2);
    // and sea past Highwater's own coast
    expect(terrain.heightAt(MAP.bounds.maxX - 4, -300)).toBeLessThan(-2);
  });

  it('puts Camp Kittiwake on a level yard up on the heights', () => {
    const ys: number[] = [];
    for (let x = CAMP.x0 + 8; x <= CAMP.x1 - 8; x += 16) for (let z = CAMP.z0 + 8; z <= CAMP.z1 - 8; z += 16) ys.push(terrain.heightAt(x, z));
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(0.5);
    expect(Math.min(...ys)).toBeGreaterThan(MAP.cityLevel + 20);
  });

  it('carries the High Bridge high over the strait at a gentle grade', () => {
    const r = roads.roads.find((x) => x.def.name === 'The High Bridge')!;
    const span = r.pts.filter((p) => p.span);
    expect(span.length).toBeGreaterThan(30);
    let wet = 0;
    for (const p of span) {
      expect(p.y, `deck at ${p.x.toFixed(0)}`).toBeGreaterThan(20);
      if (terrain.heightAt(p.x, p.z) < 0) wet++;
    }
    expect(wet, 'samples over the water').toBeGreaterThan(20);
    expect(worstGrade('The High Bridge')).toBeLessThan(0.06);
    // the way down into downtown is steep but drivable
    expect(worstGrade('Highwater Hill')).toBeLessThan(0.15);
  });

  it('runs two races over there, each starting in a ring of its own', () => {
    const world = { roads, heightAt: (x: number, z: number) => terrain.heightAt(x, z), landmarks: {} } as unknown as WorldLike;
    const warn = console.warn;
    console.warn = () => {};
    const list = resolveChallenges(world);
    console.warn = warn;
    for (const id of ['bridge-run', 'skyline']) {
      const c = list.find((x) => x.id === id)!;
      expect(c, id).toBeTruthy();
      console.log(`${id}: ${c.length.toFixed(0)} m, ${c.checkpoints.length} checkpoints, medals ${c.medals.join(' / ')} s`);
      expect(c.start.x, id).toBeGreaterThan(MAP.townEast - 100);
      expect(c.checkpoints.length).toBeGreaterThanOrEqual(4);
      for (const o of list) {
        if (o.id === id) continue;
        expect(Math.hypot(o.start.x - c.start.x, o.start.z - c.start.z), `${id} and ${o.id}`).toBeGreaterThan(40);
      }
    }
    // the bridge race crosses the strait
    const bridge = list.find((x) => x.id === 'bridge-run')!;
    expect(bridge.path.some((p) => p.y > 25 && terrain.heightAt(p.x, p.z) < 0)).toBe(true);
    expect(list.find((x) => x.id === 'skyline')!.night).toBe(true);
  });
});
