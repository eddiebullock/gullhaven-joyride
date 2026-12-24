// Traffic: a pool of cars that drive the lanes around Smal. Cars appear out
// of sight ahead of her and vanish out of sight behind, so the streets always
// feel busy without simulating the whole town.

import type { Camera } from 'three';
import { Vector3 } from 'three';
import type { VehicleKind } from '../config/tuning';
import type { Vehicle } from '../vehicles/vehicle';
import { LaneDriver, type DriverWorld, type Obstacle } from './driver';
import type { LaneGraph } from './lanes';

const KINDS: [VehicleKind, number][] = [
  ['pip', 5],
  ['brannigan', 3],
  ['loaf', 2],
  ['swift', 1],
  ['drizzle', 0.4],
];

const COLOURS = [0xc8423a, 0x2f6db5, 0xe8d9b5, 0x3c8a5e, 0x2b2f3a, 0xf0f0ea, 0xe3a33b, 0x7a4a8c, 0x5b8fa8, 0x9a2f3f, 0x6a7078, 0xd8c24a];

export interface TrafficHost {
  spawnVehicle(kind: VehicleKind, x: number, y: number, z: number, yaw: number, color?: number): Vehicle;
  camera: Camera;
  /** Called when Smal takes a car someone was driving. */
  onCarjack(v: Vehicle): void;
  onHonk(v: Vehicle): void;
}

interface Car {
  v: Vehicle;
  d: LaneDriver | null;
  honkCd: number;
  hidden: number;
}

const _v = new Vector3();
const _f = new Vector3();

function pickKind(): VehicleKind {
  const total = KINDS.reduce((a, k) => a + k[1], 0);
  let t = Math.random() * total;
  for (const [k, w] of KINDS) {
    if ((t -= w) <= 0) return k;
  }
  return 'pip';
}

/** Roughly on screen: in front of the camera and not too far. */
export function inView(cam: Camera, x: number, y: number, z: number, margin = 0.35, far = 260): boolean {
  cam.getWorldPosition(_v);
  const dx = x - _v.x;
  const dy = y - _v.y;
  const dz = z - _v.z;
  const d = Math.hypot(dx, dy, dz);
  if (d > far) return false;
  if (d < 12) return true;
  cam.getWorldDirection(_f);
  return (dx * _f.x + dy * _f.y + dz * _f.z) / d > margin;
}

export class Traffic {
  private cars: Car[] = [];
  /** How many cars to keep on the road. */
  target = 16;
  private timer = 0;
  private world: DriverWorld = { vehicles: [], obstacles: [] };

  constructor(
    private graph: LaneGraph,
    private host: TrafficHost,
    poolSize = 22,
  ) {
    for (let k = 0; k < poolSize; k++) {
      const v = host.spawnVehicle(pickKind(), 0, -50, 0, 0, COLOURS[k % COLOURS.length]);
      v.setActive(false);
      this.cars.push({ v, d: null, honkCd: 0, hidden: 0 });
    }
  }

  get active(): number {
    return this.cars.filter((c) => c.v.active && c.d).length;
  }

  /** Cars currently driven by traffic. */
  drivers(): LaneDriver[] {
    const out: LaneDriver[] = [];
    for (const c of this.cars) if (c.d && c.v.active) out.push(c.d);
    return out;
  }

  /** Everyone nearby gets nervous (gunfire, explosions). */
  scare(x: number, z: number, radius: number): void {
    for (const c of this.cars) {
      if (!c.d) continue;
      if (Math.hypot(c.v.phys.pos.x - x, c.v.phys.pos.z - z) < radius) c.d.panic = 10;
    }
  }

  step(dt: number, vehicles: readonly Vehicle[], obstacles: readonly Obstacle[]): void {
    this.world.vehicles = vehicles;
    this.world.obstacles = obstacles;
    for (const c of this.cars) {
      const v = c.v;
      if (!v.active || !c.d) continue;
      if (v.driver !== 'ai') {
        // she took it
        if (v.driver === 'player') this.host.onCarjack(v);
        c.d = null;
        continue;
      }
      if (v.wrecked || v.burning > 0) {
        v.driver = null;
        c.d = null;
        continue;
      }
      c.d.step(dt, this.world);
      c.honkCd = Math.max(0, c.honkCd - dt);
      if (c.d.blockedByPerson > 0 && c.honkCd <= 0 && v.phys.speed < 3) {
        c.honkCd = 2.5 + Math.random() * 3;
        this.host.onHonk(v);
      }
    }
  }

  /** Spawn and recycle around the focus point. Call a few times a second. */
  manage(dt: number, fx: number, fz: number): void {
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 0.4;
    const cam = this.host.camera;
    let live = 0;
    for (const c of this.cars) {
      const v = c.v;
      if (!v.active) continue;
      const p = v.phys.pos;
      const d = Math.hypot(p.x - fx, p.z - fz);
      const seen = inView(cam, p.x, p.y, p.z);
      c.hidden = seen ? 0 : c.hidden + 0.4;
      const stuck = c.d ? c.d.stuck > 0 : false;
      // only recycle cars nobody is in
      const free = v.driver !== 'player';
      const tooFar = d > 330 || (d > 210 && c.hidden > 1);
      const junk = (v.wrecked || !c.d || stuck || v.phys.up.y < 0.3) && c.hidden > 6 && d > 40;
      if (free && (tooFar || junk)) {
        v.setActive(false);
        c.d = null;
        continue;
      }
      if (c.d) live++;
    }
    if (live >= this.target) return;
    // bring one more car in, out of sight
    const free = this.cars.find((c) => !c.v.active);
    if (!free) return;
    const spots = this.graph.ring(fx, fz, 60, 170, 8);
    for (const s of spots) {
      const pt = s.lane.pts[s.i]!;
      // far enough away, a car appearing is lost in the haze
      if (inView(cam, pt.x, pt.y + 1, pt.z, 0.2, 125)) continue;
      let clear = true;
      for (const c of this.cars) {
        if (!c.v.active) continue;
        if (Math.hypot(c.v.phys.pos.x - pt.x, c.v.phys.pos.z - pt.z) < 14) {
          clear = false;
          break;
        }
      }
      if (!clear) continue;
      const v = free.v;
      v.repair();
      v.setActive(true);
      v.place(pt.x, pt.y + 0.25, pt.z, Math.atan2(pt.tx, pt.tz));
      v.driver = 'ai';
      v.headlightsOn = true;
      free.d = new LaneDriver(v, this.graph, s.lane, s.i);
      free.hidden = 0;
      return;
    }
  }

  /** Whether a vehicle belongs to traffic (for despawn rules elsewhere). */
  owns(v: Vehicle): boolean {
    return this.cars.some((c) => c.v === v);
  }
}
