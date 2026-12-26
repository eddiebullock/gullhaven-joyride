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
}

export type DogMode = 'follow' | 'ride' | 'carried';

const WHEATEN = 0xc9a46c;
const SADDLE = 0x5e4632;
const BIB = 0xf1e9dc;
const NOSE = 0x1b1b1e;

/** How far behind her, along her own path, he likes to be. */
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

const _v = new Vector3();
const _w = new Vector3();
const _m = new Matrix4();
const _q = new Quaternion();
const _s = new Vector3(1, 1, 1);
const _x = new Vector3(1, 0, 0);
const _p = new Vector3();

/** Body and head, in the frame of his back hips (pitching it is how he sits). */
function bodyGeometry() {
  const b = new GeoBuilder();
  // the torso runs forward from the hips
  b.box(0, 0.06, HIP_Z, 0.26, 0.24, 0.56, WHEATEN);
  b.box(0, 0.185, HIP_Z - 0.02, 0.27, 0.05, 0.4, SADDLE);
  b.box(0, -0.02, HIP_Z + 0.24, 0.2, 0.16, 0.1, BIB);
  // the collar, then the head and its beard
  b.box(0, 0.15, HIP_Z + 0.3, 0.2, 0.06, 0.07, PALETTE.marmalade);
  b.box(0, 0.24, HIP_Z + 0.39, 0.2, 0.2, 0.22, WHEATEN);
  b.box(0, 0.18, HIP_Z + 0.53, 0.12, 0.11, 0.12, WHEATEN);
  b.box(0, 0.13, HIP_Z + 0.53, 0.13, 0.05, 0.11, BIB);
  b.box(0, 0.215, HIP_Z + 0.6, 0.05, 0.04, 0.03, NOSE);
  for (const side of [-1, 1]) {
    // eyes, and ears folded forward
    b.box(side * 0.055, 0.28, HIP_Z + 0.5, 0.035, 0.035, 0.02, NOSE);
    b.box(side * 0.075, 0.36, HIP_Z + 0.41, 0.06, 0.05, 0.08, SADDLE);
  }
  return b.build();
}

/** A leg hanging from its pivot at the top, with a darker paw. */
function legGeometry() {
  const b = new GeoBuilder();
  b.box(0, -LEG / 2 + 0.02, 0, 0.075, LEG - 0.04, 0.075, WHEATEN);
  b.box(0, -LEG + 0.02, 0.01, 0.08, 0.04, 0.09, SADDLE);
  return b.build();
}

/** The tail runs back from its root; tilted up, it stands up behind him. */
function tailGeometry() {
  const b = new GeoBuilder();
  b.box(0, 0, -0.1, 0.045, 0.045, 0.2, WHEATEN);
  b.box(0, 0, -0.2, 0.05, 0.05, 0.04, SADDLE);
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

  constructor(private ctx: DogCtx) {
    const mat = worldMaterial();
    const body = new Mesh(bodyGeometry(), mat);
    body.castShadow = true;
    this.hips.add(body);
    this.hips.position.set(0, HIP_Y, -HIP_Z);
    this.legs = new InstancedMesh(legGeometry(), mat, 4);
    this.legs.frustumCulled = false;
    this.hips.add(this.legs);
    this.tail = new Mesh(tailGeometry(), mat);
    this.tail.position.set(0, 0.14, -0.08);
    this.hips.add(this.tail);
    this.root.add(this.hips);
    this.root.name = 'dog';
    // not until she is in the world
    this.root.visible = false;
  }

  /** Put him at her heel, now (a teleport, a respawn, getting out of something). */
  heel(): void {
    const h = this.ctx.hero;
    const f = h.facing;
    // behind her and a little to the left
    this.pos.set(h.pos.x - Math.sin(f) * 1.2 + Math.cos(f) * 0.6, 0, h.pos.z - Math.cos(f) * 1.2 - Math.sin(f) * 0.6);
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

  /** Every rendered frame, after the hero has been placed. */
  update(dt: number): void {
    dt = Math.min(dt, 0.1);
    this.t += dt;
    const h = this.ctx.hero;
    const feet = _p.set(h.renderPos.x, h.renderPos.y - h.footOffset, h.renderPos.z);
    if (!this.placed) {
      this.placed = true;
      this.heel();
    }
    // she jumped somewhere (a teleport or a respawn): so does he
    if (feet.distanceTo(this.lastHero) > 20) this.heel();
    this.lastHero.copy(feet);

    const v = h.vehicle;
    const riding = h.state === 'driving' || h.state === 'entering';
    const carried = !riding && (h.chute || h.chuteReady);
    const mode: DogMode = riding ? 'ride' : carried ? 'carried' : 'follow';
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
    const last = this.trail[this.trail.length - 1];
    if (!last || last.distanceTo(feet) > CRUMB) {
      this.trail.push(new Vector3().copy(feet));
      if (this.trail.length > CRUMBS) this.trail.shift();
    }
    // the point HEEL metres back along her path
    let need = HEEL;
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
    if (need > 0) target = Math.hypot(feet.x - this.pos.x, feet.z - this.pos.z) > HEEL + 0.8 ? _w.copy(prev) : _w.copy(this.pos);
    // beside her rather than right behind: off to her left, and right at her side once she stops
    const f = h.facing;
    const herSpeed = Math.hypot(h.vel.x, h.vel.z);
    const side = herSpeed < 0.5 ? SIDE + 0.15 : SIDE;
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

  private place(dt: number, speed: number): void {
    const h = this.ctx.hero;
    const gy = this.groundY(this.pos.x, this.pos.z, Math.max(h.pos.y, this.pos.y) + 1.5);
    // steps and kerbs: settle quickly but not in one frame, never under the ground
    this.pos.y = Math.abs(gy - this.pos.y) > 3 ? gy : Math.max(gy, this.pos.y + (gy - this.pos.y) * Math.min(1, dt * 14));
    let hop = 0;
    let spin = 0;
    if (h.dancing && h.state === 'foot') {
      // dancing with her: little hops and a spin
      hop = Math.abs(Math.sin(this.t * 7)) * 0.22;
      spin = this.t * 2.5;
    }
    this.root.position.set(this.pos.x, this.pos.y + hop, this.pos.z);
    this.root.rotation.set(0, this.facing + spin, 0);
    this.pose(dt, speed, this.sitting ? 1 : 0, h.dancing ? 1 : speed > 0.4 ? 0.3 : 0.8);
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
