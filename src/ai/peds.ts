// The people of Gullhaven: they stroll the pavements, cross where they like,
// grumble when shoved, run from trouble, put their hands up at gunpoint,
// fly over bonnets and get back up. Police officers on foot share the same
// bodies and add chasing, arresting and shooting.
//
// Walking people have no physics body (cars would stop dead against them);
// hits are found in code. A knocked-over person becomes a dynamic capsule
// until they come to rest.

import type RAPIER from '@dimforge/rapier3d-compat';
import { Group, Vector3, type Camera } from 'three';
import { policeLook, randomLook } from '../characters/looks';
import { Animator, buildCharacter, type AnimInput, type Character } from '../characters/rig';
import { zoomOf } from '../core/lod';
import { GROUPS, RAPIER as R, type Physics } from '../core/physics';
import type { Vehicle } from '../vehicles/vehicle';
import type { Walkway } from '../world/roads';
import type { Obstacle } from './driver';
import { inView } from './traffic';

/** People further than this from the camera get the cheaper body, back inside PED_NEAR (at the usual zoom). */
const PED_FAR = 28;
const PED_NEAR = 24;

export type PedRole = 'civ' | 'police';
export type PedState =
  | 'walk'
  | 'idle'
  | 'flee'
  | 'cower'
  | 'fight'
  | 'complain'
  | 'tumble'
  | 'down'
  | 'getup'
  | 'chase'
  | 'shoot';

export interface Ped {
  id: number;
  role: PedRole;
  ch: Character;
  anim: Animator;
  active: boolean;
  /** Feet position. */
  pos: Vector3;
  prev: Vector3;
  vel: Vector3;
  facing: number;
  state: PedState;
  t: number;
  dur: number;
  walkway: number;
  wi: number;
  dir: 1 | -1;
  cross: { x: number; z: number; walkway: number; wi: number; dir: 1 | -1 } | null;
  groundY: number;
  groundT: number;
  health: number;
  tough: boolean;
  body: RAPIER.RigidBody | null;
  threat: Vector3;
  mugged: boolean;
  punch: number;
  firing: number;
  aiming: boolean;
  attackCd: number;
  hidden: number;
  walkSpeed: number;
  /** Seconds since last seeing Smal (police). */
  lostT: number;
  /** Index of the hangout they mill about in, or -1 on the pavements. */
  hang: number;
}

/** Places where people stand about rather than walk the pavements. */
export interface Hangout {
  x: number;
  z: number;
  r: number;
}

export interface PedHost {
  physics: Physics;
  camera: Camera;
  /** Smal's feet, whether she is on foot, and her car if any. */
  heroFeet(): Vector3;
  heroOnFoot(): boolean;
  heroSpeed(): number;
  heroVehicle(): Vehicle | null;
  heroDown(): boolean;
  heat(): number;
  /** Someone was knocked out; byPlayer if Smal did it. */
  onKnockedOut(p: Ped, byPlayer: boolean): void;
  /** A person or officer was hurt by Smal (for crimes). */
  onHurtByPlayer(p: Ped, amount: number): void;
  onPunchHero(p: Ped): void;
  onPoliceShoot(p: Ped): void;
  onArrest(dt: number): void;
  onMugged(p: Ped): void;
  onComplain(p: Ped): void;
}

const WALK_END_REACH = 26;
const MAX_RAGDOLLS = 10;
const _v = new Vector3();
const _w = new Vector3();
let nextId = 1;

export class Peds {
  readonly root = new Group();
  readonly list: Ped[] = [];
  /** Civilians to keep about. */
  target = 26;
  private ends: { walkway: number; end: 0 | 1 }[][][] = [];
  private timer = 0;
  private ragdolls = 0;
  private obstacleCache: Obstacle[] = [];

  constructor(
    private walkways: Walkway[],
    private host: PedHost,
    private hangouts: Hangout[] = [],
    civilians = 40,
    officers = 10,
  ) {
    for (let k = 0; k < civilians + officers; k++) {
      const role: PedRole = k < civilians ? 'civ' : 'police';
      const ch = buildCharacter(role === 'police' ? policeLook() : randomLook());
      ch.root.visible = false;
      this.root.add(ch.root);
      this.list.push({
        id: nextId++,
        role,
        ch,
        anim: new Animator(ch),
        active: false,
        pos: new Vector3(),
        prev: new Vector3(),
        vel: new Vector3(),
        facing: 0,
        state: 'walk',
        t: 0,
        dur: 0,
        walkway: 0,
        wi: 0,
        dir: 1,
        cross: null,
        groundY: 0,
        groundT: 0,
        health: 100,
        tough: false,
        body: null,
        threat: new Vector3(),
        mugged: false,
        punch: 0,
        firing: 0,
        aiming: false,
        attackCd: 0,
        hidden: 0,
        walkSpeed: 1.4,
        lostT: 0,
        hang: -1,
      });
    }
    // which walkway ends are close enough to cross between
    this.ends = walkways.map(() => [[], []]);
    walkways.forEach((a, ai) => {
      for (const ea of [0, 1] as const) {
        const pa = ea === 0 ? a.pts[0]! : a.pts[a.pts.length - 1]!;
        walkways.forEach((b, bi) => {
          if (bi === ai) return;
          for (const eb of [0, 1] as const) {
            const pb = eb === 0 ? b.pts[0]! : b.pts[b.pts.length - 1]!;
            if (Math.hypot(pa.x - pb.x, pa.z - pb.z) < WALK_END_REACH) this.ends[ai]![ea]!.push({ walkway: bi, end: eb });
          }
        });
      }
    });
  }

  get activeCount(): number {
    let n = 0;
    for (const p of this.list) if (p.active) n++;
    return n;
  }

  // ---- lifecycle --------------------------------------------------------

  private setState(p: Ped, s: PedState, dur = 0): void {
    p.state = s;
    p.t = 0;
    p.dur = dur;
    p.aiming = false;
  }

  private activate(p: Ped, x: number, y: number, z: number): void {
    p.active = true;
    p.pos.set(x, y, z);
    p.prev.copy(p.pos);
    p.vel.set(0, 0, 0);
    p.groundY = y;
    p.groundT = 0;
    p.health = 100;
    p.mugged = false;
    p.cross = null;
    p.hidden = 0;
    p.lostT = 0;
    p.punch = 0;
    p.firing = 0;
    p.attackCd = 1;
    p.hang = -1;
    p.tough = p.role === 'police' || Math.random() < 0.22;
    p.walkSpeed = 1.15 + Math.random() * 0.5;
    p.ch.root.visible = true;
  }

  private deactivate(p: Ped): void {
    if (p.body) this.dropBody(p);
    p.active = false;
    p.ch.root.visible = false;
  }

  /** Put a person on the nearest pavement walking somewhere. */
  private joinWalkway(p: Ped): boolean {
    const n = this.nearestWalkway(p.pos.x, p.pos.z, 40);
    if (!n) return false;
    const w = this.walkways[n.walkway]!;
    const q = w.pts[n.i]!;
    p.cross = { x: q.x, z: q.z, walkway: n.walkway, wi: n.i, dir: Math.random() < 0.5 ? 1 : -1 };
    return true;
  }

  nearestWalkway(x: number, z: number, max: number): { walkway: number; i: number; d: number } | null {
    let best: { walkway: number; i: number; d: number } | null = null;
    for (let k = 0; k < this.walkways.length; k++) {
      const pts = this.walkways[k]!.pts;
      for (let i = 0; i < pts.length; i += 2) {
        const d = Math.hypot(pts[i]!.x - x, pts[i]!.z - z);
        if (d < max && (!best || d < best.d)) best = { walkway: k, i, d };
      }
    }
    return best;
  }

  /** Spawn a person at a point (a carjacked driver, an officer from a car). */
  spawnAt(role: PedRole, x: number, y: number, z: number, facing: number): Ped | null {
    const p = this.list.find((q) => !q.active && q.role === role);
    if (!p) return null;
    this.activate(p, x, y, z);
    p.facing = facing;
    if (role === 'police') this.setState(p, 'chase');
    else this.setState(p, 'idle', 0.5);
    return p;
  }

  /** Keep the right number of people around the focus point. */
  manage(dt: number, fx: number, fz: number): void {
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 0.5;
    const cam = this.host.camera;
    let civs = 0;
    for (const p of this.list) {
      if (!p.active) continue;
      const d = Math.hypot(p.pos.x - fx, p.pos.z - fz);
      const seen = inView(cam, p.pos.x, p.pos.y + 1, p.pos.z, 0.2, 140);
      p.hidden = seen ? 0 : p.hidden + 0.5;
      const lostCop = p.role === 'police' && this.host.heat() === 0 && p.hidden > 4;
      if (d > 190 || (d > 110 && p.hidden > 1) || lostCop) {
        this.deactivate(p);
        continue;
      }
      if (p.role === 'civ') civs++;
    }
    if (civs >= this.target || !this.walkways.length) return;
    for (let tries = 0; tries < 8 && civs < this.target; tries++) {
      // now and then, fill a nearby hangout instead
      if (this.hangouts.length && Math.random() < 0.3) {
        const hi = Math.floor(Math.random() * this.hangouts.length);
        const hg = this.hangouts[hi]!;
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * hg.r;
        const x = hg.x + Math.cos(a) * r;
        const z = hg.z + Math.sin(a) * r;
        const d = Math.hypot(x - fx, z - fz);
        if (d > 110 || (d < 40 && inView(cam, x, 1, z, 0.25, 140))) continue;
        const y = this.host.physics.groundHeight(x, z, 60);
        if (y === null) continue;
        const p = this.list.find((o) => !o.active && o.role === 'civ');
        if (!p) return;
        this.activate(p, x, y, z);
        p.hang = hi;
        p.facing = Math.random() * Math.PI * 2;
        this.setState(p, 'idle', 1 + Math.random() * 5);
        civs++;
        continue;
      }
      const k = Math.floor(Math.random() * this.walkways.length);
      const w = this.walkways[k]!;
      const i = Math.floor(Math.random() * w.pts.length);
      const q = w.pts[i]!;
      const d = Math.hypot(q.x - fx, q.z - fz);
      if (d < 22 || d > 110) continue;
      if (d < 45 && inView(cam, q.x, q.y + 1, q.z, 0.25, 140)) continue;
      const p = this.list.find((o) => !o.active && o.role === 'civ');
      if (!p) return;
      this.activate(p, q.x, q.y, q.z);
      p.walkway = k;
      p.wi = i;
      p.dir = Math.random() < 0.5 ? 1 : -1;
      this.setState(p, Math.random() < 0.15 ? 'idle' : 'walk', 2 + Math.random() * 5);
      civs++;
    }
  }

  // ---- reactions --------------------------------------------------------

  /** Gunfire, crashes, explosions: everyone near runs (or freezes). */
  scare(x: number, z: number, radius: number): void {
    for (const p of this.list) {
      if (!p.active || p.role !== 'civ') continue;
      if (!['walk', 'idle', 'complain'].includes(p.state)) continue;
      const d = Math.hypot(p.pos.x - x, p.pos.z - z);
      if (d > radius) continue;
      p.threat.set(x, 0, z);
      if (d < 9 && Math.random() < 0.35) this.setState(p, 'cower', 2 + Math.random() * 3);
      else this.startFlee(p, 7 + Math.random() * 6);
    }
  }

  /** Smal points a gun at someone close: hands up, then hand over cash. */
  aimedAt(p: Ped): void {
    if (p.role !== 'civ' || !p.active) return;
    if (p.state === 'walk' || p.state === 'idle' || p.state === 'complain') {
      this.setState(p, 'cower', 2.5);
      p.threat.copy(this.host.heroFeet());
    }
  }

  private startFlee(p: Ped, dur: number): void {
    this.setState(p, 'flee', dur);
    if (p.hang >= 0) {
      p.hang = -1;
      // run directly away for a bit, then find a pavement
      const dx = p.pos.x - p.threat.x;
      const dz = p.pos.z - p.threat.z;
      const l = Math.hypot(dx, dz) || 1;
      const x = p.pos.x + (dx / l) * 14;
      const z = p.pos.z + (dz / l) * 14;
      const n = this.nearestWalkway(x, z, 60);
      if (n) {
        const q = this.walkways[n.walkway]!.pts[n.i]!;
        p.cross = { x: q.x, z: q.z, walkway: n.walkway, wi: n.i, dir: Math.random() < 0.5 ? 1 : -1 };
      }
      return;
    }
    if (!p.cross) {
      // run whichever way along the pavement leads away
      const w = this.walkways[p.walkway];
      if (w) {
        const a = w.pts[Math.max(0, p.wi - 3)]!;
        const b = w.pts[Math.min(w.pts.length - 1, p.wi + 3)]!;
        const da = Math.hypot(a.x - p.threat.x, a.z - p.threat.z);
        const db = Math.hypot(b.x - p.threat.x, b.z - p.threat.z);
        p.dir = db > da ? 1 : -1;
      }
    }
  }

  /** Knock someone flying. */
  knock(p: Ped, vel: Vector3, damage: number, byPlayer: boolean): void {
    if (!p.active) return;
    const wasUp = p.health > 0;
    p.health -= damage;
    if (byPlayer) this.host.onHurtByPlayer(p, damage);
    if (p.body) {
      p.body.setLinvel({ x: vel.x, y: vel.y, z: vel.z }, true);
      return;
    }
    p.cross = null;
    this.setState(p, 'tumble');
    if (this.ragdolls < MAX_RAGDOLLS) {
      const world = this.host.physics.world;
      const b = world.createRigidBody(
        R.RigidBodyDesc.dynamic()
          .setTranslation(p.pos.x, p.pos.y + 0.8, p.pos.z)
          .setLinvel(vel.x, vel.y, vel.z)
          .setAngularDamping(2)
          .setLinearDamping(0.4)
          .setCcdEnabled(true)
          .lockRotations(),
      );
      world.createCollider(
        R.ColliderDesc.capsule(0.45, 0.28).setMass(65).setFriction(0.9).setRestitution(0.15).setCollisionGroups(GROUPS.ped),
        b,
      );
      p.body = b;
      this.ragdolls++;
    } else {
      p.vel.copy(vel).multiplyScalar(0.4);
    }
    if (wasUp && p.health <= 0) this.host.onKnockedOut(p, byPlayer);
  }

  private dropBody(p: Ped): void {
    if (!p.body) return;
    this.host.physics.world.removeRigidBody(p.body);
    p.body = null;
    this.ragdolls--;
  }

  /** Smal shoves or punches in front of her. Returns how many she hit. */
  shove(x: number, z: number, facing: number, power: number): number {
    const fx = Math.sin(facing);
    const fz = Math.cos(facing);
    let n = 0;
    for (const p of this.list) {
      if (!p.active || p.state === 'tumble' || p.state === 'down') continue;
      const dx = p.pos.x - x;
      const dz = p.pos.z - z;
      const d = Math.hypot(dx, dz);
      if (d > 1.9 || d < 0.01) continue;
      if ((dx * fx + dz * fz) / d < 0.35) continue;
      n++;
      const dmg = 34 * power;
      if (p.health - dmg <= 0 || power > 1.2) {
        this.knock(p, _v.set(fx * 5.5 * power, 2.6, fz * 5.5 * power), dmg, true);
        continue;
      }
      p.health -= dmg;
      this.host.onHurtByPlayer(p, dmg);
      p.vel.set(fx * 3, 0, fz * 3);
      p.threat.set(x, 0, z);
      p.punch = 0;
      if (p.role === 'police' || p.tough) this.setState(p, p.role === 'police' ? 'chase' : 'fight', 10);
      else if (Math.random() < 0.5) {
        this.setState(p, 'complain', 1.4);
        this.host.onComplain(p);
      } else this.startFlee(p, 8);
    }
    return n;
  }

  /** Nearest person hit by a ray, as distance along it. */
  raycast(o: Vector3, d: Vector3, max: number, skip?: Ped): { ped: Ped; t: number } | null {
    let best: { ped: Ped; t: number } | null = null;
    for (const p of this.list) {
      if (!p.active || p === skip) continue;
      const lying = p.state === 'down' || p.state === 'tumble';
      const cy = p.pos.y + (lying ? 0.25 : 0.95);
      const r = lying ? 0.5 : 0.36;
      const half = lying ? 0.2 : 0.65;
      // ray vs vertical capsule, approximated by a cylinder plus the slab test
      const ox = o.x - p.pos.x;
      const oz = o.z - p.pos.z;
      const a = d.x * d.x + d.z * d.z;
      const b = 2 * (ox * d.x + oz * d.z);
      const c = ox * ox + oz * oz - r * r;
      const disc = b * b - 4 * a * c;
      if (a < 1e-6 || disc < 0) continue;
      const t = (-b - Math.sqrt(disc)) / (2 * a);
      if (t < 0 || t > max) continue;
      const y = o.y + d.y * t;
      if (Math.abs(y - cy) > half + r) continue;
      if (!best || t < best.t) best = { ped: p, t };
    }
    return best;
  }

  /** Cars hitting people (call after the physics step). */
  carHits(vehicles: readonly Vehicle[]): void {
    for (const v of vehicles) {
      if (!v.active) continue;
      const ph = v.phys;
      const sp = ph.speed;
      if (sp < 2.2) continue;
      const hx = v.spec.body[0] + 0.35;
      const hz = v.spec.body[2] + 0.35;
      for (const p of this.list) {
        if (!p.active || p.body) continue;
        const dx = p.pos.x - ph.pos.x;
        const dz = p.pos.z - ph.pos.z;
        if (Math.abs(dx) > 4 || Math.abs(dz) > 4) continue;
        const dy = p.pos.y + 0.9 - ph.pos.y;
        if (Math.abs(dy) > 1.8) continue;
        const f = dx * ph.fwd.x + dz * ph.fwd.z;
        const u = dx * ph.right.x + dz * ph.right.z;
        if (Math.abs(f) > hz || Math.abs(u) > hx) continue;
        const side = u >= 0 ? 1 : -1;
        _w.set(ph.vel.x * 0.85 + ph.right.x * side * 2, 2.5 + sp * 0.18, ph.vel.z * 0.85 + ph.right.z * side * 2);
        this.knock(p, _w, sp * 7, v.driver === 'player');
        // a person is not a wall, but the car feels it
        ph.body.applyImpulse({ x: -ph.vel.x * 35, y: 0, z: -ph.vel.z * 35 }, true);
      }
    }
  }

  /** People as things for traffic to brake for. */
  obstacles(): Obstacle[] {
    const out = this.obstacleCache;
    out.length = 0;
    for (const p of this.list) {
      if (!p.active) continue;
      out.push({ x: p.pos.x, z: p.pos.z, r: p.state === 'down' ? 0.9 : 0.4, person: true });
    }
    return out;
  }

  // ---- simulation -------------------------------------------------------

  step(dt: number): void {
    for (const p of this.list) {
      if (!p.active) continue;
      p.prev.copy(p.pos);
      p.t += dt;
      p.punch = Math.max(0, p.punch - dt * 2.5);
      p.firing = Math.max(0, p.firing - dt * 3);
      p.attackCd = Math.max(0, p.attackCd - dt);
      try {
        this.think(p, dt);
      } catch (err) {
        console.warn('[peds] think failed', err);
        this.deactivate(p);
      }
    }
  }

  private think(p: Ped, dt: number): void {
    const host = this.host;
    switch (p.state) {
      case 'tumble': {
        if (p.body) {
          const t = p.body.translation();
          const lv = p.body.linvel();
          p.pos.set(t.x, t.y - 0.73, t.z);
          const sp = Math.hypot(lv.x, lv.y, lv.z);
          if ((p.t > 0.9 && sp < 1.0) || p.t > 5) {
            this.dropBody(p);
            const g = host.physics.groundHeight(p.pos.x, p.pos.z, p.pos.y + 1.5);
            if (g !== null) p.pos.y = g;
            p.groundY = p.pos.y;
            this.setState(p, p.health <= 0 ? 'down' : 'getup', p.health <= 0 ? 7 + Math.random() * 6 : 1.1);
          }
        } else {
          p.pos.addScaledVector(p.vel, dt);
          p.vel.multiplyScalar(Math.max(0, 1 - dt * 3));
          if (p.t > 0.8) this.setState(p, p.health <= 0 ? 'down' : 'getup', p.health <= 0 ? 7 : 1.1);
        }
        return;
      }
      case 'down':
        if (p.t > p.dur) {
          p.health = 60;
          this.setState(p, 'getup', 1.2);
        }
        return;
      case 'getup':
        if (p.t > p.dur) {
          p.threat.copy(host.heroFeet());
          if (p.role === 'police') this.setState(p, 'chase');
          else if (p.tough && host.heroOnFoot() && Math.random() < 0.6) this.setState(p, 'fight', 10);
          else this.startFlee(p, 10);
        }
        return;
      case 'cower':
        if (!p.mugged && p.t > 1.1 && Math.hypot(p.pos.x - host.heroFeet().x, p.pos.z - host.heroFeet().z) < 9) {
          p.mugged = true;
          host.onMugged(p);
        }
        if (p.t > p.dur) this.startFlee(p, 8);
        this.slide(p, dt);
        return;
      case 'complain': {
        const h = host.heroFeet();
        this.face(p, h.x - p.pos.x, h.z - p.pos.z, dt);
        this.slide(p, dt);
        if (p.t > p.dur) this.setState(p, 'walk');
        return;
      }
      case 'idle':
        this.slide(p, dt);
        if (p.t > p.dur) this.setState(p, 'walk');
        return;
      case 'walk':
        this.follow(p, dt, p.walkSpeed, false);
        if (Math.random() < dt * 0.01) this.setState(p, 'idle', 2 + Math.random() * 4);
        return;
      case 'flee':
        this.follow(p, dt, 4.4, true);
        if (p.t > p.dur) this.setState(p, 'walk');
        return;
      case 'fight':
        this.fight(p, dt);
        return;
      case 'chase':
      case 'shoot':
        this.police(p, dt);
        return;
    }
  }

  private face(p: Ped, dx: number, dz: number, dt: number, rate = 8): void {
    if (dx * dx + dz * dz < 1e-4) return;
    const target = Math.atan2(dx, dz);
    const d = Math.atan2(Math.sin(target - p.facing), Math.cos(target - p.facing));
    p.facing += d * Math.min(1, rate * dt);
  }

  /** Drift to a stop from any push. */
  private slide(p: Ped, dt: number): void {
    if (p.vel.lengthSq() > 1e-4) {
      p.pos.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(Math.max(0, 1 - dt * 6));
      this.ground(p, dt, true);
    }
  }

  private ground(p: Ped, dt: number, probe: boolean): void {
    p.groundT -= dt;
    if (probe && p.groundT <= 0) {
      p.groundT = 0.2;
      const g = this.host.physics.groundHeight(p.pos.x, p.pos.z, p.pos.y + 1.4);
      if (g !== null && Math.abs(g - p.pos.y) < 3) p.groundY = g;
    }
    p.pos.y += (p.groundY - p.pos.y) * Math.min(1, dt * 12);
  }

  /** Move towards a point at a speed; returns the remaining distance. */
  private moveTo(p: Ped, x: number, z: number, speed: number, dt: number): number {
    const dx = x - p.pos.x;
    const dz = z - p.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > 1e-3) {
      const step = Math.min(d, speed * dt);
      p.vel.set((dx / d) * speed, 0, (dz / d) * speed);
      p.pos.x += (dx / d) * step;
      p.pos.z += (dz / d) * step;
      this.face(p, dx, dz, dt);
    }
    return d;
  }

  /** Walk (or run) along the pavement, crossing to the next one at the ends. */
  private follow(p: Ped, dt: number, speed: number, fleeing: boolean): void {
    if (p.hang >= 0 && !fleeing) {
      const hg = this.hangouts[p.hang]!;
      if (!p.cross) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * hg.r;
        p.cross = { x: hg.x + Math.cos(a) * r, z: hg.z + Math.sin(a) * r, walkway: -1, wi: 0, dir: 1 };
      }
      const left = this.moveTo(p, p.cross.x, p.cross.z, speed * 0.8, dt);
      this.ground(p, dt, true);
      if (left < 0.4) {
        p.cross = null;
        this.setState(p, 'idle', 2 + Math.random() * 6);
      }
      return;
    }
    if (p.cross) {
      const left = this.moveTo(p, p.cross.x, p.cross.z, speed, dt);
      this.ground(p, dt, true);
      if (left < 0.5) {
        p.walkway = p.cross.walkway;
        p.wi = p.cross.wi;
        p.dir = p.cross.dir;
        p.cross = null;
      }
      return;
    }
    const w = this.walkways[p.walkway];
    if (!w) {
      this.joinWalkway(p);
      return;
    }
    const q = w.pts[p.wi];
    if (!q) {
      this.endOfWalkway(p, fleeing);
      return;
    }
    const left = this.moveTo(p, q.x, q.z, speed, dt);
    p.groundY = q.y;
    this.ground(p, dt, false);
    if (left < 0.6) {
      p.wi += p.dir;
      if (p.wi < 0 || p.wi >= w.pts.length) this.endOfWalkway(p, fleeing);
    }
  }

  private endOfWalkway(p: Ped, fleeing: boolean): void {
    const end: 0 | 1 = p.dir < 0 ? 0 : 1;
    const opts = this.ends[p.walkway]?.[end] ?? [];
    const w = this.walkways[p.walkway]!;
    if (!opts.length) {
      p.dir = p.dir > 0 ? -1 : 1;
      p.wi = Math.max(0, Math.min(w.pts.length - 1, p.wi + p.dir));
      return;
    }
    let pick = opts[Math.floor(Math.random() * opts.length)]!;
    if (fleeing) {
      let far = -1;
      for (const o of opts) {
        const b = this.walkways[o.walkway]!;
        const q = o.end === 0 ? b.pts[0]! : b.pts[b.pts.length - 1]!;
        const d = Math.hypot(q.x - p.threat.x, q.z - p.threat.z);
        if (d > far) {
          far = d;
          pick = o;
        }
      }
    }
    const b = this.walkways[pick.walkway]!;
    const wi = pick.end === 0 ? 0 : b.pts.length - 1;
    const q = b.pts[wi]!;
    p.cross = { x: q.x, z: q.z, walkway: pick.walkway, wi, dir: pick.end === 0 ? 1 : -1 };
  }

  private fight(p: Ped, dt: number): void {
    const host = this.host;
    const h = host.heroFeet();
    const d = Math.hypot(h.x - p.pos.x, h.z - p.pos.z);
    if (!host.heroOnFoot() || d > 18 || p.t > p.dur || host.heroDown()) {
      this.setState(p, 'walk');
      this.joinWalkway(p);
      return;
    }
    if (d > 1.15) this.moveTo(p, h.x, h.z, 3.6, dt);
    else {
      p.vel.set(0, 0, 0);
      this.face(p, h.x - p.pos.x, h.z - p.pos.z, dt);
      if (p.attackCd <= 0) {
        p.attackCd = 0.9 + Math.random() * 0.5;
        p.punch = 1;
        host.onPunchHero(p);
      }
    }
    this.ground(p, dt, true);
  }

  private police(p: Ped, dt: number): void {
    const host = this.host;
    const heat = host.heat();
    if (heat <= 0) {
      // nothing to do: wander off
      this.setState(p, 'walk');
      this.joinWalkway(p);
      return;
    }
    const h = host.heroFeet();
    const car = host.heroVehicle();
    const tx = car ? car.phys.pos.x : h.x;
    const tz = car ? car.phys.pos.z : h.z;
    const d = Math.hypot(tx - p.pos.x, tz - p.pos.z);
    const canShoot = heat >= 2 && d > 4 && d < 30 && this.sees(p, tx, (car ? car.phys.pos.y : h.y + 1.2), tz);
    p.lostT = canShoot || d < 20 ? 0 : p.lostT + dt;

    if (p.state === 'shoot') {
      p.vel.set(0, 0, 0);
      p.aiming = true;
      this.face(p, tx - p.pos.x, tz - p.pos.z, dt, 12);
      if (p.t > 0.55 && p.attackCd <= 0) {
        p.attackCd = 1.0 + Math.random() * 0.9;
        p.firing = 1;
        host.onPoliceShoot(p);
      }
      if (p.t > 2.2 || !canShoot) this.setState(p, 'chase');
      this.ground(p, dt, true);
      return;
    }
    // chase
    if (canShoot && p.attackCd <= 0 && (d > 9 || car) && Math.random() < dt * 2) {
      this.setState(p, 'shoot');
      return;
    }
    if (!car && d < 1.3 && (host.heroSpeed() < 2.5 || host.heroDown())) {
      p.vel.set(0, 0, 0);
      this.face(p, tx - p.pos.x, tz - p.pos.z, dt);
      host.onArrest(dt);
    } else if (d > 1.0) this.moveTo(p, tx, tz, car ? 4.8 : 5.2, dt);
    this.ground(p, dt, true);
  }

  private sees(p: Ped, x: number, y: number, z: number): boolean {
    const ox = p.pos.x;
    const oy = p.pos.y + 1.5;
    const oz = p.pos.z;
    const dx = x - ox;
    const dy = y - oy;
    const dz = z - oz;
    const d = Math.hypot(dx, dy, dz);
    if (d < 1e-3) return true;
    const hit = this.host.physics.rayDistance(ox, oy, oz, dx / d, dy / d, dz / d, d, GROUPS.cameraRay);
    return hit < 0 || hit > d - 1.5;
  }

  // ---- drawing ----------------------------------------------------------

  render(dt: number, alpha: number): void {
    const cam = this.host.camera;
    cam.getWorldPosition(_v);
    const zoom = zoomOf(cam);
    const far = PED_FAR * zoom;
    const near = PED_NEAR * zoom;
    for (const p of this.list) {
      if (!p.active) continue;
      const x = p.prev.x + (p.pos.x - p.prev.x) * alpha;
      const y = p.prev.y + (p.pos.y - p.prev.y) * alpha;
      const z = p.prev.z + (p.pos.z - p.prev.z) * alpha;
      const d = Math.hypot(x - _v.x, z - _v.z);
      const visible = d < 120 && inView(cam, x, y + 1, z, -0.1, 120);
      const root = p.ch.root;
      root.visible = visible;
      if (!visible) continue;
      root.position.set(x, y, z);
      root.rotation.set(0, p.facing, 0);
      p.ch.mesh.castShadow = d < 35;
      // a cheaper body further out; the gap between the two distances keeps
      // anyone walking along the line from flicking between them
      const mesh = p.ch.mesh;
      const isFar = mesh.geometry !== p.ch.near;
      if (isFar ? d < near : d > far) mesh.geometry = isFar ? p.ch.near : p.ch.far();
      const moving = p.state === 'walk' || p.state === 'flee' || p.state === 'fight' || p.state === 'chase' || (p.cross !== null && p.state !== 'tumble');
      const speed = moving ? Math.hypot(p.vel.x, p.vel.z) : 0;
      const a: AnimInput = {
        state: p.state === 'tumble' || p.state === 'down' || p.state === 'getup' || p.state === 'cower' ? p.state : 'foot',
        speed,
        grounded: true,
        vy: 0,
        sprinting: speed > 3.5,
        dancing: false,
        shoving: 0,
        firing: p.firing,
        landing: 0,
        stateTime: p.t,
        aiming: p.aiming || p.state === 'shoot',
        handsUp: p.state === 'cower' && p.mugged,
        punch: p.punch,
      };
      // far people animate at a lower rate
      const step = d > 50 ? (p.id + Math.floor(performance.now() / 33)) % 2 === 0 : true;
      if (step) p.anim.update(d > 50 ? dt * 2 : dt, a, root.position, p.facing);
    }
  }
}
