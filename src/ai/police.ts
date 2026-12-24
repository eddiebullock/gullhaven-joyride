// Police patrol cars answering the heat level: they arrive out of sight,
// chase Smal through the streets with beacons going, ram her car, and when
// she is on foot they pull up and send officers after her.

import type { Camera, Vector3 } from 'three';
import type { VehicleKind } from '../config/tuning';
import { GROUPS, type Physics } from '../core/physics';
import type { Vehicle } from '../vehicles/vehicle';
import { LaneDriver, type DriverWorld, type Obstacle } from './driver';
import type { LaneGraph } from './lanes';
import type { Peds } from './peds';
import { inView } from './traffic';

export interface PoliceHost {
  physics: Physics;
  camera: Camera;
  spawnVehicle(kind: VehicleKind, x: number, y: number, z: number, yaw: number, color?: number): Vehicle;
  peds(): Peds | null;
  /** Where Smal is (her car's position when driving). */
  heroTarget(): Vector3;
  heroVehicle(): Vehicle | null;
  level(): number;
  /** Smal took a patrol car. */
  onStolen(v: Vehicle): void;
}

interface Unit {
  v: Vehicle;
  d: LaneDriver | null;
  /** Officers still inside. */
  crew: number;
  hidden: number;
}

/** Patrol cars wanted at each level. */
const UNITS = [0, 1, 2, 3, 4, 5];

export class Police {
  private units: Unit[] = [];
  private timer = 0;
  private seeTimer = 0;
  private seenCache = false;
  private world: DriverWorld = { vehicles: [], obstacles: [] };

  constructor(
    private graph: LaneGraph,
    private host: PoliceHost,
  ) {
    const kinds: VehicleKind[] = ['police', 'police', 'police', 'police', 'police', 'warden', 'warden'];
    for (const k of kinds) {
      const v = host.spawnVehicle(k, 0, -60, 0, 0);
      v.setActive(false);
      this.units.push({ v, d: null, crew: 0, hidden: 0 });
    }
  }

  /** Patrol cars on a call right now. */
  get responding(): number {
    return this.units.filter((u) => u.d && u.d.mode === 'pursue').length;
  }

  step(dt: number, vehicles: readonly Vehicle[], obstacles: readonly Obstacle[]): void {
    this.world.vehicles = vehicles;
    this.world.obstacles = obstacles;
    const level = this.host.level();
    const target = this.host.heroTarget();
    const heroCar = this.host.heroVehicle();
    for (const u of this.units) {
      const v = u.v;
      if (!v.active || !u.d) continue;
      if (v.driver === 'player') {
        u.d = null;
        u.crew = 0;
        this.host.onStolen(v);
        continue;
      }
      if (v.wrecked || v.burning > 0) {
        u.d = null;
        v.driver = null;
        v.siren = false;
        continue;
      }
      const d = u.d;
      if (level > 0) {
        d.mode = 'pursue';
        d.target = target;
        v.siren = true;
        d.speedScale = 1.25 + level * 0.06;
        // on foot and close: pull up and send the officers out
        const dist = Math.hypot(target.x - v.phys.pos.x, target.z - v.phys.pos.z);
        if (!heroCar && dist < 16 && u.crew > 0) {
          d.mode = 'stop';
          if (v.phys.speed < 1.2) this.deploy(u);
        }
      } else {
        d.mode = 'cruise';
        d.target = null;
        d.speedScale = 1;
        v.siren = false;
      }
      d.step(dt, this.world);
    }
  }

  private deploy(u: Unit): void {
    const peds = this.host.peds();
    const v = u.v;
    const p = v.phys;
    while (u.crew > 0) {
      const side = u.crew % 2 === 0 ? 1 : -1;
      const x = p.pos.x + p.right.x * side * (v.spec.body[0] + 0.7);
      const z = p.pos.z + p.right.z * side * (v.spec.body[0] + 0.7);
      const y = this.host.physics.groundHeight(x, z, p.pos.y + 2) ?? p.pos.y - 0.5;
      peds?.spawnAt('police', x, y, z, Math.atan2(p.fwd.x, p.fwd.z));
      u.crew--;
    }
    // the car stays where it stopped, beacons on, keys in
    u.d = null;
    v.driver = null;
  }

  /** Spawn and recycle patrol cars. */
  manage(dt: number, fx: number, fz: number): void {
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 0.5;
    const cam = this.host.camera;
    const level = this.host.level();
    let responding = 0;
    for (const u of this.units) {
      const v = u.v;
      if (!v.active) continue;
      const p = v.phys.pos;
      const d = Math.hypot(p.x - fx, p.z - fz);
      u.hidden = inView(cam, p.x, p.y, p.z) ? 0 : u.hidden + 0.5;
      const idle = !u.d || level === 0;
      if (v.driver !== 'player' && ((idle && u.hidden > 2 && d > 50) || d > 320 || (v.wrecked && u.hidden > 8))) {
        v.siren = false;
        v.setActive(false);
        u.d = null;
        continue;
      }
      if (u.d && level > 0) responding++;
    }
    if (responding >= UNITS[Math.min(level, UNITS.length - 1)]!) return;
    const free = this.units.find((u) => !u.v.active && (level >= 4 || u.v.kind === 'police'));
    if (!free) return;
    for (const s of this.graph.ring(fx, fz, 80, 160, 8)) {
      const pt = s.lane.pts[s.i]!;
      if (inView(cam, pt.x, pt.y + 1, pt.z, 0.25, 200)) continue;
      const v = free.v;
      v.repair();
      v.setActive(true);
      v.place(pt.x, pt.y + 0.25, pt.z, Math.atan2(pt.tx, pt.tz));
      v.driver = 'ai';
      v.siren = true;
      v.headlightsOn = true;
      free.d = new LaneDriver(v, this.graph, s.lane, s.i);
      free.d.mode = 'pursue';
      free.crew = 2;
      free.hidden = 0;
      return;
    }
  }

  /** Does any patrol car or officer have eyes on Smal? (Checked a few times a second.) */
  seesHero(dt: number): boolean {
    this.seeTimer -= dt;
    if (this.seeTimer > 0) return this.seenCache;
    this.seeTimer = 0.3;
    const t = this.host.heroTarget();
    const ty = t.y + 1;
    const look = (x: number, y: number, z: number, range: number): boolean => {
      const dx = t.x - x;
      const dy = ty - y;
      const dz = t.z - z;
      const d = Math.hypot(dx, dy, dz);
      if (d > range) return false;
      if (d < 8) return true;
      const hit = this.host.physics.rayDistance(x, y, z, dx / d, dy / d, dz / d, d, GROUPS.cameraRay);
      return hit < 0 || hit > d - 2;
    };
    let seen = false;
    for (const u of this.units) {
      if (!u.v.active || !u.d) continue;
      const p = u.v.phys.pos;
      if (look(p.x, p.y + 1.2, p.z, 75)) {
        seen = true;
        break;
      }
    }
    const peds = this.host.peds();
    if (!seen && peds) {
      for (const p of peds.list) {
        if (!p.active || p.role !== 'police' || p.state === 'down' || p.state === 'tumble') continue;
        if (look(p.pos.x, p.pos.y + 1.6, p.pos.z, 55)) {
          seen = true;
          break;
        }
      }
    }
    this.seenCache = seen;
    return seen;
  }

  /** Stand everyone down (Smal was nicked or knocked out). */
  standDown(): void {
    for (const u of this.units) {
      if (!u.v.active) continue;
      u.v.siren = false;
      if (u.d) {
        u.d.mode = 'cruise';
        u.d.target = null;
      }
    }
  }
}
