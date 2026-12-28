// Wildacre Zoo's animals on flat ground: every one of them is placed in its
// own pen, they stay in their pens through a long afternoon of walking,
// swimming, climbing and flying, the safari herds get off the trail for a car
// driving through, and gunfire sends them running.

import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { NODES, ROADS } from '../../src/world/layout';
import { AVIARY, PENS, penOutline, polyDepth } from '../../src/world/zooPlan';
import { ZooAnimals, type ZooCar } from '../../src/world/zooAnimals';
import { SPECIES } from '../../src/world/zooSpecies';

const GROUND = 4.6;
const DT = 1 / 15;

function trail(): { x: number; z: number }[] {
  const def = ROADS.find((r) => r.name === 'Safari Trail')!;
  return def.path.map((p) => {
    const [x, z] = typeof p === 'string' ? NODES[p]! : p;
    return { x, z };
  });
}

function camera(x: number, z: number): PerspectiveCamera {
  const c = new PerspectiveCamera(60, 16 / 9, 0.5, 2000);
  c.position.set(x, 120, z + 60);
  c.lookAt(x, 0, z);
  c.updateMatrixWorld();
  return c;
}

function inside(a: { pen: (typeof PENS)[number]; x: number; z: number }): number {
  if (a.pen.id === 'aviary') return AVIARY.r - Math.hypot(a.x - AVIARY.x, a.z - AVIARY.z);
  return polyDepth(penOutline(a.pen), a.x, a.z);
}

describe('zoo animals', () => {
  it('puts every animal in its pen', () => {
    const zoo = new ZooAnimals(() => GROUND, null, trail(), 7);
    const planned = PENS.reduce((n, p) => n + p.animals.reduce((m, [, k]) => m + k, 0), 0);
    expect(zoo.count).toBe(planned);
    expect(zoo.speciesCount).toBe(new Set(PENS.flatMap((p) => p.animals.map(([sp]) => sp))).size);
    expect(zoo.speciesCount).toBe(Object.keys(SPECIES).length - 2);
    for (const a of zoo.animals) expect(inside(a)).toBeGreaterThan(0);
  });

  it('keeps them in their pens all afternoon', () => {
    const zoo = new ZooAnimals(() => GROUND, null, trail(), 11);
    const cam = camera(560, 260);
    const hero = { x: 478, y: GROUND, z: 120, onFoot: true };
    const acts = new Set<string>();
    let worst = Infinity;
    const t0 = performance.now();
    for (let i = 0; i < 2400; i++) {
      zoo.update(DT, { hero, cars: [], camera: cam, range: 400 });
      if (i % 10 === 0)
        for (const a of zoo.animals) {
          acts.add(a.act);
          worst = Math.min(worst, inside(a));
          expect(Number.isFinite(a.x + a.y + a.z)).toBe(true);
        }
    }
    const ms = performance.now() - t0;
    console.log(`zoo sim: ${ms.toFixed(0)} ms for 2400 frames, worst ${worst.toFixed(2)}, acts ${[...acts].join(' ')}, drawn ${zoo.drawn}`);
    expect(worst).toBeGreaterThan(-0.5);
    for (const a of ['walk', 'graze', 'lie', 'swim', 'perch', 'fly', 'special']) expect(acts).toContain(a);
  });

  it('gets the safari herds off the trail for a car', () => {
    const zoo = new ZooAnimals(() => GROUND, null, trail(), 5);
    const cam = camera(650, 320);
    const hero = { x: 0, y: GROUND, z: 0, onFoot: false };
    // let them spread out first
    for (let i = 0; i < 600; i++) zoo.update(DT, { hero, cars: [], camera: cam, range: 400 });
    const path = trail();
    const pos = new Vector3();
    const vel = new Vector3();
    const car: ZooCar = { active: true, phys: { pos, vel, speed: 7 } };
    let closest = Infinity;
    let leg = 0;
    let u = 0;
    while (leg < path.length - 1) {
      const a = path[leg]!;
      const b = path[leg + 1]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      pos.set(a.x + ((b.x - a.x) * u) / len, GROUND, a.z + ((b.z - a.z) * u) / len);
      vel.set(((b.x - a.x) / len) * 7, 0, ((b.z - a.z) / len) * 7);
      zoo.update(DT, { hero, cars: [car], camera: cam, range: 400 });
      for (const an of zoo.animals) if (an.pen.id === 'safari') closest = Math.min(closest, Math.hypot(an.x - pos.x, an.z - pos.z));
      u += 7 * DT;
      if (u > len) {
        u -= len;
        leg++;
      }
    }
    console.log(`closest safari animal to the car: ${closest.toFixed(2)} m`);
    expect(closest).toBeGreaterThan(1.5);
  });

  it('sends them running from gunfire', () => {
    const zoo = new ZooAnimals(() => GROUND, null, trail(), 3);
    const cam = camera(650, 320);
    const hero = { x: 0, y: GROUND, z: 0, onFoot: false };
    for (let i = 0; i < 60; i++) zoo.update(DT, { hero, cars: [], camera: cam, range: 400 });
    zoo.scare(650, 320, 60);
    let running = 0;
    for (const a of zoo.animals) if (a.act === 'run' || a.act === 'fly') running++;
    expect(running).toBeGreaterThan(10);
  });
});
