// The Big Biscuit's ground truth: the stern ramp meets the quay and the deck
// at a drivable slope, every container stack can be climbed from the deck a
// jump at a time, the stairs climb to the bridge, Box Hopper's beacons sit on
// real floors, and nothing else on the map is in its way.

import { beforeAll, describe, expect, it } from 'vitest';
import { resolveChallenges, skyCourses } from '../../src/challenges/challenges';
import { HERO } from '../../src/config/tuning';
import { initPhysics, Physics } from '../../src/core/physics';
import type { WorldLike } from '../../src/core/types';
import { SHIP } from '../../src/world/layout';
import { RoadNetwork } from '../../src/world/roads';
import { BAYS, Ship, stackTop } from '../../src/world/ship';
import { baseHeight, Terrain } from '../../src/world/terrain';

let physics: Physics;
let terrain: Terrain;
let roads: RoadNetwork;
let ship: Ship;
let quay = 0;

beforeAll(async () => {
  await initPhysics();
  physics = new Physics();
  roads = new RoadNetwork(baseHeight);
  terrain = new Terrain(physics, roads);
  quay = terrain.heightAt(SHIP.ramp.x, (SHIP.ramp.z0 + SHIP.ramp.z1) / 2);
  ship = new Ship(physics, quay, null);
  physics.world.step();
});

/** The first floor a ray finds going down from y. */
const floor = (x: number, z: number, from: number) => physics.groundHeight(x, z, from) ?? -Infinity;

describe('the Big Biscuit', () => {
  it('lies in deep water off the quay, its stern ramp down on the quay', () => {
    for (const [x, z] of [
      [SHIP.stern + 2, SHIP.z0 + 1],
      [300, (SHIP.z0 + SHIP.z1) / 2],
      [SHIP.bow, SHIP.z1 - 1],
    ])
      expect(terrain.heightAt(x, z), `sea bed at ${x},${z}`).toBeLessThan(-3);
    expect(quay).toBeGreaterThan(2);
    const zc = (SHIP.ramp.z0 + SHIP.ramp.z1) / 2;
    // the foot meets the quay, the top meets the deck, and in between it is drivable
    expect(floor(SHIP.ramp.x + 0.5, zc, quay + 3) - quay).toBeLessThan(0.15);
    expect(Math.abs(floor(SHIP.stern + 1, zc, 20) - SHIP.deck)).toBeLessThan(0.05);
    let prev = floor(SHIP.ramp.x, zc, 20);
    let worst = 0;
    for (let x = SHIP.ramp.x + 1; x <= SHIP.stern + 6; x += 1) {
      const y = floor(x, zc, 20);
      worst = Math.max(worst, y - prev);
      prev = y;
    }
    expect(worst, 'steepest metre of the ramp').toBeLessThan(0.25);
    // the forecastle ramp up from the lane
    expect(Math.abs(floor(320, 75, 20) - (SHIP.deck + ((SHIP.foreDeck - SHIP.deck) * 6) / 14))).toBeLessThan(0.1);
    expect(Math.abs(floor(SHIP.pad.x, SHIP.pad.z, 20) - SHIP.foreDeck)).toBeLessThan(0.1);
  });

  it('can be climbed: every stack top is a jump at a time from the deck', () => {
    const jump = HERO.jumpSpeed ** 2 / (2 * HERO.gravity);
    const stands = ship.stands;
    expect(stands.length).toBeGreaterThan(40);
    const gap = (a: (typeof stands)[number], b: (typeof stands)[number]) =>
      Math.max(0, a.x0 - b.x1, b.x0 - a.x1) + Math.max(0, a.z0 - b.z1, b.z0 - a.z1);
    // from the deck: anything on the deck within a jump's height
    const reached = new Set<number>();
    const queue: number[] = [];
    stands.forEach((s, i) => {
      if (s.y - SHIP.deck < jump - 0.2) {
        reached.add(i);
        queue.push(i);
      }
    });
    while (queue.length) {
      const a = stands[queue.shift()!]!;
      stands.forEach((b, j) => {
        if (reached.has(j) || gap(a, b) > 1.2 || b.y - a.y > jump - 0.2) return;
        reached.add(j);
        queue.push(j);
      });
    }
    let stacks = 0;
    BAYS.forEach(([x0, tiers]) =>
      tiers.forEach((n) => {
        const i = stands.findIndex((s) => s.x0 === x0 && Math.abs(s.y - stackTop(n)) < 1e-6 && s.x1 - s.x0 === 12);
        expect(i).toBeGreaterThanOrEqual(0);
        stacks++;
      }),
    );
    const stackTops = stands.map((s, i) => [s, i] as const).filter(([s]) => s.x1 - s.x0 === 12);
    expect(stackTops.length).toBe(stacks);
    for (const [s, i] of stackTops) expect(reached.has(i), `stack at ${s.x0}, z ${s.z0.toFixed(1)}, ${s.y.toFixed(1)} m`).toBe(true);
  });

  it('climbs to the bridge by the stairs, landing by landing', () => {
    // the middle of each flight, and each landing, at the height it should be
    for (let i = 0; i < 10; i++) {
      const outer = i % 2 === 0;
      const x = outer ? 265.75 : 267.25;
      const mid = SHIP.deck + i * 1.5 + 0.75;
      expect(Math.abs(floor(x, 86, mid + 1) - mid), `flight ${i + 1}`).toBeLessThan(0.08);
      const landing = SHIP.deck + (i + 1) * 1.5;
      expect(Math.abs(floor(266.5, outer ? 81.8 : 90.2, landing + 1) - landing), `landing ${i + 1}`).toBeLessThan(0.05);
    }
    // and the bridge deck and the wheelhouse floor are the same height as the top landing
    expect(Math.abs(floor(268.5, 90.2, 24) - SHIP.bridge.y)).toBeLessThan(0.05);
    expect(Math.abs(floor(274, 87.5, 24) - SHIP.bridge.y)).toBeLessThan(0.05);
    expect(ship.inWheelhouse(274, SHIP.bridge.y, 87.5)).toBe(true);
    expect(ship.inWheelhouse(274, SHIP.deck, 87.5)).toBe(false);
  });

  it('puts every Box Hopper beacon on a floor of its own, starting on the deck', () => {
    const world = { roads, heightAt: (x: number, z: number) => terrain.heightAt(x, z), landmarks: {} } as unknown as WorldLike;
    const warn = console.warn;
    console.warn = () => {};
    const list = resolveChallenges(world);
    console.warn = warn;
    const hunt = list.find((c) => c.id === 'box-hopper')!;
    expect(hunt).toBeTruthy();
    expect(hunt.climb).toBe(true);
    expect(hunt.checkpoints.length).toBe(8);
    expect(Math.abs(floor(hunt.start.x, hunt.start.z, 20) - hunt.start.y)).toBeLessThan(0.05);
    for (const b of hunt.checkpoints) expect(Math.abs(floor(b.x, b.z, b.y + 2) - b.y), `beacon at ${b.x}, ${b.z}`).toBeLessThan(0.05);
    for (const o of list) if (o.id !== hunt.id) expect(Math.hypot(o.start.x - hunt.start.x, o.start.z - hunt.start.z), o.id).toBeGreaterThan(40);
  });

  it('keeps the flying courses clear of its funnel and masts', () => {
    for (const c of skyCourses())
      for (const [x, y, z] of c.rings) {
        const dx = Math.max(0, SHIP.ramp.x - x, x - SHIP.tip);
        const dz = Math.max(0, SHIP.z0 - z, z - SHIP.z1);
        const dy = Math.max(0, y - 32);
        expect(Math.hypot(dx, dy, dz), `${c.id} ring at ${x}, ${z}`).toBeGreaterThan(12);
      }
  });
});
