// Guns and explosions. Smal's gun (the pistol, or whatever she has bought
// since) auto-aims at the best target in front of her, or out of the side
// window when driving; police officers shoot back. Cars catch fire when
// wrecked and go up a few seconds later.

import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Quaternion,
  Vector3,
} from 'three';
import { SIM } from '../config/tuning';
import type { Ped, Peds } from '../ai/peds';
import type { Traffic } from '../ai/traffic';
import type { AudioSystem } from '../audio/audio';
import type { CameraRig } from '../camera/rig';
import type { EventBus } from '../core/events';
import { GROUPS, type Physics } from '../core/physics';
import type { Fx } from '../fx/fx';
import type { Hero } from '../player/hero';
import type { Gun } from '../shop/catalogue';
import { vehicleColliders, type Vehicle } from '../vehicles/vehicle';
import { GeoBuilder } from '../world/geo';
import { worldMaterial } from '../world/materials';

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
  /** The gun in her hand. */
  gun: () => Gun;
  /** Sea level, or null inland (a grenade in the sea fizzles). */
  seaLevel: () => number | null;
  /** Smal takes damage. */
  hurtHero(amount: number): void;
}

/** What one bullet does. Police bullets use the pistol's numbers. */
interface Shot {
  damage: number;
  carDamage: number;
  push: number;
  /** The extra pellets of one blast: no sound, flash or 'shot' of their own. */
  quiet: boolean;
  tracer: number;
  pitch: number;
}

const POLICE_SHOT: Shot = { damage: 55, carDamage: 9, push: 1, quiet: false, tracer: 0xffd98a, pitch: 1 };

type Target = { ped: Ped; car: null; point: Vector3 } | { ped: null; car: Vehicle; point: Vector3 };

const TRACERS = 32;
const _o = new Vector3();
const _d = new Vector3();
const _t = new Vector3();
const _hit = new Vector3();
const _imp = new Vector3();
const _aim = new Vector3();
const _m = new Matrix4();
const _q = new Quaternion();
const _s = new Vector3();
const _x = new Vector3(1, 0, 0);
const _z = new Vector3(0, 0, 1);
const _shot: Shot = { ...POLICE_SHOT };

/** Short glowing streaks for bullets. */
class Tracers {
  readonly lines: LineSegments;
  private pos = new Float32Array(TRACERS * 6);
  private col = new Float32Array(TRACERS * 6);
  private age = new Float32Array(TRACERS).fill(9);
  private tint = new Float32Array(TRACERS * 3).fill(1);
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

  add(a: Vector3, b: Vector3, colour = 0xffd98a): void {
    const i = this.next;
    this.next = (i + 1) % TRACERS;
    this.pos.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6);
    this.tint.set([((colour >> 16) & 255) / 255, ((colour >> 8) & 255) / 255, (colour & 255) / 255], i * 3);
    this.age[i] = 0;
  }

  update(dt: number): void {
    let any = false;
    for (let i = 0; i < TRACERS; i++) {
      const a = (this.age[i]! += dt);
      const k = Math.max(0, 1 - a / 0.09);
      if (k > 0) any = true;
      // bright at the muzzle end, dimmer at the far end, in the gun's colour
      const r = this.tint[i * 3]!;
      const g = this.tint[i * 3 + 1]!;
      const b = this.tint[i * 3 + 2]!;
      this.col.set([r * k, g * k, b * k, r * 0.6 * k, g * 0.45 * k, b * 0.3 * k], i * 6);
    }
    this.lines.visible = any;
    this.geo.getAttribute('position').needsUpdate = true;
    this.geo.getAttribute('color').needsUpdate = true;
  }
}

/** A grenade or a rocket in flight. */
interface Projectile {
  kind: 'grenade' | 'rocket';
  pos: Vector3;
  vel: Vector3;
  age: number;
  /** Not hitting the car it came out of, for a moment. */
  ignore: Vehicle | null;
}

const PROJECTILES = 12;
/** Seconds from throw to bang. */
const GRENADE_FUSE = 1.9;
const ROCKET_SPEED = 46;
const ROCKET_LIFE = 2.6;
/** Metres a blast reaches. */
const BLAST_R = 9;

/** One instanced mesh draws every grenade and rocket in the air. */
function projectileMesh(): InstancedMesh {
  const g = new GeoBuilder();
  // a stubby olive body along z with a red nose: a rocket when stretched, a grenade when squashed
  g.cylinder(0, 0, -0.1, 1, 0.8, 8, 0x4a5a3a, 'z');
  g.cylinder(0, 0, 0.4, 1, 0.2, 8, 0xd8402f, 'z', 0xd8402f, 0.35);
  const m = new InstancedMesh(g.build(), worldMaterial(), PROJECTILES);
  m.count = 0;
  m.frustumCulled = false;
  m.castShadow = false;
  return m;
}

export class Combat {
  readonly tracers = new Tracers();
  /** Grenades and rockets in the air. */
  readonly projectileMesh = projectileMesh();
  private flying: Projectile[] = [];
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

  // ---- Smal's gun --------------------------------------------------------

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

  /** Called every fixed step while playing: a tap fires, and an automatic gun keeps firing while held. */
  fixed(dt: number, firePressed: boolean, fireHeld = false): void {
    this.cd = Math.max(0, this.cd - dt);
    this.sinceShot += dt;
    const gun = this.h.gun();
    if (!(firePressed || (gun.auto && fireHeld)) || this.cd > 0) return;
    const hero = this.h.hero();
    const car = hero.state === 'driving' ? hero.vehicle : null;
    if (!car && (hero.state !== 'foot' || hero.swimming)) return;
    this.cd = car ? gun.carCooldown : gun.cooldown;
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
    const range = car ? gun.carRange : gun.range;
    const target = this.pickTarget(_o, fx, fz, range, car ? -0.1 : gun.cone, car);
    if (target) {
      _t.copy(target.point);
      if (!car) hero.facing = Math.atan2(_t.x - _o.x, _t.z - _o.z);
    } else {
      _t.set(_o.x + fx * 40, _o.y - 0.2, _o.z + fz * 40);
    }
    _aim.subVectors(_t, _o).normalize();
    hero.firing = 0.25;
    if (gun.projectile) {
      this.launch(gun.projectile, _o, _t, car);
      this.h.events.emit('shot', { x: _o.x, y: _o.y, z: _o.z, byPlayer: true });
      this.h.events.emit('crime', { kind: 'gunfire', x: _o.x, z: _o.z });
      return;
    }
    const reach = Math.max(range * 1.4, 30);
    for (let i = 0; i < gun.pellets; i++) {
      // a little spread (a lot, for a blast of pellets)
      _d.copy(_aim);
      _d.x += (Math.random() - 0.5) * gun.spread;
      _d.y += (Math.random() - 0.5) * gun.spread * 0.6;
      _d.z += (Math.random() - 0.5) * gun.spread;
      _d.normalize();
      _shot.damage = gun.damage;
      _shot.carDamage = gun.carDamage;
      _shot.push = gun.push;
      _shot.quiet = i > 0;
      _shot.tracer = gun.tracer;
      _shot.pitch = gun.pitch;
      this.shoot(_o, _d, reach, true, car, undefined, _shot);
    }
    this.h.events.emit('crime', { kind: 'gunfire', x: _o.x, z: _o.z });
  }

  /** Fire one bullet; resolves the nearest hit among world, cars and people. */
  private shoot(o: Vector3, d: Vector3, max: number, byPlayer: boolean, ignore: Vehicle | null, skipPed?: Ped, shot: Shot = POLICE_SHOT): void {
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
    this.tracers.add(_t.copy(o).addScaledVector(d, 0.3), _hit, shot.tracer);
    if (!shot.quiet) {
      fx.impact(o.x + d.x * 0.35, o.y + d.y * 0.35, o.z + d.z * 0.35, 0.15);
      audio.play('gunshot', { volume: (byPlayer ? 0.8 : 0.6) * Math.max(0.15, this.loud(o)), pitch: shot.pitch * (0.9 + Math.random() * 0.2) });
      events.emit('shot', { x: o.x, y: o.y, z: o.z, byPlayer });
    }

    if (ph && peds) {
      const p = ph.ped;
      _imp.set(d.x * 4 * shot.push, 1.6 * Math.min(2, shot.push), d.z * 4 * shot.push);
      if (byPlayer) events.emit('crime', { kind: p.role === 'police' ? 'copAssault' : 'shootPerson', x: p.pos.x, z: p.pos.z });
      peds.knock(p, _imp, shot.damage, byPlayer);
      fx.dust(_hit.x, _hit.y, _hit.z, 1);
      return;
    }
    if (!hit) return;
    const v = vehicleColliders.get(hit.collider.handle);
    if (v) {
      fx.impact(_hit.x, _hit.y, _hit.z, 0.6);
      audio.play('scrape', { volume: 0.3 * this.loud(_hit), pitch: 1.6 });
      this.damageVehicle(v, shot.carDamage, byPlayer);
      if (byPlayer && (v.kind === 'police' || v.kind === 'warden')) events.emit('crime', { kind: 'copAssault', x: _hit.x, z: _hit.z });
      return;
    }
    fx.impact(_hit.x, _hit.y, _hit.z, 0.25);
    fx.dust(_hit.x, _hit.y, _hit.z, 1);
    // knock loose things about
    const body = hit.collider.parent();
    if (body && body.isDynamic()) body.applyImpulseAtPoint({ x: d.x * 45 * shot.push, y: d.y * 45 * shot.push + 10, z: d.z * 45 * shot.push }, _hit, true);
  }

  // ---- grenades and rockets ------------------------------------------------

  /** Throw a grenade at a point (an arc that lands there) or fire a rocket at it. */
  private launch(kind: 'grenade' | 'rocket', from: Vector3, at: Vector3, car: Vehicle | null): void {
    if (this.flying.length >= PROJECTILES) this.flying.shift();
    const vel = new Vector3();
    if (kind === 'rocket') {
      vel.subVectors(at, from).normalize().multiplyScalar(ROCKET_SPEED);
      // fired from a moving car, it keeps the car's speed and never falls behind it
      if (car) vel.add(car.phys.vel);
      this.h.audio.play('whoosh', { volume: 0.7, pitch: 0.8 });
    } else {
      // time of flight grows with distance; solve for the lob that lands on the point
      const dx = at.x - from.x;
      const dz = at.z - from.z;
      const d = Math.hypot(dx, dz);
      const t = Math.min(1.4, Math.max(0.5, d / 15));
      vel.set(dx / t, (at.y - from.y + 0.5 * SIM.gravity * t * t) / t, dz / t);
      this.h.audio.play('whoosh', { volume: 0.4, pitch: 1.4 });
    }
    this.flying.push({ kind, pos: from.clone(), vel, age: 0, ignore: car });
  }

  /** Every fixed step: move what is in the air, bounce grenades, and set things off. */
  private stepProjectiles(dt: number): void {
    const { physics } = this.h;
    const peds = this.h.peds();
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const p = this.flying[i]!;
      p.age += dt;
      if (p.kind === 'grenade') p.vel.y -= SIM.gravity * dt;
      const speed = p.vel.length();
      const step = speed * dt;
      let bang = p.kind === 'grenade' ? p.age >= GRENADE_FUSE : p.age >= ROCKET_LIFE;
      if (!bang && step > 1e-4) {
        _d.copy(p.vel).divideScalar(speed);
        const r = physics.ray;
        r.origin.x = p.pos.x;
        r.origin.y = p.pos.y;
        r.origin.z = p.pos.z;
        r.dir.x = _d.x;
        r.dir.y = _d.y;
        r.dir.z = _d.z;
        const skip = p.age < 0.4 ? p.ignore?.phys.body : undefined;
        const hit = physics.world.castRayAndGetNormal(r, step + 0.15, true, undefined, GROUPS.hitQuery, undefined, skip);
        const ph = peds ? peds.raycast(p.pos, _d, hit ? hit.timeOfImpact : step + 0.15) : null;
        if (p.kind === 'rocket') {
          if (ph || hit) {
            const t = ph ? ph.t : hit!.timeOfImpact;
            p.pos.addScaledVector(_d, Math.max(0, t - 0.1));
            // a rocket straight into a car sets it off at once
            const v = !ph && hit ? vehicleColliders.get(hit.collider.handle) : undefined;
            if (v) this.ignite(v, true, 0.25);
            bang = true;
          } else {
            p.pos.addScaledVector(p.vel, dt);
            if (Math.random() < 0.7) this.h.fx.smokePuff(p.pos.x - _d.x * 0.5, p.pos.y - _d.y * 0.5, p.pos.z - _d.z * 0.5, 0.1, 0.5);
          }
        } else if (hit) {
          // bounce off the ground, walls and cars, losing most of the speed
          p.pos.addScaledVector(_d, Math.max(0, hit.timeOfImpact - 0.05));
          const n = hit.normal;
          const vn = p.vel.x * n.x + p.vel.y * n.y + p.vel.z * n.z;
          p.vel.x = (p.vel.x - 2 * vn * n.x) * 0.45;
          p.vel.y = (p.vel.y - 2 * vn * n.y) * 0.35;
          p.vel.z = (p.vel.z - 2 * vn * n.z) * 0.45;
          if (Math.abs(vn) > 2) this.h.audio.play('scrape', { volume: 0.25 * this.loud(p.pos), pitch: 2.2 });
        } else {
          p.pos.addScaledVector(p.vel, dt);
        }
      }
      // into the sea: a damp fizzle
      const sea = this.h.seaLevel();
      if (!bang && sea !== null && p.pos.y < sea) {
        this.h.fx.dust(p.pos.x, sea, p.pos.z, 1);
        this.flying.splice(i, 1);
        continue;
      }
      if (bang) {
        this.flying.splice(i, 1);
        this.blast(p.pos.clone(), true, null, 0.5);
        this.h.events.emit('crime', { kind: 'gunfire', x: p.pos.x, z: p.pos.z });
      }
    }
  }

  /** Draw what is in the air: rockets along their path, grenades tumbling. */
  private drawProjectiles(): void {
    const m = this.projectileMesh;
    let n = 0;
    for (const p of this.flying) {
      if (p.kind === 'rocket') {
        _s.set(0.08, 0.08, 0.55);
        _q.setFromUnitVectors(_z, _d.copy(p.vel).normalize());
      } else {
        _s.set(0.1, 0.1, 0.13);
        _q.setFromAxisAngle(_x, p.age * 9);
      }
      _m.compose(p.pos, _q, _s);
      m.setMatrixAt(n++, _m);
    }
    m.count = n;
    m.visible = n > 0;
    m.instanceMatrix.needsUpdate = true;
  }

  /** Set a car alight so it goes up in a moment (a chain reaction waits a beat between cars). */
  private ignite(v: Vehicle, byPlayer: boolean, delay: number): void {
    if (v.wrecked) return;
    if (byPlayer) this.blame.add(v);
    const was = v.burning > 0;
    v.health = 0;
    v.burning = Math.max(v.burning, 5 - delay);
    if (!was) this.h.events.emit('car:alight', { vehicleId: v.id, byPlayer });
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
    // the bullet itself, for sparks and tracers (through her own car: a hit on it is counted below)
    this.shoot(_o, _d, dist + (hits ? 0 : 20), false, car, p);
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
      this.h.events.emit('car:alight', { vehicleId: v.id, byPlayer });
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
    const c = v.phys.pos.clone();
    const byPlayer = this.blame.has(v);
    v.wreck();
    v.phys.body.applyImpulse({ x: 0, y: v.spec.mass * 6, z: 0 }, true);
    v.phys.body.applyTorqueImpulse({ x: v.spec.mass * (Math.random() - 0.5) * 3, y: 0, z: v.spec.mass * (Math.random() - 0.5) * 3 }, true);
    if (byPlayer) this.h.events.emit('crime', { kind: 'carDestroyed', x: c.x, z: c.z });
    this.blast(c, byPlayer, v, 1);
  }

  /**
   * A blast at a point: a burning car going up, a grenade or a rocket. Throws
   * cars, people and Smal about; cars close in catch fire. `self` scales what
   * it does to her (her own grenades hurt her half as much).
   */
  private blast(c: Vector3, byPlayer: boolean, source: Vehicle | null, self: number): void {
    const { fx, audio, events, cam } = this.h;
    fx.explosion(c.x, c.y, c.z);
    audio.play('explosion', { volume: Math.max(0.2, this.loud(c)) });
    const dCam = c.distanceTo(cam.camera.position);
    cam.shake(Math.max(0, 1.2 - dCam / 40));
    events.emit('explosion', { x: c.x, y: c.y, z: c.z });
    // blast: cars, people, Smal
    for (const o of this.h.vehicles()) {
      if (o === source || !o.active) continue;
      const d = o.phys.pos.distanceTo(c);
      if (d > BLAST_R) continue;
      const k = 1 - d / BLAST_R;
      _imp.subVectors(o.phys.pos, c).setY(0).normalize().multiplyScalar(o.spec.mass * 7 * k);
      _imp.y = o.spec.mass * 5 * k;
      o.phys.body.applyImpulse(_imp, true);
      // right on top of it: it goes up too, a beat later
      if (!source && k > 0.72) this.ignite(o, byPlayer, 0.6);
      else if (k > 0.35) this.damageVehicle(o, 70 * k, byPlayer);
    }
    const peds = this.h.peds();
    if (peds) {
      for (const p of peds.list) {
        if (!p.active) continue;
        const d = Math.hypot(p.pos.x - c.x, p.pos.z - c.z);
        if (d > BLAST_R) continue;
        const k = 1 - d / BLAST_R;
        _imp.set(p.pos.x - c.x, 0, p.pos.z - c.z).normalize().multiplyScalar(10 * k);
        _imp.y = 5 + 5 * k;
        peds.knock(p, _imp, 120 * k, byPlayer);
      }
    }
    const hero = this.h.hero();
    if (source && hero.vehicle === source) {
      this.h.hurtHero(45);
      hero.exitVehicle();
    }
    const hd = Math.hypot(hero.pos.x - c.x, hero.pos.z - c.z);
    if (hd < 8 && hero.state !== 'driving') {
      const k = 1 - hd / 8;
      this.h.hurtHero(55 * k * self);
      hero.startTumble(_imp.set(hero.pos.x - c.x, 0, hero.pos.z - c.z).normalize().multiplyScalar(9 * k).setY(6 * k), 1 + k);
    } else if (hd < 8 && hero.vehicle) {
      this.damageVehicle(hero.vehicle, 40 * (1 - hd / 8), false);
    }
    this.h.traffic()?.scare(c.x, c.z, 70);
    peds?.scare(c.x, c.z, 50);
  }

  /** Every fixed step: grenades and rockets fly. */
  fixedProjectiles(dt: number): void {
    if (this.flying.length) this.stepProjectiles(dt);
  }

  update(dt: number): void {
    this.tracers.update(dt);
    if (this.flying.length || this.projectileMesh.count) this.drawProjectiles();
  }
}
