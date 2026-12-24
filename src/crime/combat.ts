// Guns and explosions. Smal's pistol auto-aims at the best target in front
// of her (or out of the side window when driving); police officers shoot
// back. Cars catch fire when wrecked and go up a few seconds later.

import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  LineBasicMaterial,
  LineSegments,
  Vector3,
} from 'three';
import type { Ped, Peds } from '../ai/peds';
import type { Traffic } from '../ai/traffic';
import type { AudioSystem } from '../audio/audio';
import type { CameraRig } from '../camera/rig';
import type { EventBus } from '../core/events';
import { GROUPS, type Physics } from '../core/physics';
import type { Fx } from '../fx/fx';
import type { Hero } from '../player/hero';
import { vehicleColliders, type Vehicle } from '../vehicles/vehicle';

export interface CombatHost {
  physics: Physics;
  fx: Fx;
  audio: AudioSystem;
  events: EventBus;
  cam: CameraRig;
  hero: () => Hero;
  peds: () => Peds | null;
  traffic: () => Traffic | null;
  vehicles: () => readonly Vehicle[];
  /** Smal takes damage. */
  hurtHero(amount: number): void;
}

type Target = { ped: Ped; car: null; point: Vector3 } | { ped: null; car: Vehicle; point: Vector3 };

const TRACERS = 32;
const _o = new Vector3();
const _d = new Vector3();
const _t = new Vector3();
const _hit = new Vector3();
const _imp = new Vector3();

/** Short glowing streaks for bullets. */
class Tracers {
  readonly lines: LineSegments;
  private pos = new Float32Array(TRACERS * 6);
  private col = new Float32Array(TRACERS * 6);
  private age = new Float32Array(TRACERS).fill(9);
  private next = 0;
  private geo = new BufferGeometry();

  constructor() {
    const p = new BufferAttribute(this.pos, 3);
    p.setUsage(DynamicDrawUsage);
    const c = new BufferAttribute(this.col, 3);
    c.setUsage(DynamicDrawUsage);
    this.geo.setAttribute('position', p);
    this.geo.setAttribute('color', c);
    this.lines = new LineSegments(
      this.geo,
      new LineBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false }),
    );
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 6;
  }

  add(a: Vector3, b: Vector3): void {
    const i = this.next;
    this.next = (i + 1) % TRACERS;
    this.pos.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6);
    this.age[i] = 0;
  }

  update(dt: number): void {
    let any = false;
    for (let i = 0; i < TRACERS; i++) {
      const a = (this.age[i]! += dt);
      const k = Math.max(0, 1 - a / 0.09);
      if (k > 0) any = true;
      // bright at the muzzle end, dimmer at the far end
      this.col.set([1.0 * k, 0.85 * k, 0.5 * k, 0.6 * k, 0.4 * k, 0.15 * k], i * 6);
    }
    this.lines.visible = any;
    this.geo.getAttribute('position').needsUpdate = true;
    this.geo.getAttribute('color').needsUpdate = true;
  }
}

export class Combat {
  readonly tracers = new Tracers();
  private cd = 0;
  /** Seconds since Smal last fired (for the aiming pose). */
  sinceShot = 9;
  /** Vehicles Smal damaged last (for blame when they blow up). */
  private blame = new WeakSet<Vehicle>();

  constructor(private h: CombatHost) {}

  private loud(p: Vector3): number {
    const d = p.distanceTo(this.h.cam.camera.position);
    return Math.max(0, 1 - d / 120);
  }

  // ---- Smal's pistol ----------------------------------------------------

  private pickTarget(o: Vector3, fx: number, fz: number, range: number, cone: number, driving: Vehicle | null): Target | null {
    let best: Target | null = null;
    let bestScore = Infinity;
    const peds = this.h.peds();
    if (peds) {
      for (const p of peds.list) {
        if (!p.active || p.state === 'down') continue;
        const dx = p.pos.x - o.x;
        const dz = p.pos.z - o.z;
        const d = Math.hypot(dx, dz);
        if (d > range || d < 0.5) continue;
        const cos = (dx * fx + dz * fz) / d;
        if (cos < cone) continue;
        // police and anyone attacking her first
        const pri = p.role === 'police' ? 0.5 : p.state === 'fight' ? 0.6 : 1;
        const score = d * (2 - cos) * pri;
        if (score < bestScore) {
          bestScore = score;
          best = { ped: p, car: null, point: new Vector3(p.pos.x, p.pos.y + (p.state === 'tumble' ? 0.4 : 1.05), p.pos.z) };
        }
      }
    }
    for (const v of this.h.vehicles()) {
      if (!v.active || v === driving || v.wrecked) continue;
      const dx = v.phys.pos.x - o.x;
      const dz = v.phys.pos.z - o.z;
      const d = Math.hypot(dx, dz);
      if (d > range || d < 1) continue;
      const cos = (dx * fx + dz * fz) / d;
      if (cos < cone) continue;
      const pri = v.kind === 'police' || v.kind === 'warden' ? 0.8 : 1.6;
      const score = d * (2 - cos) * pri;
      if (score < bestScore) {
        bestScore = score;
        best = { ped: null, car: v, point: new Vector3(v.phys.pos.x, v.phys.pos.y + 0.3, v.phys.pos.z) };
      }
    }
    return best;
  }

  /** Called every fixed step while playing. */
  fixed(dt: number, firePressed: boolean): void {
    this.cd = Math.max(0, this.cd - dt);
    this.sinceShot += dt;
    if (!firePressed || this.cd > 0) return;
    const hero = this.h.hero();
    const car = hero.state === 'driving' ? hero.vehicle : null;
    if (!car && (hero.state !== 'foot' || hero.swimming)) return;
    this.cd = car ? 0.3 : 0.24;
    this.sinceShot = 0;

    let fx: number;
    let fz: number;
    if (car) {
      // drive-by: anything not behind the camera
      const cd = this.h.cam.camera.getWorldDirection(_d);
      const l = Math.hypot(cd.x, cd.z) || 1;
      fx = cd.x / l;
      fz = cd.z / l;
      _o.copy(car.phys.pos).addScaledVector(car.phys.up, 0.9);
    } else {
      fx = Math.sin(hero.facing);
      fz = Math.cos(hero.facing);
      _o.set(hero.pos.x + fx * 0.45, hero.pos.y - hero.footOffset + 1.35, hero.pos.z + fz * 0.45);
    }
    const target = this.pickTarget(_o, fx, fz, car ? 32 : 42, car ? -0.1 : 0.55, car);
    if (target) {
      _t.copy(target.point);
      if (!car) hero.facing = Math.atan2(_t.x - _o.x, _t.z - _o.z);
    } else {
      _t.set(_o.x + fx * 40, _o.y - 0.2, _o.z + fz * 40);
    }
    _d.subVectors(_t, _o).normalize();
    // a little spread
    _d.x += (Math.random() - 0.5) * 0.03;
    _d.y += (Math.random() - 0.5) * 0.02;
    _d.z += (Math.random() - 0.5) * 0.03;
    _d.normalize();
    this.shoot(_o, _d, 60, true, car);
    hero.firing = 0.25;
    this.h.events.emit('crime', { kind: 'gunfire', x: _o.x, z: _o.z });
  }

  /** Fire one bullet; resolves the nearest hit among world, cars and people. */
  private shoot(o: Vector3, d: Vector3, max: number, byPlayer: boolean, ignore: Vehicle | null, skipPed?: Ped): void {
    const { physics, fx, audio, events } = this.h;
    // world and cars
    const r = physics.ray;
    r.origin.x = o.x;
    r.origin.y = o.y;
    r.origin.z = o.z;
    r.dir.x = d.x;
    r.dir.y = d.y;
    r.dir.z = d.z;
    const hit = physics.world.castRayAndGetNormal(r, max, true, undefined, GROUPS.hitQuery, undefined, ignore?.phys.body);
    let dist = hit ? hit.timeOfImpact : max;
    const peds = this.h.peds();
    const ph = peds ? peds.raycast(o, d, dist, skipPed) : null;
    if (ph) dist = ph.t;
    _hit.copy(o).addScaledVector(d, dist);
    this.tracers.add(_t.copy(o).addScaledVector(d, 0.3), _hit);
    fx.impact(o.x + d.x * 0.35, o.y + d.y * 0.35, o.z + d.z * 0.35, 0.15);
    audio.play('gunshot', { volume: (byPlayer ? 0.8 : 0.6) * Math.max(0.15, this.loud(o)), pitch: 0.9 + Math.random() * 0.2 });
    events.emit('shot', { x: o.x, y: o.y, z: o.z, byPlayer });

    if (ph && peds) {
      const p = ph.ped;
      _imp.set(d.x * 4, 1.6, d.z * 4);
      if (byPlayer) events.emit('crime', { kind: p.role === 'police' ? 'copAssault' : 'shootPerson', x: p.pos.x, z: p.pos.z });
      peds.knock(p, _imp, 55, byPlayer);
      fx.dust(_hit.x, _hit.y, _hit.z, 1);
      return;
    }
    if (!hit) return;
    const v = vehicleColliders.get(hit.collider.handle);
    if (v) {
      fx.impact(_hit.x, _hit.y, _hit.z, 0.6);
      audio.play('scrape', { volume: 0.3 * this.loud(_hit), pitch: 1.6 });
      this.damageVehicle(v, 9, byPlayer);
      if (byPlayer && (v.kind === 'police' || v.kind === 'warden')) events.emit('crime', { kind: 'copAssault', x: _hit.x, z: _hit.z });
      return;
    }
    fx.impact(_hit.x, _hit.y, _hit.z, 0.25);
    fx.dust(_hit.x, _hit.y, _hit.z, 1);
    // knock loose things about
    const body = hit.collider.parent();
    if (body && body.isDynamic()) body.applyImpulseAtPoint({ x: d.x * 45, y: d.y * 45 + 10, z: d.z * 45 }, _hit, true);
  }

  // ---- police -----------------------------------------------------------

  /** An officer fires at Smal (or her car). */
  policeShoot(p: Ped): void {
    const hero = this.h.hero();
    const car = hero.state === 'driving' ? hero.vehicle : null;
    _o.set(p.pos.x + Math.sin(p.facing) * 0.4, p.pos.y + 1.4, p.pos.z + Math.cos(p.facing) * 0.4);
    if (car) _t.copy(car.phys.pos);
    else _t.set(hero.pos.x, hero.pos.y - hero.footOffset + 1.1, hero.pos.z);
    const dist = _o.distanceTo(_t);
    const moving = car ? car.phys.speed : Math.hypot(hero.vel.x, hero.vel.z);
    const chance = Math.max(0.12, Math.min(0.55, 0.6 - dist / 55 - moving * 0.015));
    const hits = Math.random() < chance;
    _d.subVectors(_t, _o).normalize();
    if (!hits) {
      _d.x += (Math.random() - 0.5) * 0.12;
      _d.y += (Math.random() - 0.3) * 0.08;
      _d.z += (Math.random() - 0.5) * 0.12;
      _d.normalize();
    }
    // the bullet itself, for sparks and tracers
    this.shoot(_o, _d, dist + (hits ? 0 : 20), false, null, p);
    if (hits) {
      if (car) {
        this.damageVehicle(car, 5, false);
        this.h.hurtHero(2.5);
      } else this.h.hurtHero(7);
    }
  }

  // ---- cars -------------------------------------------------------------

  damageVehicle(v: Vehicle, amount: number, byPlayer: boolean): void {
    if (byPlayer) this.blame.add(v);
    if (v.hurt(amount)) {
      this.h.audio.play('whoosh', { volume: 0.5 * this.loud(v.phys.pos), pitch: 0.6 });
      if (v.driver === 'player') this.h.events.emit('toast', { text: 'On fire! Get out!', ms: 2600, tone: 'warn' });
    }
  }

  /** Burning and smoking cars; explosions when the fire wins. */
  updateVehicles(dt: number): void {
    const fx = this.h.fx;
    for (const v of this.h.vehicles()) {
      if (!v.active) continue;
      const p = v.phys;
      // engine at the front
      _t.copy(p.pos).addScaledVector(p.fwd, v.spec.body[2] * 0.6).addScaledVector(p.up, v.spec.body[1] + 0.2);
      if (v.burning > 0) {
        v.burning += dt;
        fx.burn(_t.x, _t.y, _t.z, Math.min(1, 0.4 + v.burning * 0.25));
        if (v.burning > 5) this.explode(v);
      } else if (v.wrecked) {
        if (Math.random() < dt * 4) fx.smokePuff(_t.x, _t.y, _t.z, 0.12, 0.9);
      } else if (v.health < 40) {
        if (Math.random() < dt * (8 - v.health / 6)) fx.smokePuff(_t.x, _t.y, _t.z, 0.12 + (40 - v.health) / 200, 0.7);
      }
    }
  }

  explode(v: Vehicle): void {
    const { fx, audio, events, cam } = this.h;
    const c = v.phys.pos.clone();
    const byPlayer = this.blame.has(v);
    v.wreck();
    fx.explosion(c.x, c.y, c.z);
    audio.play('explosion', { volume: Math.max(0.2, this.loud(c)) });
    const dCam = c.distanceTo(cam.camera.position);
    cam.shake(Math.max(0, 1.2 - dCam / 40));
    v.phys.body.applyImpulse({ x: 0, y: v.spec.mass * 6, z: 0 }, true);
    v.phys.body.applyTorqueImpulse({ x: v.spec.mass * (Math.random() - 0.5) * 3, y: 0, z: v.spec.mass * (Math.random() - 0.5) * 3 }, true);
    events.emit('explosion', { x: c.x, y: c.y, z: c.z });
    if (byPlayer) events.emit('crime', { kind: 'carDestroyed', x: c.x, z: c.z });
    // blast: cars, people, Smal
    for (const o of this.h.vehicles()) {
      if (o === v || !o.active) continue;
      const d = o.phys.pos.distanceTo(c);
      if (d > 9) continue;
      const k = 1 - d / 9;
      _imp.subVectors(o.phys.pos, c).setY(0).normalize().multiplyScalar(o.spec.mass * 7 * k);
      _imp.y = o.spec.mass * 5 * k;
      o.phys.body.applyImpulse(_imp, true);
      if (k > 0.35) this.damageVehicle(o, 70 * k, byPlayer);
    }
    const peds = this.h.peds();
    if (peds) {
      for (const p of peds.list) {
        if (!p.active) continue;
        const d = Math.hypot(p.pos.x - c.x, p.pos.z - c.z);
        if (d > 9) continue;
        const k = 1 - d / 9;
        _imp.set(p.pos.x - c.x, 0, p.pos.z - c.z).normalize().multiplyScalar(10 * k);
        _imp.y = 5 + 5 * k;
        peds.knock(p, _imp, 120 * k, byPlayer);
      }
    }
    const hero = this.h.hero();
    if (hero.vehicle === v) {
      this.h.hurtHero(45);
      hero.exitVehicle();
    }
    const hd = Math.hypot(hero.pos.x - c.x, hero.pos.z - c.z);
    if (hd < 8 && hero.state !== 'driving') {
      const k = 1 - hd / 8;
      this.h.hurtHero(55 * k);
      hero.startTumble(_imp.set(hero.pos.x - c.x, 0, hero.pos.z - c.z).normalize().multiplyScalar(9 * k).setY(6 * k), 1 + k);
    } else if (hd < 8 && hero.vehicle) {
      this.damageVehicle(hero.vehicle, 40 * (1 - hd / 8), false);
    }
    this.h.traffic()?.scare(c.x, c.z, 70);
    peds?.scare(c.x, c.z, 50);
  }

  update(dt: number): void {
    this.tracers.update(dt);
  }
}
