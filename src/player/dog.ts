// Biscuit, Smal's dog: a scruffy wheaten terrier with a dark saddle, a white
// bib and a marmalade collar to match her jacket. He goes everywhere she goes.
// On foot he trots in her footsteps (so he never cuts through a wall she went
// round), sits when she stops and bounces about when she dances; in anything
// she drives he hops in beside her; on a big drop she holds him, and he comes
// down under the parachute with her. If he is ever left far behind (a
// teleport, a respawn) he is simply back at her heel.
//
// Three draw calls: the body and head, the four legs (one instanced mesh) and
// the tail. No collider: nothing can run him over or block him.
//
// Scout, her second dog, is built from the same class with another coat and
// `roams` on: a free spirit. He walks at her right for a couple of minutes,
// then slips off back the way they came, noses about on his own (sometimes
// where he went, sometimes at one of the strays' haunts), and a minute or two
// later comes running up her path to find her. He does not do cars: if she
// drives off he stays where he was, and if she walks past while he is out
// exploring he comes over.

import { Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import { PALETTE } from '../config/palette';
import { GeoBuilder } from '../world/geo';
import { worldMaterial } from '../world/materials';
import type { Hero } from './hero';

export interface DogCtx {
  hero: Hero;
  /** Ground under a point from a height (roofs, decks and the pier included). */
  groundAt(x: number, z: number, from: number): number | null;
  heightAt(x: number, z: number): number;
  seaLevel: number | null;
  /** A bark, panned and as loud as asked. */
  bark(volume: number): void;
  /** Is this point on screen? A roaming dog slips away and turns up unseen. */
  seen?(x: number, y: number, z: number): boolean;
  /** Somewhere to nose about while he is away from her, or null. */
  haunt?(): Vector3 | null;
  /** A roaming dog has gone off exploring, or is back with her. */
  onRoam?(away: boolean): void;
}

export type DogMode = 'follow' | 'ride' | 'carried';
/** A roaming dog: with her, trotting off, out exploring, or coming back. */
export type DogFree = 'with' | 'off' | 'about' | 'back';

const WHEATEN = 0xc9a46c;
const SADDLE = 0x5e4632;
const BIB = 0xf1e9dc;
const NOSE = 0x1b1b1e;

export interface DogLook {
  coat: number;
  /** The saddle along his back. */
  back: number;
  ears: number;
  /** Chest, beard and blaze. */
  bib: number;
  paws: number;
  /** The end of the tail. */
  tip: number;
  collar: number;
  /** Pricked ears, or ears folded forward. */
  earsUp: boolean;
  /** A white stripe up the face. */
  blaze: boolean;
  scale: number;
}

/** Biscuit: a scruffy wheaten terrier, a dark saddle, a marmalade collar. */
export const BISCUIT_LOOK: DogLook = {
  coat: WHEATEN,
  back: SADDLE,
  ears: SADDLE,
  bib: BIB,
  paws: SADDLE,
  tip: SADDLE,
  collar: PALETTE.marmalade,
  earsUp: false,
  blaze: false,
  scale: 1,
};

/** Scout: a black-and-white collie sort, pricked ears, a sea-glass collar. */
export const SCOUT_LOOK: DogLook = {
  coat: 0x26262c,
  back: 0x1d1d22,
  ears: 0x26262c,
  bib: 0xf1ece4,
  paws: 0xf1ece4,
  tip: 0xf1ece4,
  collar: PALETTE.seaGlass,
  earsUp: true,
  blaze: true,
  scale: 1.15,
};

export interface DogOptions {
  look?: DogLook;
  /** How far behind her, along her own path, he likes to be. */
  heel?: number;
  /** How far to her left (negative: her right), off the camera's line to her. */
  side?: number;
  /** A free spirit that comes and goes (Scout). */
  roams?: boolean;
}

/** How far behind her, along her own path, Biscuit likes to be. */
const HEEL = 1.6;
/** And how far to her left (off the camera's line to her, so he never hides her). */
const SIDE = 0.75;
/** Breadcrumbs of her path: one every this many metres. */
const CRUMB = 0.35;
const CRUMBS = 80;
/** Further than this from her and he is simply back at her heel. */
const LOST = 28;
const HIP_Y = 0.3;
const HIP_Z = 0.19;
const LEG = 0.3;

// ---- a roaming dog's comings and goings (seconds, metres) ----------------------
/** With her this long before he slips off. */
export const ROAM_WITH: readonly [number, number] = [70, 160];
/** The first time, a little sooner, so she sees him come and go. */
const ROAM_FIRST: readonly [number, number] = [50, 100];
/** Out exploring this long before he comes to find her. */
export const ROAM_AWAY: readonly [number, number] = [45, 150];
/** Left behind by a car or a drop: back sooner once she is on foot. */
const ROAM_LEFT: readonly [number, number] = [25, 80];
/** Out exploring, he comes over when she passes this close... */
export const ROAM_NOTICE = 12;
/** ...once he has been out a while (not straight back after slipping off). */
const ROAM_SETTLE = 15;
/** He turns up this far back along her path. */
const ROAM_BACK_FROM = 22;
/** Out exploring further from her than this, he is not drawn. */
const ROAM_DRAW = 80;
const between = (r: readonly [number, number]) => r[0] + Math.random() * (r[1] - r[0]);

const _v = new Vector3();
const _w = new Vector3();
const _m = new Matrix4();
const _q = new Quaternion();
const _s = new Vector3(1, 1, 1);
const _x = new Vector3(1, 0, 0);
const _p = new Vector3();

/** Body and head, in the frame of his back hips (pitching it is how he sits). */
function bodyGeometry(k: DogLook) {
  const b = new GeoBuilder();
  // the torso runs forward from the hips
  b.box(0, 0.06, HIP_Z, 0.26, 0.24, 0.56, k.coat);
  b.box(0, 0.185, HIP_Z - 0.02, 0.27, 0.05, 0.4, k.back);
  b.box(0, -0.02, HIP_Z + 0.24, 0.2, 0.16, 0.1, k.bib);
  // the collar, then the head and its beard
  b.box(0, 0.15, HIP_Z + 0.3, 0.2, 0.06, 0.07, k.collar);
  b.box(0, 0.24, HIP_Z + 0.39, 0.2, 0.2, 0.22, k.coat);
  b.box(0, 0.18, HIP_Z + 0.53, 0.12, 0.11, 0.12, k.coat);
  b.box(0, 0.13, HIP_Z + 0.53, 0.13, 0.05, 0.11, k.bib);
  b.box(0, 0.215, HIP_Z + 0.6, 0.05, 0.04, 0.03, NOSE);
  if (k.blaze) {
    // up the muzzle and between the eyes
    b.box(0, 0.24, HIP_Z + 0.592, 0.05, 0.02, 0.012, k.bib);
    b.box(0, 0.29, HIP_Z + 0.505, 0.04, 0.12, 0.012, k.bib);
  }
  for (const side of [-1, 1]) {
    // eyes, and ears: pricked, or folded forward
    b.box(side * 0.055, 0.28, HIP_Z + 0.5, 0.035, 0.035, 0.02, NOSE);
    if (k.earsUp) b.box(side * 0.07, 0.385, HIP_Z + 0.39, 0.055, 0.1, 0.04, k.ears);
    else b.box(side * 0.075, 0.36, HIP_Z + 0.41, 0.06, 0.05, 0.08, k.ears);
  }
  return b.build();
}

/** A leg hanging from its pivot at the top, with its paw. */
function legGeometry(k: DogLook) {
  const b = new GeoBuilder();
  b.box(0, -LEG / 2 + 0.02, 0, 0.075, LEG - 0.04, 0.075, k.coat);
  b.box(0, -LEG + 0.02, 0.01, 0.08, 0.04, 0.09, k.paws);
  return b.build();
}

/** The tail runs back from its root; tilted up, it stands up behind him. */
function tailGeometry(k: DogLook) {
  const b = new GeoBuilder();
  b.box(0, 0, -0.1, 0.045, 0.045, 0.2, k.coat);
  b.box(0, 0, -0.2, 0.05, 0.05, 0.04, k.tip);
  return b.build();
}

export class Dog {
  readonly root = new Group();
  private hips = new Group();
  private legs: InstancedMesh;
  private tail: Mesh;
  readonly pos = new Vector3();
  private vel = new Vector3();
  facing = 0;
  mode: DogMode = 'follow';
  /** Sitting (she has been still a moment). */
  sitting = false;
  private still = 0;
  private sit = 0;
  private gait = 0;
  private t = 0;
  private trail: Vector3[] = [];
  private lastHero = new Vector3();
  private barkIn = 40;
  private placed = false;
  private readonly heelGap: number;
  private readonly sideGap: number;
  /** A free spirit that comes and goes. */
  readonly roams: boolean;
  /** Where a roaming dog is: with her, trotting off, out exploring, or coming back. */
  free: DogFree = 'with';
  /** Seconds left before a roaming dog moves on (tests shorten it). */
  freeT = 0;
  private freeAge = 0;
  private clock = 0;
  /** Out exploring: where he noses about, and where he is headed next. */
  private spot = new Vector3();
  private sniffTo = new Vector3();
  private sniffIn = 0;
  /** Trotting off or coming back: the breadcrumb he is making for. */
  private crumbAt = 0;

  constructor(
    private ctx: DogCtx,
    opts: DogOptions = {},
  ) {
    const look = opts.look ?? BISCUIT_LOOK;
    this.heelGap = opts.heel ?? HEEL;
    this.sideGap = opts.side ?? SIDE;
    this.roams = opts.roams ?? false;
    const mat = worldMaterial();
    const body = new Mesh(bodyGeometry(look), mat);
    body.castShadow = true;
    this.hips.add(body);
    this.hips.position.set(0, HIP_Y, -HIP_Z);
    this.legs = new InstancedMesh(legGeometry(look), mat, 4);
    this.legs.frustumCulled = false;
    this.hips.add(this.legs);
    this.tail = new Mesh(tailGeometry(look), mat);
    this.tail.position.set(0, 0.14, -0.08);
    this.hips.add(this.tail);
    this.root.add(this.hips);
    this.root.scale.setScalar(look.scale);
    this.root.name = 'dog';
    // not until she is in the world
    this.root.visible = false;
  }

  /** At her side right now (a roaming dog may be off exploring). */
  get withHer(): boolean {
    return this.free === 'with';
  }

  /** Put him at her heel, now (a teleport, a respawn, getting out of something). */
  heel(): void {
    const h = this.ctx.hero;
    const f = h.facing;
    // behind her and a little to his side of her
    const side = Math.sign(this.sideGap) * 0.6;
    this.pos.set(h.pos.x - Math.sin(f) * 1.2 + Math.cos(f) * side, 0, h.pos.z - Math.cos(f) * 1.2 - Math.sin(f) * side);
    this.pos.y = this.groundY(this.pos.x, this.pos.z, h.pos.y + 1.5);
    this.vel.set(0, 0, 0);
    this.facing = f;
    this.trail.length = 0;
    this.trail.push(new Vector3(h.pos.x, h.pos.y - h.footOffset, h.pos.z));
    this.still = 0;
  }

  bark(volume = 0.7): void {
    this.ctx.bark(volume);
    this.barkIn = 40 + Math.random() * 40;
  }

  private groundY(x: number, z: number, from: number): number {
    const g = this.ctx.groundAt(x, z, from) ?? this.ctx.heightAt(x, z);
    const sea = this.ctx.seaLevel;
    // paddling: his back just out of the water
    return sea !== null && g < sea - 0.25 ? sea - 0.25 : g;
  }

  /**
   * Every rendered frame, after the hero has been placed. `clock` is the game
   * time that passed (none while paused): a roaming dog's comings and goings
   * run on it.
   */
  update(dt: number, clock = dt): void {
    dt = Math.min(dt, 0.1);
    this.clock = Math.min(clock, 0.1);
    this.t += dt;
    const h = this.ctx.hero;
    const feet = _p.set(h.renderPos.x, h.renderPos.y - h.footOffset, h.renderPos.z);
    if (!this.placed) {
      this.placed = true;
      this.heel();
      this.free = 'with';
      this.freeT = between(ROAM_FIRST);
    }
    // she jumped somewhere (a teleport or a respawn)
    const jumped = feet.distanceTo(this.lastHero) > 20;
    this.lastHero.copy(feet);

    const v = h.vehicle;
    const riding = h.state === 'driving' || h.state === 'entering';
    const carried = !riding && (h.chute || h.chuteReady);
    const mode: DogMode = riding ? 'ride' : carried ? 'carried' : 'follow';
    // a roaming dog away from her looks after himself
    if (this.roams && this.roam(dt, mode, feet, jumped)) return;
    // so does he
    if (jumped) this.heel();
    if (mode !== this.mode) {
      // out of a car or down from a drop: hop down at her heel, glad to be out
      if (this.mode !== 'follow' && mode === 'follow') {
        this.heel();
        if (this.mode === 'ride') this.bark(0.5);
      }
      this.mode = mode;
    }

    if (mode === 'ride' && v) {
      // in the seat beside her (behind her on a scooter); seen only where she is
      const s = v.spec;
      const bike = !!s.twoWheeler;
      this.root.visible = bike && h.state === 'driving';
      _v.set(bike ? 0 : -s.seat[0], s.seat[1] - 0.45 + (bike ? 0.05 : 0), s.seat[2] - (bike ? 0.45 : 0)).applyQuaternion(v.renderQuat).add(v.renderPos);
      this.root.position.copy(_v);
      this.root.quaternion.copy(v.renderQuat);
      this.pos.copy(_v);
      this.facing = Math.atan2(v.phys.fwd.x, v.phys.fwd.z);
      this.sitting = true;
      this.pose(dt, 0, 1, 0.6);
      return;
    }
    this.root.visible = true;

    if (mode === 'carried') {
      // held against her chest, looking where she looks
      const f = h.facing;
      this.pos.set(h.renderPos.x + Math.sin(f) * 0.32, h.renderPos.y - h.footOffset + 0.72, h.renderPos.z + Math.cos(f) * 0.32);
      this.root.position.copy(this.pos);
      this.root.rotation.set(0, f, 0);
      this.facing = f;
      this.sitting = true;
      this.pose(dt, 0, 1, 1);
      return;
    }

    // ---- on foot: in her footsteps -------------------------------------------
    this.crumb(feet);
    // the point his heel distance back along her path
    let need = this.heelGap;
    let target = _w.copy(feet);
    let prev: Vector3 = feet;
    for (let i = this.trail.length - 1; i >= 0; i--) {
      const p = this.trail[i]!;
      const d = prev.distanceTo(p);
      if (d >= need) {
        target = _w.lerpVectors(prev, p, need / Math.max(d, 1e-6));
        need = 0;
        break;
      }
      need -= d;
      prev = p;
    }
    // her path is shorter than his spot behind her (she has hardly moved): stay put unless she is off
    if (need > 0) target = Math.hypot(feet.x - this.pos.x, feet.z - this.pos.z) > this.heelGap + 0.8 ? _w.copy(prev) : _w.copy(this.pos);
    // beside her rather than right behind: off to his side of her, and right at her side once she stops
    const f = h.facing;
    const herSpeed = Math.hypot(h.vel.x, h.vel.z);
    const side = this.sideGap + Math.sign(this.sideGap) * (herSpeed < 0.5 ? 0.15 : 0);
    target.x += Math.cos(f) * side;
    target.z -= Math.sin(f) * side;
    if (herSpeed < 0.5 && need === 0) {
      // she has stopped: come up level with her
      target.x += Math.sin(f) * 0.9;
      target.z += Math.cos(f) * 0.9;
    }
    // if he is far behind, cut the corner only when the way is short
    const toHer = Math.hypot(feet.x - this.pos.x, feet.z - this.pos.z);
    if (toHer > LOST) {
      this.heel();
      return this.place(dt, 0);
    }
    const dx = target.x - this.pos.x;
    const dz = target.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    // keep up: a trot, a run when she runs, a sprint when he has fallen behind
    const top = Math.min(14, Math.max(3.5, herSpeed * 1.15) + Math.max(0, dist - 2) * 1.5);
    const want = dist < 0.25 ? 0 : Math.min(top, dist * 3);
    const tx = dist > 1e-4 ? (dx / dist) * want : 0;
    const tz = dist > 1e-4 ? (dz / dist) * want : 0;
    const k = 1 - Math.exp(-dt * 8);
    this.vel.x += (tx - this.vel.x) * k;
    this.vel.z += (tz - this.vel.z) * k;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    const speed = Math.hypot(this.vel.x, this.vel.z);
    // face the way he goes; stopped, face her
    const aim = speed > 0.4 ? Math.atan2(this.vel.x, this.vel.z) : Math.atan2(feet.x - this.pos.x, feet.z - this.pos.z);
    let d = aim - this.facing;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.facing += d * Math.min(1, dt * (speed > 0.4 ? 10 : 4));
    // she has stopped and so has he: sit
    this.still = speed < 0.3 && herSpeed < 0.3 ? this.still + dt : 0;
    this.sitting = this.still > 1.2 && !h.dancing;
    this.barkIn -= dt;
    if (this.barkIn <= 0) this.bark(0.45);
    this.place(dt, speed);
  }

  /**
   * Onto the ground and into his pose. `from` is the height to look down from
   * (above her by default; a dog away from her looks from his own height), and
   * `withHer` whether he joins in when she dances.
   */
  private place(dt: number, speed: number, from?: number, withHer = true): void {
    const h = this.ctx.hero;
    const gy = this.groundY(this.pos.x, this.pos.z, from ?? Math.max(h.pos.y, this.pos.y) + 1.5);
    // steps and kerbs: settle quickly but not in one frame, never under the ground
    this.pos.y = Math.abs(gy - this.pos.y) > 3 ? gy : Math.max(gy, this.pos.y + (gy - this.pos.y) * Math.min(1, dt * 14));
    let hop = 0;
    let spin = 0;
    if (withHer && h.dancing && h.state === 'foot') {
      // dancing with her: little hops and a spin
      hop = Math.abs(Math.sin(this.t * 7)) * 0.22;
      spin = this.t * 2.5;
    }
    this.root.position.set(this.pos.x, this.pos.y + hop, this.pos.z);
    this.root.rotation.set(0, this.facing + spin, 0);
    this.pose(dt, speed, this.sitting ? 1 : 0, withHer && h.dancing ? 1 : speed > 0.4 ? 0.3 : 0.8);
  }

  /** Drop a breadcrumb where she stands, if she has moved on from the last. */
  private crumb(feet: Vector3): void {
    const last = this.trail[this.trail.length - 1];
    if (last && last.distanceTo(feet) <= CRUMB) return;
    this.trail.push(new Vector3().copy(feet));
    if (this.trail.length > CRUMBS) {
      this.trail.shift();
      // the crumb he was making for moved down one
      this.crumbAt--;
    }
  }

  // ---- a roaming dog ---------------------------------------------------------

  /**
   * Scout's comings and goings. Returns true when he is away from her side and
   * has been looked after here; false when he is with her, for the usual
   * following (which may be this very frame, the moment he gets back to her).
   */
  private roam(dt: number, mode: DogMode, feet: Vector3, jumped: boolean): boolean {
    const h = this.ctx.hero;
    this.freeT -= this.clock;
    this.freeAge += this.clock;
    const onFoot = mode === 'follow';
    // her path is for walking it: in a car or under a parachute it starts again
    if (onFoot && !jumped) this.crumb(feet);
    else this.trail.length = 0;
    switch (this.free) {
      case 'with':
        // she drives off or jumps: he stays where he is and makes his own way
        if (!onFoot) {
          this.goAbout(ROAM_LEFT, false);
          return this.nose(dt, feet, onFoot);
        }
        if (this.freeT <= 0 && h.state === 'foot' && !h.dancing && this.trail.length > 8) {
          // off back the way they came
          this.free = 'off';
          this.freeAge = 0;
          this.crumbAt = this.trail.length - 1;
          this.sitting = false;
          this.ctx.onRoam?.(true);
          return this.trot(dt, feet);
        }
        return false;
      case 'off':
        if (jumped) {
          this.goAbout(ROAM_AWAY, true);
          return this.nose(dt, feet, onFoot);
        }
        return this.trot(dt, feet);
      case 'back':
        if (!onFoot || jumped) {
          this.goAbout(ROAM_LEFT, false);
          return this.nose(dt, feet, onFoot);
        }
        return this.comeBack(dt, feet);
      case 'about':
        return this.nose(dt, feet, onFoot);
    }
  }

  /** Out exploring for a while: where he is, or, if nobody sees him go, at one of the strays' haunts. */
  private goAbout(range: readonly [number, number], mayMove: boolean): void {
    this.free = 'about';
    this.freeT = between(range);
    this.freeAge = 0;
    this.sitting = false;
    if (mayMove && Math.random() < 0.5) {
      const h = this.ctx.hero.pos;
      const there = this.ctx.haunt?.();
      if (there && Math.hypot(there.x - h.x, there.z - h.z) > ROAM_DRAW) this.pos.copy(there);
    }
    this.spot.copy(this.pos);
    this.sniffTo.copy(this.pos);
    this.sniffIn = 1 + Math.random() * 2;
    this.vel.set(0, 0, 0);
  }

  /** Trotting off back along her path; out of her sight (or well away) he is off exploring. */
  private trot(dt: number, feet: Vector3): boolean {
    const to = this.trail[this.crumbAt];
    const gap = Math.hypot(feet.x - this.pos.x, feet.z - this.pos.z);
    const unseen = !(this.ctx.seen?.(this.pos.x, this.pos.y + 0.3, this.pos.z) ?? false);
    if (!to || (gap > 18 && unseen) || gap > 34) {
      this.goAbout(ROAM_AWAY, unseen);
      return this.nose(dt, feet, true);
    }
    const speed = this.walkTo(dt, to, 4.6);
    if (Math.hypot(to.x - this.pos.x, to.z - this.pos.z) < 0.5) this.crumbAt--;
    this.root.visible = true;
    this.place(dt, speed, Math.max(to.y, this.pos.y) + 1.5, false);
    return true;
  }

  /** Running up her path to find her; at her side, he is with her again. */
  private comeBack(dt: number, feet: Vector3): boolean {
    const h = this.ctx.hero;
    const gap = Math.hypot(feet.x - this.pos.x, feet.z - this.pos.z);
    // close enough (or her path ran out): back at her side
    if (gap < this.heelGap + 1.2 || this.crumbAt >= this.trail.length - 2 || this.crumbAt < 0) {
      this.free = 'with';
      this.freeT = between(ROAM_WITH);
      this.freeAge = 0;
      this.bark(0.6);
      this.ctx.onRoam?.(false);
      return false;
    }
    const to = this.trail[this.crumbAt]!;
    const herSpeed = Math.hypot(h.vel.x, h.vel.z);
    const speed = this.walkTo(dt, to, Math.min(14, Math.max(9, herSpeed + 4)));
    if (Math.hypot(to.x - this.pos.x, to.z - this.pos.z) < 0.7) this.crumbAt++;
    this.root.visible = true;
    this.place(dt, speed, Math.max(to.y, this.pos.y) + 1.5, false);
    return true;
  }

  /**
   * Out exploring: nosing about his spot, a sit now and then. Drawn only when
   * she is near enough to see him; when she comes by, over he comes; and when
   * his time is up he comes to find her.
   */
  private nose(dt: number, feet: Vector3, onFoot: boolean): boolean {
    const h = this.ctx.hero;
    const gap = Math.hypot(feet.x - this.pos.x, feet.z - this.pos.z);
    if (onFoot && h.state === 'foot') {
      if (this.freeAge > ROAM_SETTLE && gap < ROAM_NOTICE && Math.abs(feet.y - this.pos.y) < 2.5) {
        // there she is
        this.free = 'with';
        this.freeT = between(ROAM_WITH);
        this.freeAge = 0;
        this.trail.length = 0;
        this.crumb(feet);
        this.bark(0.7);
        this.ctx.onRoam?.(false);
        return false;
      }
      if (this.freeT <= 0 && this.turnUp(feet)) return this.comeBack(dt, feet);
    }
    if (gap > ROAM_DRAW) {
      this.root.visible = false;
      return true;
    }
    this.root.visible = true;
    // a few steps this way and that, then a sit and a look round
    this.sniffIn -= dt;
    if (this.sniffIn <= 0) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 1.6;
      this.sniffTo.set(this.spot.x + Math.sin(a) * r, this.spot.y, this.spot.z + Math.cos(a) * r);
      this.sniffIn = 3 + Math.random() * 4;
    }
    const speed = this.walkTo(dt, this.sniffTo, 1.3);
    this.still = speed < 0.2 ? this.still + dt : 0;
    this.sitting = this.still > 2;
    this.place(dt, speed, this.pos.y + 1.5, false);
    return true;
  }

  /** He finds her: from a way back along her path, out of her sight if he can. */
  private turnUp(feet: Vector3): boolean {
    let need = ROAM_BACK_FROM;
    let prev: Vector3 = feet;
    let i = this.trail.length - 1;
    for (; i >= 0; i--) {
      const d = prev.distanceTo(this.trail[i]!);
      if (d >= need) break;
      need -= d;
      prev = this.trail[i]!;
    }
    // she has not walked far enough yet
    if (i < 0) return false;
    while (i > 3 && this.ctx.seen?.(this.trail[i]!.x, this.trail[i]!.y + 0.3, this.trail[i]!.z)) i -= 4;
    const p = this.trail[i]!;
    this.pos.copy(p);
    this.vel.set(0, 0, 0);
    this.crumbAt = i;
    this.free = 'back';
    this.freeAge = 0;
    this.sitting = false;
    // far off: he has her scent
    this.bark(0.3);
    return true;
  }

  /** Head for a point at up to `top` m/s, turning to face the way he goes. Returns his speed. */
  private walkTo(dt: number, to: Vector3, top: number): number {
    const dx = to.x - this.pos.x;
    const dz = to.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    const want = dist < 0.15 ? 0 : Math.min(top, dist * 3);
    const tx = dist > 1e-4 ? (dx / dist) * want : 0;
    const tz = dist > 1e-4 ? (dz / dist) * want : 0;
    const k = 1 - Math.exp(-dt * 8);
    this.vel.x += (tx - this.vel.x) * k;
    this.vel.z += (tz - this.vel.z) * k;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    const speed = Math.hypot(this.vel.x, this.vel.z);
    if (speed > 0.3) {
      let d = Math.atan2(this.vel.x, this.vel.z) - this.facing;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.facing += d * Math.min(1, dt * 10);
    }
    return speed;
  }

  /** Legs, sitting and the tail: speed in m/s, sit 0 to 1, wag 0 to 1. */
  private pose(dt: number, speed: number, sitTarget: number, wag: number): void {
    this.sit += (sitTarget - this.sit) * Math.min(1, dt * 6);
    const s = this.sit;
    this.gait += dt * (4 + speed * 2.2);
    const swing = Math.min(0.75, speed * 0.12) * (1 - s);
    // sitting pitches the body up about his back hips, which drop to the ground
    const pitch = -0.62 * s;
    this.hips.rotation.x = pitch;
    this.hips.position.y = HIP_Y - 0.2 * s + Math.abs(Math.sin(this.gait)) * 0.025 * (swing > 0.05 ? 1 : 0);
    const legs: [number, number, number][] = [
      [-0.085, HIP_Z * 2, 0],
      [0.085, HIP_Z * 2, Math.PI],
      [-0.085, 0, Math.PI],
      [0.085, 0, 0],
    ];
    legs.forEach(([x, z, phase], i) => {
      const front = z > 0;
      // front legs stay upright when he sits; back legs fold forward under him
      const a = Math.sin(this.gait + phase) * swing + (front ? -pitch : -0.95 * s);
      _q.setFromAxisAngle(_x, a);
      _m.compose(_v.set(x, front ? 0 : 0.02, z), _q, _s);
      this.legs.setMatrixAt(i, _m);
    });
    this.legs.instanceMatrix.needsUpdate = true;
    // tail up and wagging, faster when he is happy
    this.tail.rotation.set(0.9 - 0.3 * s, Math.sin(this.t * (8 + 6 * wag)) * 0.55 * wag, 0, 'YXZ');
  }
}
