// Rapier wrapper: world creation, collision groups and small query helpers.

import RAPIER from '@dimforge/rapier3d-compat';
import { SIM } from '../config/tuning';

export type R = typeof RAPIER;
export { RAPIER };

let ready: Promise<void> | null = null;

/** Initialise the WASM module once. */
export function initPhysics(): Promise<void> {
  if (!ready) {
    // The compat build inlines its WASM; the deprecation note about init
    // parameters is harmless, so silence it to keep the console clean.
    const warn = console.warn;
    console.warn = (...args: unknown[]) => {
      if (typeof args[0] === 'string' && args[0].includes('deprecated parameters')) return;
      warn(...args);
    };
    ready = RAPIER.init().finally(() => {
      console.warn = warn;
    });
  }
  return ready;
}

/** Collision group bits. Membership in the high 16 bits, filter in the low 16. */
export const G = {
  STATIC: 1 << 0,
  VEHICLE: 1 << 1,
  HERO: 1 << 2,
  PED: 1 << 3,
  PROP: 1 << 4,
  SENSOR: 1 << 5,
  DEBRIS: 1 << 6,
  WATER: 1 << 7,
  ALL: 0xffff,
} as const;

export function groups(membership: number, filter: number): number {
  return ((membership & 0xffff) << 16) | (filter & 0xffff);
}

export const GROUPS = {
  static: groups(G.STATIC, G.ALL),
  vehicle: groups(G.VEHICLE, G.STATIC | G.VEHICLE | G.PROP | G.PED | G.HERO | G.DEBRIS),
  /** The hero's collider takes part in no solver contacts; her controller queries instead. */
  hero: groups(G.HERO, 0),
  /** What the hero's controller collides with. */
  heroQuery: groups(G.HERO, G.STATIC | G.VEHICLE | G.PROP),
  prop: groups(G.PROP, G.STATIC | G.VEHICLE | G.PROP | G.PED | G.HERO | G.DEBRIS),
  debris: groups(G.DEBRIS, G.STATIC | G.VEHICLE | G.PROP),
  ped: groups(G.PED, G.STATIC | G.VEHICLE | G.PROP | G.PED),
  sensor: groups(G.SENSOR, G.VEHICLE | G.HERO),
  /** Wheel rays: ground and other vehicles' roofs. */
  wheelRay: groups(G.VEHICLE, G.STATIC | G.VEHICLE),
  /** Camera collision: only solid world geometry. */
  cameraRay: groups(G.SENSOR, G.STATIC),
  /** Ground probe used for spawning. */
  groundRay: groups(G.SENSOR, G.STATIC),
  /**
   * Bullets, rockets and grenades: the world, cars and loose props. A query
   * only hits a collider whose filter takes the query's membership too, and
   * cars and props filter out SENSOR, so the membership here is VEHICLE.
   * People are left out: they have their own hit test (Peds.raycast).
   */
  hitQuery: groups(G.VEHICLE, G.STATIC | G.VEHICLE | G.PROP),
} as const;

export class Physics {
  readonly world: RAPIER.World;
  readonly R = RAPIER;
  /** Contact force events from the last step (vehicle impacts). */
  readonly eventQueue: RAPIER.EventQueue;
  /** Scratch ray for one-off casts; set origin and dir before each use. */
  readonly ray: RAPIER.Ray;

  constructor() {
    this.world = new RAPIER.World({ x: 0, y: -SIM.gravity, z: 0 });
    this.world.timestep = 1 / SIM.hz;
    this.world.numSolverIterations = 4;
    this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.eventQueue = new RAPIER.EventQueue(true);
  }

  step(): void {
    this.world.step(this.eventQueue);
  }

  /** Cast straight down; returns the hit height or null. */
  groundHeight(x: number, z: number, fromY = 400, filter: number = GROUPS.groundRay): number | null {
    const r = this.ray;
    // a vertical ray exactly on a heightfield grid line can slip between the
    // cells and miss; nudge it off the lines by a hair
    r.origin.x = x + 0.0013;
    r.origin.y = fromY;
    r.origin.z = z + 0.0017;
    r.dir.x = 0;
    r.dir.y = -1;
    r.dir.z = 0;
    const hit = this.world.castRay(r, fromY + 200, true, undefined, filter);
    return hit ? fromY - hit.timeOfImpact : null;
  }

  /** Generic ray cast returning distance or -1. */
  rayDistance(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
    filter: number,
    exclude?: RAPIER.RigidBody,
  ): number {
    const r = this.ray;
    r.origin.x = ox;
    r.origin.y = oy;
    r.origin.z = oz;
    r.dir.x = dx;
    r.dir.y = dy;
    r.dir.z = dz;
    const hit = this.world.castRay(r, maxDist, true, undefined, filter, undefined, exclude);
    return hit ? hit.timeOfImpact : -1;
  }

  bodyCount(): number {
    return this.world.bodies.len();
  }
}
