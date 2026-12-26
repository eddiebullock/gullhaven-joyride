// Boats and helicopters: the same rigid body, controls and damage as a car,
// with buoyancy and a propeller, or a rotor, where a car has wheels.
//
// A boat floats on four springs at the corners of its hull, so it pitches
// and rolls on its own, carves (a keel takes away most sideways slide) and
// leans into a turn. Out of the water it is a box on the ground.
//
// The helicopter is arcade first: it holds its height by itself, climbs on
// Space and sinks on Shift (handbrake and boost in a car), flies the way it
// points on W and S, turns on A and D, and tilts and banks to show what it
// is doing. The rotor spins up while someone is aboard and winds down when
// they leave, and without it the helicopter drops like the box it is.

import { Vector3 } from 'three';
import { DRIVING, SIM } from '../config/tuning';
import { GROUPS } from '../core/physics';
import type { VehiclePhysics } from './physics';

export const BOAT = {
  /** Metres the hull sits in the water at rest. */
  draft: 0.3,
  /** Corner spring damping, as a share of critical. */
  damping: 0.55,
  /** Sideways velocity taken away per second (the keel). */
  keel: 4.5,
  /** Forward drag per second, on top of the engine's own limit. */
  drag: 0.04,
  /** Yaw rate at full rudder, rad/s, and how quickly it gets there. */
  turn: 1.35,
  turnGain: 4,
  /** Lean into a turn: radians per (rad/s of yaw x 10 m/s). */
  lean: 0.09,
} as const;

export const HELI = {
  /** Forward and backward flying speeds, m/s. */
  speed: 30,
  back: 9,
  /** Climb and sink speeds, m/s. */
  climb: 8,
  sink: 7,
  /** How hard it may accelerate towards what is asked, m/s^2 (sideways and up). */
  accel: 10,
  vaccel: 18,
  /** How quickly velocity follows the sticks, 1/s: across, and up and down (crisper, so letting go of Space stops the climb). */
  response: 1.4,
  vresponse: 4,
  yawRate: 1.5,
  /** Nose-down tilt at full forward acceleration, and bank at full turn, radians. */
  tilt: 0.28,
  bank: 0.38,
  /** Height above sea level it will not climb past. */
  ceiling: 150,
  /** Seconds to spin the rotor up, and down. */
  spinUp: 2.2,
  spinDown: 5,
  /** Rotor share at which there is enough lift to fly. */
  liftAt: 0.85,
} as const;

const UP = new Vector3(0, 1, 0);
const _pt = new Vector3();
const _r = new Vector3();
const _f = new Vector3();
const _rt = new Vector3();
const _want = new Vector3();
const _acc = new Vector3();
const _tUp = new Vector3();
const _axis = new Vector3();
const _imp = { x: 0, y: 0, z: 0 };
const _at = { x: 0, y: 0, z: 0 };
const CORNERS: readonly [number, number][] = [
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
];

/** Every physics step, for anything that is not a car. */
export function stepCraft(p: VehiclePhysics, dt: number): void {
  if (p.spec.mode === 'boat') stepBoat(p, dt);
  else stepHeli(p, dt);
  // capsized and slow: put it the right way up after a moment
  if (p.up.y < 0.3 && p.speed < 3) {
    p.upsideDownTime += dt;
    if (p.upsideDownTime > DRIVING.autoRightDelay) p.rightSelf();
  } else p.upsideDownTime = 0;
}

function impulse(p: VehiclePhysics, x: number, y: number, z: number): void {
  _imp.x = x;
  _imp.y = y;
  _imp.z = z;
  p.body.applyImpulse(_imp, true);
}

function torque(p: VehiclePhysics, x: number, y: number, z: number): void {
  _imp.x = x;
  _imp.y = y;
  _imp.z = z;
  p.body.applyTorqueImpulse(_imp, true);
}

/** Rough moments of inertia from the hull box (pitch/roll, yaw). */
function inertia(p: VehiclePhysics): { tilt: number; yaw: number } {
  const [hx, hy, hz] = p.spec.body;
  const m = p.spec.mass;
  return { tilt: (m / 3) * (hy * hy + hz * hz) * 1.4, yaw: (m / 3) * (hx * hx + hz * hz) };
}

/** Torque the body's up axis towards `target` (a unit vector), damping any tumble. */
function tiltTowards(p: VehiclePhysics, target: Vector3, kp: number, kd: number, dt: number): void {
  const av = p.body.angvel();
  _axis.crossVectors(p.up, target);
  // tumble rate: the spin about anything but the up axis
  const spinUp = av.x * p.up.x + av.y * p.up.y + av.z * p.up.z;
  const tx = av.x - p.up.x * spinUp;
  const ty = av.y - p.up.y * spinUp;
  const tz = av.z - p.up.z * spinUp;
  const I = inertia(p).tilt;
  torque(p, (_axis.x * kp - tx * kd) * I * dt, (_axis.y * kp - ty * kd) * I * dt, (_axis.z * kp - tz * kd) * I * dt);
}

/** Yaw rate (about world up) towards `rate`. */
function yawTowards(p: VehiclePhysics, rate: number, gain: number, dt: number): void {
  const av = p.body.angvel();
  torque(p, 0, (rate - av.y) * inertia(p).yaw * gain * dt, 0);
}

// ---- boats ------------------------------------------------------------------

function stepBoat(p: VehiclePhysics, dt: number): void {
  const s = p.spec;
  const b = p.body;
  const inp = p.input;
  const sea = p.sea;
  if (b.isSleeping()) {
    if (inp.throttle > 0 || inp.brake > 0 || inp.steer !== 0) b.wakeUp();
    else return;
  }
  const m = s.mass;
  const [hx, hy, hz] = s.body;
  const g = SIM.gravity;
  // buoyancy: a spring at each corner of the hull bottom
  const k = (m * g) / (4 * BOAT.draft);
  const c = BOAT.damping * 2 * (m / 4) * Math.sqrt(g / BOAT.draft);
  const av = b.angvel();
  let wet = 0;
  if (sea !== null) {
    for (const [sx, sz] of CORNERS) {
      _pt.set(sx * hx * 0.8, s.bodyY - hy, sz * hz * 0.8).applyQuaternion(p.quat).add(p.pos);
      const depth = sea - _pt.y;
      if (depth <= 0) continue;
      wet++;
      _r.subVectors(_pt, p.pos);
      // vertical speed of this corner: v + w x r
      const vy = p.vel.y + (av.z * _r.x - av.x * _r.z);
      const f = Math.max(0, k * Math.min(depth, hy * 2) - c * vy);
      _imp.x = 0;
      _imp.y = f * dt;
      _imp.z = 0;
      _at.x = _pt.x;
      _at.y = _pt.y;
      _at.z = _pt.z;
      b.applyImpulseAtPoint(_imp, _at, true);
    }
  }
  p.groundedCount = wet;
  p.inWater = wet > 0;
  if (!wet) {
    p.airTime += dt;
    return;
  }
  p.airTime = 0;
  // flat on the water: the hull's own frame, levelled
  _f.set(p.fwd.x, 0, p.fwd.z);
  if (_f.lengthSq() < 1e-4) _f.set(0, 0, 1);
  _f.normalize();
  _rt.set(-_f.z, 0, _f.x); // right, matching the body's (-1, 0, 0) at yaw 0
  const vf = p.vel.x * _f.x + p.vel.z * _f.z;
  const vs = p.vel.x * _rt.x + p.vel.z * _rt.z;
  const share = wet / 4;
  // the keel takes the slide away, the water a little of the speed
  const side = -vs * Math.min(1, BOAT.keel * dt) * share;
  const fwdDrag = -vf * Math.min(1, BOAT.drag * dt) * share;
  impulse(p, (_rt.x * side + _f.x * fwdDrag) * m, 0, (_rt.z * side + _f.z * fwdDrag) * m);
  // the propeller, under the stern
  _pt.set(0, s.bodyY - hy, -hz * 0.85).applyQuaternion(p.quat).add(p.pos);
  const prop = sea !== null && _pt.y < sea + 0.15;
  p.boosting = inp.boost && p.boostFuel > 0 && inp.throttle > 0;
  if (p.boosting) p.boostFuel = Math.max(0, p.boostFuel - dt);
  else p.boostFuel = Math.min(DRIVING.boostSeconds, p.boostFuel + DRIVING.boostRechargePerSecond * dt);
  if (prop) {
    const top = s.topSpeed * (p.boosting ? 1.25 : 1);
    let a = 0;
    if (inp.throttle > 0) {
      const f = Math.max(0, vf) / top;
      a = inp.throttle * s.accel * Math.max(0, 1 - f * f * f) + (p.boosting ? s.boostAccel * Math.max(0, 1 - f) : 0);
    }
    if (inp.brake > 0) {
      if (vf > 1) a -= inp.brake * s.brakeDecel;
      else if (inp.throttle <= 0) a -= inp.brake * s.accel * 0.6 * Math.max(0, 1 - Math.max(0, -vf) / s.reverseTop);
    }
    impulse(p, _f.x * a * m * dt, 0, _f.z * a * m * dt);
  }
  // the rudder needs water moving past it, but a little works at a standstill
  const dir = vf < -0.5 ? -1 : 1;
  const bite = Math.max(0.3, Math.min(1, Math.abs(vf) / 8));
  yawTowards(p, -inp.steer * BOAT.turn * bite * dir, BOAT.turnGain * share, dt);
  // lean into the turn, and stay upright (the corner springs do most of it)
  const lean = Math.max(-0.35, Math.min(0.35, -av.y * Math.abs(vf) * BOAT.lean * 0.1));
  _tUp.copy(UP).addScaledVector(_rt, Math.sin(lean)).normalize();
  tiltTowards(p, _tUp, 6 * share, 2.5 * share, dt);
  p.steerAngle = inp.steer * 0.5;
}

// ---- helicopters ------------------------------------------------------------

function stepHeli(p: VehiclePhysics, dt: number): void {
  const s = p.spec;
  const b = p.body;
  const inp = p.input;
  const m = s.mass;
  const g = SIM.gravity;
  const aboard = p.occupied && !p.dead;
  p.rotor = aboard ? Math.min(1, p.rotor + dt / HELI.spinUp) : Math.max(0, p.rotor - dt / HELI.spinDown);
  p.rotorAngle = (p.rotorAngle + p.rotor * 42 * dt) % (Math.PI * 2);
  if (b.isSleeping()) {
    if (aboard) b.wakeUp();
    else return;
  }
  // skids on the ground?
  const [, hy] = s.body;
  const r = p.ray;
  r.origin.x = p.pos.x;
  r.origin.y = p.pos.y;
  r.origin.z = p.pos.z;
  r.dir.x = 0;
  r.dir.y = -1;
  r.dir.z = 0;
  const hit = p.world.castRay(r, hy + 0.6, true, undefined, GROUPS.wheelRay, undefined, b);
  const onGround = !!hit && hit.timeOfImpact < hy + 0.35;
  p.groundedCount = onGround ? 4 : 0;
  p.airTime = onGround ? 0 : p.airTime + dt;
  const lift = p.rotor >= HELI.liftAt;
  const up = inp.handbrake ? 1 : 0;
  const down = inp.boost ? 1 : 0;
  _f.set(p.fwd.x, 0, p.fwd.z);
  if (_f.lengthSq() < 1e-4) _f.set(0, 0, 1);
  _f.normalize();
  _rt.set(-_f.z, 0, _f.x);
  p.boosting = false;
  if (!lift || (onGround && !up && p.vel.y < 0.5)) {
    // sat on its skids (or falling): keep it level on the ground, nothing more
    p.flying = false;
    if (onGround) tiltTowards(p, UP, 4, 2, dt);
    // a little lift while the rotor is going, so a landing is soft
    if (!onGround && p.rotor > 0.3) impulse(p, 0, m * g * p.rotor * 0.7 * dt, 0);
    p.steerAngle = 0;
    return;
  }
  p.flying = true;
  // what the sticks ask for: forward along the nose, up or down, hold height otherwise
  const wf = inp.throttle * HELI.speed - inp.brake * HELI.back;
  let wy = up * HELI.climb - down * HELI.sink;
  const sea = p.sea ?? 0;
  if (p.pos.y > sea + HELI.ceiling) wy = Math.min(wy, -1);
  _want.set(_f.x * wf, wy, _f.z * wf);
  _acc.subVectors(_want, p.vel).multiplyScalar(HELI.response);
  _acc.y = (_want.y - p.vel.y) * HELI.vresponse;
  const ah = Math.hypot(_acc.x, _acc.z);
  if (ah > HELI.accel) {
    _acc.x *= HELI.accel / ah;
    _acc.z *= HELI.accel / ah;
  }
  _acc.y = Math.max(-HELI.vaccel, Math.min(HELI.vaccel, _acc.y));
  impulse(p, _acc.x * m * dt, (_acc.y + g) * m * dt, _acc.z * m * dt);
  yawTowards(p, -inp.steer * HELI.yawRate, 3, dt);
  // tilt to show it: nose down to speed up, nose up to slow, bank into turns
  const along = (_acc.x * _f.x + _acc.z * _f.z) / HELI.accel;
  const vf = p.vel.x * _f.x + p.vel.z * _f.z;
  const pitch = Math.max(-1, Math.min(1, along)) * HELI.tilt + (vf / HELI.speed) * 0.08;
  // right stick, right side down
  const bank = inp.steer * HELI.bank * Math.min(1, Math.abs(vf) / 12);
  _tUp.copy(UP).addScaledVector(_f, Math.sin(pitch)).addScaledVector(_rt, Math.sin(bank)).normalize();
  tiltTowards(p, _tUp, 10, 4, dt);
  p.steerAngle = inp.steer * 0.4;
}
