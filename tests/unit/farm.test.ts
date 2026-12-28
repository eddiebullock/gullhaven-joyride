// Hollin Farm on the Downs: its fields keep clear of the roads and of every
// house out there, its animals are placed in their fields and stay in them
// through a long afternoon, and every kind of animal lives somewhere.

import { beforeAll, describe, expect, it } from 'vitest';
import { MeshBasicMaterial, PerspectiveCamera } from 'three';
import { initPhysics, Physics } from '../../src/core/physics';
import { Buildings } from '../../src/world/buildings';
import { FARM_BOUNDS, FARM_BUILDINGS, FARM_LANE, FARM_PENS, GATES, MEADOW, WALLS, WHEAT } from '../../src/world/farmPlan';
import { Landmarks } from '../../src/world/landmarks';
import { DROP_ZONE } from '../../src/world/layout';
import { RoadNetwork } from '../../src/world/roads';
import { baseHeight, Terrain } from '../../src/world/terrain';
import { ZooAnimals } from '../../src/world/zooAnimals';
import { PENS, insidePoly, penOutline, polyDepth } from '../../src/world/zooPlan';
import { SPECIES } from '../../src/world/zooSpecies';

const DT = 1 / 15;
let roads: RoadNetwork;
let terrain: Terrain;
let buildings: Buildings;

beforeAll(async () => {
  await initPhysics();
  const physics = new Physics();
  roads = new RoadNetwork(baseHeight);
  terrain = new Terrain(physics, roads);
  // the shop signs need a canvas; the farm only needs the houses' footprints
  const cell = { aspect: 3, text: 'x', u0: 0, v0: 0, u1: 1, v1: 1 };
  const signs = { neon: [cell], shop: [cell], billboard: [], material: new MeshBasicMaterial() } as unknown as ConstructorParameters<typeof Buildings>[3];
  buildings = new Buildings(physics, terrain, roads, signs, Landmarks.exclusions);
});

function camera(x: number, z: number): PerspectiveCamera {
  const c = new PerspectiveCamera(60, 16 / 9, 0.5, 2000);
  c.position.set(x, 160, z + 80);
  c.lookAt(x, 0, z);
  c.updateMatrixWorld();
  return c;
}

/** Every field, the wheat, the meadow and the yard, as outlines. */
function grounds(): [number, number][][] {
  const rect = (x0: number, z0: number, x1: number, z1: number): [number, number][] => [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ];
  return [...FARM_PENS.map((p) => rect(...p.rect)), WHEAT, MEADOW, rect(-32, -604, 34, -538)];
}

describe('Hollin Farm', () => {
  it('keeps its fields and walls clear of the roads and the houses', () => {
    // no house stands in a field, the yard, the wheat or the meadow
    for (const lot of buildings.lots) {
      if (lot.x < FARM_BOUNDS.x0 - 20 || lot.x > FARM_BOUNDS.x1 + 20 || lot.z < FARM_BOUNDS.z0 - 20 || lot.z > FARM_BOUNDS.z1 + 20) continue;
      const r = Math.hypot(lot.w, lot.d) / 2 + 1;
      for (const g of grounds()) expect(polyDepth(g, lot.x, lot.z), `house at ${lot.x.toFixed(0)},${lot.z.toFixed(0)}`).toBeLessThan(-r);
    }
    // the walls keep off every road's pavement, and the farm off the runway
    for (const w of WALLS) {
      for (let i = 1; i < w.length; i++) {
        const [ax, az] = w[i - 1]!;
        const [bx, bz] = w[i]!;
        const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 2);
        for (let k = 0; k <= n; k++) {
          const x = ax + ((bx - ax) * k) / n;
          const z = az + ((bz - az) * k) / n;
          expect(roads.lotClearance(x, z), `wall at ${x.toFixed(0)},${z.toFixed(0)}`).toBeGreaterThan(1);
          expect(z).toBeLessThan(-505);
        }
      }
    }
    // every gate is on a wall, and the lane reaches the ring road
    for (const g of GATES) {
      const on = WALLS.some((w) => w.some((p, i) => i > 0 && Math.abs((g.x - w[i - 1]![0]) * (p[1] - w[i - 1]![1]) - (g.z - w[i - 1]![1]) * (p[0] - w[i - 1]![0])) / Math.hypot(p[0] - w[i - 1]![0], p[1] - w[i - 1]![1]) < 0.6));
      expect(on, `gate at ${g.x},${g.z}`).toBe(true);
    }
    expect(roads.lotClearance(FARM_LANE.x, FARM_LANE.z0 - 1)).toBeLessThan(0.5);
    // and the Drop Zone's target, beside the farm, has its 34 m of open grass
    for (const g of grounds()) expect(polyDepth(g, DROP_ZONE.x, DROP_ZONE.z)).toBeLessThan(-DROP_ZONE.clear);
    // the buildings stand in the yard, clear of the Downs landmark where she arrives
    for (const b of FARM_BUILDINGS) {
      expect(insidePoly(grounds().at(-1)!, b.x, b.z)).toBe(true);
      expect(Math.hypot(b.x - 0, b.z + 560), b.kind).toBeGreaterThan(Math.max(b.w, b.d) / 2 + 3);
    }
  });

  it('keeps its animals in their fields all afternoon', () => {
    const farm = new ZooAnimals((x, z) => terrain.heightAt(x, z), null, [], 3, FARM_PENS);
    const planned = FARM_PENS.reduce((n, p) => n + p.animals.reduce((m, [, k]) => m + k, 0), 0);
    expect(farm.count).toBe(planned);
    const cam = camera(0, -555);
    const hero = { x: 0, y: terrain.heightAt(0, -560), z: -560, onFoot: true };
    const acts = new Set<string>();
    let worst = Infinity;
    for (let i = 0; i < 1800; i++) {
      farm.update(DT, { hero, cars: [], camera: cam, range: 400 });
      if (i % 10 === 0)
        for (const a of farm.animals) {
          acts.add(`${a.species} ${a.act}`);
          worst = Math.min(worst, polyDepth(penOutline(a.pen), a.x, a.z));
          expect(Number.isFinite(a.x + a.y + a.z)).toBe(true);
          expect(Math.abs(a.y - terrain.heightAt(a.x, a.z))).toBeLessThan(2.5);
        }
    }
    console.log(`farm: ${farm.count} animals, worst ${worst.toFixed(2)}, drawn ${farm.drawn}`);
    expect(worst).toBeGreaterThan(-0.5);
    for (const a of ['cow graze', 'cow special', 'horse graze', 'horse run', 'sheep graze', 'pig lie', 'duck swim']) expect(acts).toContain(a);
  });

  it('gives every kind of animal a home', () => {
    const kinds = new Set([...PENS, ...FARM_PENS].flatMap((p) => p.animals.map(([sp]) => sp)));
    expect(kinds.size).toBe(Object.keys(SPECIES).length);
  });
});
