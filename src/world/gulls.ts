// Gulls. Flocks loaf about on the front, the beach, the pier, the quay and the
// rooftops round the market. They scatter when Smal comes close or a car tears
// through, wheel overhead for a while and drift back down. A car that ploughs
// through a flock gets a burst of feathers and an indignant gull; no gull is
// ever hurt. Three instanced meshes (body, left wing, right wing) draw them all.

import { Euler, Group, InstancedMesh, Matrix4, Quaternion, Vector3, type BufferGeometry } from 'three';
import type { Physics } from '../core/physics';
import { Rng } from '../core/rng';
import { GeoBuilder } from './geo';
import { worldMaterial } from './materials';

type GullState = 'perch' | 'fly' | 'circle' | 'land';

interface Flock {
  cx: number;
  cz: number;
  /** Ground height at the centre (for flying heights). */
  cy: number;
  r: number;
  gulls: Gull[];
}

interface Gull {
  state: GullState;
  pos: Vector3;
  vel: Vector3;
  home: Vector3;
  /** Sitting on the sea: bobs. */
  floating: boolean;
  flock: Flock;
  yaw: number;
  pitch: number;
  bank: number;
  flap: number;
  flapping: boolean;
  /** Wings folded (1) or open (0). */
  fold: number;
  t: number;
  /** Time until the next fidget (turn or hop) when perched, or flap toggle in the air. */
  next: number;
  angle: number;
  radius: number;
  height: number;
  dir: number;
  /** Spinning after being clipped by a car. */
  tumble: number;
  /** How early it reacts (dozy gulls get clipped). */
  nerve: number;
}

export interface GullCar {
  readonly active: boolean;
  readonly phys: { readonly pos: Vector3; readonly vel: Vector3; readonly fwd: Vector3; readonly speed: number };
}

export interface FlockSpot {
  x: number;
  z: number;
  r: number;
  n: number;
  /** Some of the flock start in the air and stay up longer. */
  airborne?: number;
}

const WHITE = 0xf3f1ea;
const GREY = 0xa9b1bb;
const DARK = 0x2a2d33;
const BEAK = 0xf2b632;

function bodyGeo(): BufferGeometry {
  const g = new GeoBuilder();
  g.sphere(0, 0, 0, 0.1, 0.095, 0.24, WHITE, undefined, 7, 5);
  g.box(0, 0.01, -0.25, 0.12, 0.03, 0.14, GREY, { taperX: 0.6 });
  g.box(0, 0.015, -0.3, 0.1, 0.025, 0.06, DARK);
  g.sphere(0, 0.09, 0.2, 0.07, 0.068, 0.08, WHITE, undefined, 6, 4);
  g.cylinder(0, 0.08, 0.3, 0.018, 0.09, 5, BEAK, 'z', BEAK, 0.006);
  g.box(0.05, 0.11, 0.24, 0.012, 0.02, 0.02, DARK);
  g.box(-0.05, 0.11, 0.24, 0.012, 0.02, 0.02, DARK);
  // legs, tucked up in flight they barely show
  g.box(0.04, -0.12, 0.02, 0.018, 0.1, 0.018, BEAK);
  g.box(-0.04, -0.12, 0.02, 0.018, 0.1, 0.018, BEAK);
  return g.build();
}

/** One wing from the shoulder out along +x (side = 1) or -x (side = -1). */
function wingGeo(side: number): BufferGeometry {
  const g = new GeoBuilder();
  g.box(side * 0.2, 0, 0, 0.4, 0.025, 0.17, GREY, { topColor: GREY, taperZ: 0.85 });
  g.box(side * 0.47, 0, -0.02, 0.16, 0.022, 0.12, DARK, { taperZ: 0.6 });
  return g.build();
}

const _m = new Matrix4();
const _w = new Matrix4();
const _t = new Matrix4();
const _q = new Quaternion();
const _qw = new Quaternion();
const _e = new Euler(0, 0, 0, 'YXZ');
const _p = new Vector3();
/** Drawn a little larger than life so they read from the chase camera. */
const SCALE = 1.3;
const _big = new Vector3(SCALE, SCALE, SCALE);
const _ws = new Vector3(1, 1, 1);
const _d = new Vector3();

export class Gulls {
  readonly root = new Group();
  private flocks: Flock[] = [];
  private all: Gull[] = [];
  private body: InstancedMesh;
  private wingL: InstancedMesh;
  private wingR: InstancedMesh;
  private time = 0;
  /** A gull was clipped by a car (x, y, z, by the player's car). */
  onHit: (x: number, y: number, z: number, byPlayer: boolean) => void = () => {};
  /** A flock took off (for a squawk). */
  onScatter: (x: number, y: number, z: number) => void = () => {};

  constructor(physics: Physics, spots: readonly FlockSpot[], seaLevel: number | null, heightAt: (x: number, z: number) => number, seed: number) {
    const rng = new Rng(seed);
    for (const s of spots) {
      const flock: Flock = { cx: s.x, cz: s.z, cy: heightAt(s.x, s.z), r: s.r, gulls: [] };
      if (seaLevel !== null) flock.cy = Math.max(flock.cy, seaLevel);
      for (let i = 0; i < s.n; i++) {
        let home: Vector3 | null = null;
        let floating = false;
        for (let k = 0; k < 6 && !home; k++) {
          const a = rng.next() * Math.PI * 2;
          const r = Math.sqrt(rng.next()) * s.r;
          const x = s.x + Math.cos(a) * r;
          const z = s.z + Math.sin(a) * r;
          const gy = physics.groundHeight(x, z, flock.cy + 40);
          if (gy === null) continue;
          if (seaLevel !== null && gy < seaLevel + 0.05) {
            floating = true;
            home = new Vector3(x, seaLevel, z);
          } else home = new Vector3(x, gy, z);
        }
        if (!home) continue;
        const air = i < (s.airborne ?? 0);
        const g: Gull = {
          state: air ? 'circle' : 'perch',
          pos: home.clone(),
          vel: new Vector3(),
          home,
          floating,
          flock,
          yaw: rng.next() * Math.PI * 2,
          pitch: 0,
          bank: 0,
          flap: rng.next() * 6,
          flapping: false,
          fold: air ? 0 : 1,
          t: air ? -60 - rng.next() * 60 : 0,
          next: rng.next() * 4,
          angle: rng.next() * Math.PI * 2,
          radius: s.r * (0.8 + rng.next() * 0.9) + 6,
          height: 9 + rng.next() * 12,
          dir: rng.next() < 0.5 ? 1 : -1,
          tumble: 0,
          nerve: 0.35 + rng.next() * 0.9,
        };
        if (air) g.pos.set(s.x + Math.cos(g.angle) * g.radius, flock.cy + g.height, s.z + Math.sin(g.angle) * g.radius);
        flock.gulls.push(g);
        this.all.push(g);
      }
      this.flocks.push(flock);
    }
    const n = Math.max(1, this.all.length);
    const mat = worldMaterial();
    this.body = new InstancedMesh(bodyGeo(), mat, n);
    this.wingL = new InstancedMesh(wingGeo(1), mat, n);
    this.wingR = new InstancedMesh(wingGeo(-1), mat, n);
    for (const m of [this.body, this.wingL, this.wingR]) {
      m.frustumCulled = false;
      // a gull's shadow is a speck; not worth a second pass over every bird
      m.castShadow = false;
      this.root.add(m);
    }
  }

  get count(): number {
    return this.all.length;
  }

  /** How many are in the air (tests). */
  get flying(): number {
    let n = 0;
    for (const g of this.all) if (g.state !== 'perch') n++;
    return n;
  }

  /** Everything within `r` takes off (gunfire, explosions). */
  scare(x: number, z: number, r: number): void {
    for (const f of this.flocks) {
      if (Math.hypot(f.cx - x, f.cz - z) > r + f.r) continue;
      for (const g of f.gulls) if (g.state === 'perch' || g.state === 'land') this.takeOff(g, x, z, 1);
    }
  }

  private takeOff(g: Gull, fromX: number, fromZ: number, urgency: number): void {
    _d.set(g.pos.x - fromX, 0, g.pos.z - fromZ);
    if (_d.lengthSq() < 0.01) _d.set(Math.random() - 0.5, 0, Math.random() - 0.5);
    _d.normalize();
    const sp = 2.5 + Math.random() * 2 * urgency;
    g.vel.set(_d.x * sp, 3.5 + Math.random() * 2.5 * urgency, _d.z * sp);
    g.state = 'fly';
    g.t = 0;
    g.flapping = true;
    g.dir = Math.random() < 0.5 ? 1 : -1;
    g.angle = Math.atan2(g.pos.z - g.flock.cz, g.pos.x - g.flock.cx);
  }

  /**
   * @param threat where Smal is (her car when driving), and how fast it moves
   * @param cars every car, for gulls clipped by one
   */
  update(dt: number, threat: Vector3, threatSpeed: number, driving: boolean, cars: readonly GullCar[], playerCar: GullCar | null): void {
    if (dt <= 0) return;
    this.time += dt;
    // cars are noticed late; someone running at them early
    const reach = driving ? (threatSpeed > 3 ? 4 + threatSpeed * 0.3 : 3) : threatSpeed > 4.5 ? 7 : 4.5;
    for (const f of this.flocks) {
      const near = Math.hypot(f.cx - threat.x, f.cz - threat.z) < f.r + reach * 1.3 + 4;
      let scattered = false;
      for (const g of f.gulls) {
        if (near && (g.state === 'perch' || g.state === 'land')) {
          const d = Math.hypot(g.pos.x - threat.x, g.pos.z - threat.z);
          if (d < reach * (driving ? g.nerve : 1) && Math.abs(g.pos.y - threat.y) < 6) {
            this.takeOff(g, threat.x, threat.z, driving ? 1.5 : 1);
            scattered = true;
          }
        }
        this.step(g, dt, near && threatSpeed > 1 ? threat : null);
        if (g.pos.y - g.home.y < 3) this.carHits(g, cars, playerCar);
      }
      if (scattered && Math.random() < 0.7) this.onScatter(f.cx, f.cy + 1, f.cz);
    }
    this.draw();
  }

  private carHits(g: Gull, cars: readonly GullCar[], playerCar: GullCar | null): void {
    if (g.tumble > 0) return;
    for (const c of cars) {
      if (!c.active || c.phys.speed < 3) continue;
      const p = c.phys.pos;
      const dx = g.pos.x - p.x;
      const dy = g.pos.y - p.y;
      const dz = g.pos.z - p.z;
      const d2 = dx * dx + dz * dz;
      if (c !== playerCar) {
        // other traffic just shoos them off the road
        if (d2 < 36 && (g.state === 'perch' || g.state === 'land')) this.takeOff(g, p.x, p.z, 1);
        continue;
      }
      if (c.phys.speed < 6 || d2 > 9 || dy < -1 || dy > 1.8) continue;
      const f = c.phys.fwd;
      const along = dx * f.x + dz * f.z;
      const side = Math.abs(dx * f.z - dz * f.x);
      if (along < -2.3 || along > 2.6 || side > 1.25) continue;
      const v = c.phys.vel;
      g.vel.set(v.x * 0.55 + (Math.random() - 0.5) * 3, 6 + Math.random() * 3, v.z * 0.55 + (Math.random() - 0.5) * 3);
      g.state = 'fly';
      g.t = 0;
      g.flapping = true;
      g.tumble = 0.9;
      this.onHit(g.pos.x, g.pos.y + 0.2, g.pos.z, true);
      return;
    }
  }

  private step(g: Gull, dt: number, threat: Vector3 | null): void {
    g.t += dt;
    const f = g.flock;
    switch (g.state) {
      case 'perch': {
        g.fold = Math.min(1, g.fold + dt * 4);
        g.flapping = false;
        g.pitch *= 0.9;
        g.bank *= 0.9;
        g.next -= dt;
        if (g.next <= 0) {
          g.next = 1.5 + Math.random() * 5;
          // turn about, sometimes with a little hop
          g.yaw += (Math.random() - 0.5) * 2.2;
          if (Math.random() < 0.25 && !g.floating) g.vel.y = 1.6;
        }
        if (g.vel.y !== 0 || g.pos.y > g.home.y) {
          g.vel.y -= 9.8 * dt;
          g.pos.y += g.vel.y * dt;
          if (g.pos.y <= g.home.y) {
            g.pos.y = g.home.y;
            g.vel.y = 0;
          }
        }
        if (g.floating) g.pos.y = g.home.y + Math.sin(this.time * 1.7 + g.flap) * 0.05;
        return;
      }
      case 'fly': {
        // climb away, then join the wheel overhead
        g.fold = Math.max(0, g.fold - dt * 6);
        g.flapping = true;
        g.vel.y += (g.vel.y < 4 ? 6 : -2) * dt;
        g.vel.multiplyScalar(1 - 0.25 * dt);
        if (g.t > 1.6 + Math.random() * 0.2) {
          g.state = 'circle';
          g.t = 0;
          g.height = 8 + Math.random() * 12;
          g.radius = f.r + 6 + Math.random() * 12;
        }
        break;
      }
      case 'circle': {
        g.fold = Math.max(0, g.fold - dt * 6);
        const speed = 7.5;
        g.angle += ((g.dir * speed) / g.radius) * dt;
        const tx = f.cx + Math.cos(g.angle) * g.radius;
        const tz = f.cz + Math.sin(g.angle) * g.radius;
        const ty = f.cy + g.height + Math.sin(this.time * 0.4 + g.flap) * 1.5;
        this.seek(g, tx, ty, tz, speed, 2.2, dt);
        g.next -= dt;
        if (g.next <= 0) {
          g.flapping = !g.flapping;
          g.next = g.flapping ? 0.6 + Math.random() * 0.8 : 1.5 + Math.random() * 3;
        }
        // settle once things are calm (gulls that started aloft stay up longer)
        const calm = !threat || Math.hypot(threat.x - f.cx, threat.z - f.cz) > f.r + 22;
        if (g.t > 10 + Math.random() * 0.1 && calm && Math.random() < dt * 0.25) {
          g.state = 'land';
          g.t = 0;
        }
        break;
      }
      case 'land': {
        const h = g.home;
        _d.set(h.x - g.pos.x, h.y - g.pos.y, h.z - g.pos.z);
        const dist = _d.length();
        g.flapping = dist < 6 || g.vel.y < -3;
        g.fold = Math.max(0, g.fold - dt * 4);
        const speed = Math.min(7, 1 + dist * 0.6);
        this.seek(g, h.x, h.y + Math.min(2, dist * 0.15), h.z, speed, 3, dt);
        if (dist < 0.35 || g.t > 25) {
          g.pos.copy(h);
          g.vel.set(0, 0, 0);
          g.state = 'perch';
          g.next = 1 + Math.random() * 3;
        }
        break;
      }
    }
    g.pos.addScaledVector(g.vel, dt);
    // face the way it flies; bank into turns
    const hs = Math.hypot(g.vel.x, g.vel.z);
    if (hs > 0.3) {
      const yaw = Math.atan2(g.vel.x, g.vel.z);
      let dy = yaw - g.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      g.yaw += dy * Math.min(1, dt * 5);
      g.bank += (Math.max(-0.7, Math.min(0.7, -dy * 2.5)) - g.bank) * Math.min(1, dt * 3);
    }
    g.pitch += (Math.max(-0.5, Math.min(0.5, -Math.atan2(g.vel.y, Math.max(1, hs)))) - g.pitch) * Math.min(1, dt * 4);
    if (g.tumble > 0) {
      g.tumble -= dt;
      g.bank += dt * 14;
      if (g.tumble <= 0) g.bank = 0;
    }
    g.flap += dt * (g.flapping ? 13 : 2);
  }

  private seek(g: Gull, x: number, y: number, z: number, speed: number, accel: number, dt: number): void {
    _d.set(x - g.pos.x, y - g.pos.y, z - g.pos.z);
    const len = _d.length();
    if (len > 1e-4) _d.multiplyScalar(Math.min(speed, len * 2) / len);
    g.vel.lerp(_d, Math.min(1, accel * dt));
  }

  private draw(): void {
    for (let i = 0; i < this.all.length; i++) {
      const g = this.all[i]!;
      _e.set(g.pitch, g.yaw, g.bank);
      _q.setFromEuler(_e);
      _p.copy(g.pos);
      // perched gulls stand on their feet
      if (g.state === 'perch') _p.y += g.floating ? 0.05 : 0.17 * SCALE;
      _m.compose(_p, _q, _big);
      this.body.setMatrixAt(i, _m);
      const beat = g.flapping ? Math.sin(g.flap) : Math.sin(g.flap) * 0.08;
      const lift = (1 - g.fold) * (0.12 + beat * 0.75) + g.fold * 0.1;
      // folded wings lie along the back, shorter and narrower
      _ws.set(1 - g.fold * 0.45, 1, 1 - g.fold * 0.5);
      for (const side of [1, -1]) {
        _e.set(0, side * g.fold * 1.5, side * lift, 'YXZ');
        _qw.setFromEuler(_e);
        _t.compose(_p.set(side * (0.07 + g.fold * 0.01), 0.04 + g.fold * 0.025, 0.03 + g.fold * 0.02), _qw, _ws);
        _w.multiplyMatrices(_m, _t);
        (side === 1 ? this.wingL : this.wingR).setMatrixAt(i, _w);
      }
    }
    this.body.instanceMatrix.needsUpdate = true;
    this.wingL.instanceMatrix.needsUpdate = true;
    this.wingR.instanceMatrix.needsUpdate = true;
  }
}
