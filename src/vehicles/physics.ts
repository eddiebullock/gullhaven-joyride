// Arcade ray-cast vehicle on a Rapier rigid body.
//
// Four suspension rays hold the body up. Each grounded wheel cancels part of
// its sideways slip (limited by a friction circle) and pushes or brakes along
// its rolling direction. Rear grip drops while sliding or on the handbrake,
// with hysteresis, which is what makes drifts start easily and hold. In the
// air the body levels itself so landings are forgiving. No rendering here, so
// the handling can be tested headless in Node.

import type RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import { DRIVING, SIM, type VehicleSpec } from '../config/tuning';
import { GROUPS, type R } from '../core/physics';
import { stepCraft } from './craft';

export interface DriveInput {
  throttle: number;
  brake: number;
  /** -1 left .. 1 right */
  steer: number;
  handbrake: boolean;
  boost: boolean;
}

export interface Wheel {
  /** Suspension attach point in body space. */
  local: Vector3;
  front: boolean;
  drive: boolean;
  left: boolean;
  grounded: boolean;
  suspLen: number;
  prevSuspLen: number;
  compression: number;
  load: number;
  contact: Vector3;
  normal: Vector3;
  spin: number;
  spinRate: number;
  /** Sideways slip speed at the contact patch, for skid marks and smoke. */
  slip: number;
  /** Longitudinal wheelspin or lock indicator. */
  spinSlip: number;
  surfaceStatic: boolean;
  /** Contact-point velocity sampled before any impulse this step. */
  vc: Vector3;
}

const UP = new Vector3(0, 1, 0);
const _q = new Quaternion();
const _pos = new Vector3();
const _up = new Vector3();
const _fwd = new Vector3();
const _right = new Vector3();
const _vel = new Vector3();
const _av = new Vector3();
const _attach = new Vector3();
const _wf = new Vector3();
const _ws = new Vector3();
const _vc = new Vector3();
const _com = new Vector3();
const _p = new Vector3();
const _tmp = new Vector3();
const _axis = new Vector3();
const _imp = { x: 0, y: 0, z: 0 };
const _pt = { x: 0, y: 0, z: 0 };
const _zero = { x: 0, y: 0, z: 0 };

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export class VehiclePhysics {
  readonly body: RAPIER.RigidBody;
  readonly colliders: RAPIER.Collider[] = [];
  readonly wheels: Wheel[] = [];
  readonly input: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false };

  steerAngle = 0;
  sliding = false;
  rearGrip: number;
  boostFuel: number = DRIVING.boostSeconds;
  boosting = false;
  /** Signed speed along the body's forward axis, m/s. */
  forwardSpeed = 0;
  speed = 0;
  groundedCount = 0;
  airTime = 0;
  upsideDownTime = 0;
  /** Seconds spent below water with the body submerged. */
  submergedTime = 0;
  /** Set by the owner when the body is under water. */
  inWater = false;
  /** Strongest suspension bottom-out this step (for landing effects). */
  landingImpact = 0;
  /** Boats float on this (the owner sets it; none means no sea). */
  sea: number | null = null;
  /** Someone at the controls (a helicopter's rotor spins up). */
  occupied = false;
  /** Burning or burnt out (a helicopter's rotor winds down). */
  dead = false;
  /** Helicopter: rotor speed, 0 to 1, and the blades' angle for drawing. */
  rotor = 0;
  rotorAngle = 0;
  /** Helicopter or plane: in the air under its own lift. */
  flying = false;
  /** Aircraft turn back by themselves past this rectangle (the owner sets it). */
  fence: { minX: number; maxX: number; minZ: number; maxZ: number } | null = null;
  /** An aircraft past the fence, being turned back. */
  turningBack = false;
  private wasGrounded = true;
  /** Shared ray for the suspension (and a helicopter's look at the ground). */
  readonly ray: RAPIER.Ray;
  private readonly k: number;
  private readonly c: number;
  private readonly massShare: number;
  private readonly localCom: Vector3;

  constructor(
    rapier: R,
    readonly world: RAPIER.World,
    readonly spec: VehicleSpec,
    x: number,
    y: number,
    z: number,
    yaw: number,
  ) {
    const s = spec;
    const desc = rapier.RigidBodyDesc.dynamic()
      .setTranslation(x, y, z)
      .setRotation(yawQuat(yaw))
      .setLinearDamping(0.05)
      .setAngularDamping(0.6)
      .setCanSleep(true);
    this.body = world.createRigidBody(desc);
    this.body.enableCcd(true);
    // the plane works out its own drag (the damping would cost it 2 m/s^2 at a cruise)
    if (s.mode === 'plane') this.body.setLinearDamping(0);

    const [hx, hy, hz] = s.body;
    this.localCom = new Vector3(0, s.comY, 0);
    const ix = (s.mass / 3) * (hy * hy + hz * hz) * s.inertiaScale[0];
    const iy = (s.mass / 3) * (hx * hx + hz * hz) * s.inertiaScale[1];
    const iz = (s.mass / 3) * (hx * hx + hy * hy) * s.inertiaScale[2];
    const craft = (s.mode ?? 'car') !== 'car';
    const main = rapier.ColliderDesc.roundCuboid(hx - 0.08, hy - 0.08, hz - 0.08, 0.08)
      .setTranslation(0, s.bodyY, 0)
      .setMassProperties(s.mass, { x: 0, y: s.comY, z: 0 }, { x: ix, y: iy, z: iz }, { x: 0, y: 0, z: 0, w: 1 })
      // a hull or skids on the ground grind to a halt; a car's tyres and a
      // plane's wheels do their own gripping
      .setFriction(s.mode === 'plane' ? 0.02 : craft ? 0.7 : 0.25)
      // (the lower of the two, or the ground's 0.9 would average it away)
      .setFrictionCombineRule(s.mode === 'plane' ? rapier.CoefficientCombineRule.Min : rapier.CoefficientCombineRule.Average)
      .setRestitution(0.12)
      .setCollisionGroups(GROUPS.vehicle)
      .setActiveEvents(rapier.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setContactForceEventThreshold(s.mass * 6);
    this.colliders.push(world.createCollider(main, this.body));
    if (s.cabin[0] > 0) {
      const [cx, cy, cz] = s.cabin;
      const cabin = rapier.ColliderDesc.roundCuboid(cx - 0.06, cy - 0.06, cz - 0.06, 0.06)
        .setTranslation(s.cabinOffset[0], s.cabinOffset[1], s.cabinOffset[2])
        .setDensity(0)
        .setFriction(0.3)
        .setRestitution(0.1)
        .setCollisionGroups(GROUPS.vehicle);
      this.colliders.push(world.createCollider(cabin, this.body));
    }

    const cornerMass = s.mass / 4;
    const w = 2 * Math.PI * s.springHz;
    this.k = cornerMass * w * w;
    this.c = 2 * s.dampingRatio * Math.sqrt(this.k * cornerMass);
    this.massShare = s.mass / 4;
    this.rearGrip = s.gripRear;

    const positions: [number, number, boolean, boolean][] = [
      [s.halfTrack, s.axleFront, true, true],
      [-s.halfTrack, s.axleFront, true, false],
      [s.halfTrack, s.axleRear, false, true],
      [-s.halfTrack, s.axleRear, false, false],
    ];
    // boats and helicopters have no wheels
    if (craft) positions.length = 0;
    for (const [wx, wz, front, left] of positions) {
      this.wheels.push({
        local: new Vector3(wx, s.attachY, wz),
        front,
        left,
        drive: s.drive === 'all' || (s.drive === 'front') === front,
        grounded: false,
        suspLen: s.restLength,
        prevSuspLen: s.restLength,
        compression: 0,
        load: 0,
        contact: new Vector3(),
        normal: new Vector3(0, 1, 0),
        spin: 0,
        spinRate: 0,
        slip: 0,
        spinSlip: 0,
        surfaceStatic: true,
        vc: new Vector3(),
      });
    }
    this.ray = new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  }

  /** World-space basis of the body, refreshed by `readState`. */
  readonly pos = new Vector3();
  readonly quat = new Quaternion();
  readonly up = new Vector3(0, 1, 0);
  readonly fwd = new Vector3(0, 0, 1);
  readonly right = new Vector3(-1, 0, 0);
  readonly vel = new Vector3();
  /** Velocity going into the current step, before any crash took it away. */
  readonly preVel = new Vector3();

  readState(): void {
    const t = this.body.translation();
    const r = this.body.rotation();
    this.pos.set(t.x, t.y, t.z);
    this.quat.set(r.x, r.y, r.z, r.w);
    this.up.set(0, 1, 0).applyQuaternion(this.quat);
    this.fwd.set(0, 0, 1).applyQuaternion(this.quat);
    this.right.set(-1, 0, 0).applyQuaternion(this.quat);
    const v = this.body.linvel();
    this.vel.set(v.x, v.y, v.z);
    this.speed = this.vel.length();
    this.forwardSpeed = this.vel.dot(this.fwd);
  }

  step(dt: number): void {
    const s = this.spec;
    const body = this.body;
    this.preVel.copy(this.vel);
    if ((s.mode ?? 'car') !== 'car') {
      this.readState();
      stepCraft(this, dt);
      return;
    }
    if (body.isSleeping()) {
      const inp = this.input;
      if (inp.throttle > 0 || inp.brake > 0 || Math.abs(inp.steer) > 0) body.wakeUp();
      else {
        this.readState();
        return;
      }
    }
    this.readState();
    _pos.copy(this.pos);
    _q.copy(this.quat);
    _up.copy(this.up);
    _fwd.copy(this.fwd);
    _right.copy(this.right);
    _vel.copy(this.vel);
    const av = body.angvel();
    _av.set(av.x, av.y, av.z);
    _com.copy(this.localCom).applyQuaternion(_q).add(_pos);

    const inp = this.input;
    const speed = this.speed;
    const fwdSpeed = this.forwardSpeed;
    const mass = s.mass;

    // Boost fuel
    this.boosting = inp.boost && this.boostFuel > 0 && inp.throttle > 0;
    if (this.boosting) this.boostFuel = Math.max(0, this.boostFuel - dt);
    else this.boostFuel = Math.min(DRIVING.boostSeconds, this.boostFuel + DRIVING.boostRechargePerSecond * dt);

    // Steering: tight at low speed, calm at high speed, quick to re-centre.
    const steerT = smoothstep(2, s.topSpeed * 0.75, Math.abs(fwdSpeed));
    const maxSteer = ((s.steerLowDeg + (s.steerHighDeg - s.steerLowDeg) * steerT) * Math.PI) / 180;
    let target = inp.steer * maxSteer;
    // While sliding, let the player counter-steer harder (steering into the slide).
    const yawNow = body.angvel().y;
    if (this.sliding && inp.steer * yawNow > 0) {
      target = inp.steer * Math.max(maxSteer, (s.steerLowDeg * 0.6 * Math.PI) / 180);
    }
    const rate = (s.steerRateDeg * Math.PI) / 180;
    const back = Math.abs(target) < Math.abs(this.steerAngle) || Math.sign(target) !== Math.sign(this.steerAngle);
    const maxDelta = rate * (back ? 1.8 : 1) * dt;
    this.steerAngle += Math.max(-maxDelta, Math.min(maxDelta, target - this.steerAngle));

    // Longitudinal demand
    let engineAccel = 0;
    let brakeDecel = 0;
    const top = s.topSpeed * (this.boosting ? 1.25 : 1);
    if (inp.throttle > 0) {
      if (fwdSpeed > -1) {
        const f = Math.max(0, fwdSpeed) / top;
        engineAccel = inp.throttle * s.accel * Math.max(0, 1 - f * f * f);
        if (this.boosting) engineAccel += s.boostAccel * Math.max(0, 1 - f);
      } else {
        brakeDecel = s.brakeDecel * inp.throttle;
      }
    }
    if (inp.brake > 0) {
      if (fwdSpeed > 1) {
        brakeDecel = Math.max(brakeDecel, s.brakeDecel * inp.brake);
      } else if (inp.throttle <= 0) {
        const f = Math.max(0, -fwdSpeed) / s.reverseTop;
        engineAccel = -inp.brake * s.accel * 0.7 * Math.max(0, 1 - f * f);
      }
    }
    const coasting = inp.throttle <= 0 && inp.brake <= 0;
    const parked = coasting && speed < DRIVING.parkedSpeed && !inp.handbrake;
    const wake = !parked;

    // Suspension
    let grounded = 0;
    const r = this.ray;
    const maxLen = s.restLength + s.wheelRadius;
    this.landingImpact = 0;
    for (const w of this.wheels) {
      _attach.copy(w.local).applyQuaternion(_q).add(_pos);
      r.origin.x = _attach.x;
      r.origin.y = _attach.y;
      r.origin.z = _attach.z;
      r.dir.x = -_up.x;
      r.dir.y = -_up.y;
      r.dir.z = -_up.z;
      const hit = this.world.castRayAndGetNormal(r, maxLen, true, undefined, GROUPS.wheelRay, undefined, body);
      w.prevSuspLen = w.suspLen;
      if (!hit) {
        w.grounded = false;
        w.suspLen = Math.min(s.restLength, w.suspLen + dt * 4);
        w.compression = 0;
        w.load = 0;
        w.slip = 0;
        w.spinSlip = 0;
        continue;
      }
      grounded++;
      w.grounded = true;
      w.surfaceStatic = hit.collider.parent()?.isFixed() ?? true;
      const dist = hit.timeOfImpact;
      w.suspLen = Math.max(0, Math.min(s.restLength, dist - s.wheelRadius));
      w.compression = s.restLength - w.suspLen;
      w.contact.copy(_attach).addScaledVector(_up, -dist);
      w.normal.set(hit.normal.x, hit.normal.y, hit.normal.z);
      const compVel = (w.prevSuspLen - w.suspLen) / dt;
      let f = this.k * w.compression + this.c * compVel;
      // Bump stop near full compression
      const travel = w.suspLen / s.restLength;
      if (travel < 0.15) f += this.k * (0.15 - travel) * 6;
      if (compVel > 3) this.landingImpact = Math.max(this.landingImpact, compVel);
      w.load = Math.max(0, f);
    }
    this.groundedCount = grounded;

    // Anti-roll: share load across each axle
    for (let a = 0; a < 4; a += 2) {
      const l = this.wheels[a]!;
      const rr = this.wheels[a + 1]!;
      const diff = (l.compression - rr.compression) * this.k * s.antiRoll;
      if (l.grounded) l.load = Math.max(0, l.load + diff);
      if (rr.grounded) rr.load = Math.max(0, rr.load - diff);
    }

    // Slide state with hysteresis
    let rearLat = 0;
    let rearCount = 0;
    for (const w of this.wheels) {
      if (!w.grounded || w.front) continue;
      _tmp.copy(w.contact);
      const vc = body.velocityAtPoint(_tmp);
      rearLat += Math.abs(vc.x * _right.x + vc.y * _right.y + vc.z * _right.z);
      rearCount++;
    }
    rearLat = rearCount ? rearLat / rearCount : 0;
    if (!this.sliding && grounded > 0 && ((inp.handbrake && speed > 6) || rearLat > s.slideEnter)) this.sliding = true;
    else if (this.sliding && rearLat < s.slideExit && !inp.handbrake) this.sliding = false;
    const gripTarget = inp.handbrake ? s.handbrakeGripRear : this.sliding ? s.slideGripRear : s.gripRear;
    this.rearGrip += (gripTarget - this.rearGrip) * Math.min(1, dt * (gripTarget < this.rearGrip ? 14 : 4));

    // Drive wheels share engine force
    let nDrive = 0;
    for (const w of this.wheels) if (w.drive && w.grounded) nDrive++;

    // Sample every contact velocity first: Rapier applies impulses to the
    // velocity immediately, so sampling inside the loop would make the result
    // depend on wheel order and pull the car to one side.
    for (const w of this.wheels) {
      if (!w.grounded) continue;
      const v = body.velocityAtPoint(w.contact);
      w.vc.set(v.x, v.y, v.z);
    }

    const cosS = Math.cos(this.steerAngle);
    const sinS = Math.sin(this.steerAngle);
    for (const w of this.wheels) {
      if (!w.grounded) {
        w.spinRate += ((engineAccel * 4) / s.wheelRadius - w.spinRate) * Math.min(1, dt * 2);
        w.spin += w.spinRate * dt;
        continue;
      }
      // Suspension impulse along body up at the attach point
      _attach.copy(w.local).applyQuaternion(_q).add(_pos);
      _imp.x = _up.x * w.load * dt;
      _imp.y = _up.y * w.load * dt;
      _imp.z = _up.z * w.load * dt;
      _pt.x = _attach.x;
      _pt.y = _attach.y;
      _pt.z = _attach.z;
      body.applyImpulseAtPoint(_imp, _pt, wake);

      // Rolling and lateral directions on the ground plane
      const n = w.normal;
      if (w.front) {
        _wf.copy(_fwd).multiplyScalar(cosS).addScaledVector(_right, sinS);
      } else {
        _wf.copy(_fwd);
      }
      _wf.addScaledVector(n, -_wf.dot(n)).normalize();
      _ws.crossVectors(_wf, n).normalize(); // points to the vehicle's right

      _vc.copy(w.vc);
      const vLat = _vc.dot(_ws);
      const vLong = _vc.dot(_wf);

      const mu = w.front ? s.gripFront : this.rearGrip;
      const maxImp = mu * w.load * dt;

      let latImp = -vLat * this.massShare * DRIVING.lateralStiffness;
      if (this.sliding && !w.front) latImp *= DRIVING.slideLateralScale;
      let longF = 0;
      if (w.drive && nDrive > 0) longF += (mass * engineAccel) / nDrive;
      if (brakeDecel > 0 && Math.abs(vLong) > 0.05) {
        longF -= Math.sign(vLong) * Math.min(brakeDecel * this.massShare, (Math.abs(vLong) * this.massShare) / dt);
      }
      if (inp.handbrake && !w.front && Math.abs(vLong) > 0.05) {
        longF -= Math.sign(vLong) * Math.min(12 * this.massShare, (Math.abs(vLong) * this.massShare) / dt);
      }
      if (coasting) {
        const decel = DRIVING.rollingResistance + (Math.abs(vLong) > 2 ? DRIVING.engineBrake : 0);
        longF -= Math.sign(vLong) * Math.min(decel * this.massShare, (Math.abs(vLong) * this.massShare) / dt);
      }
      if (parked) {
        // Hold still on slopes.
        longF = (-vLong * this.massShare) / dt;
      }
      let longImp = longF * dt;
      const total = Math.hypot(latImp, longImp);
      w.spinSlip = 0;
      if (total > maxImp && total > 0) {
        const sc = maxImp / total;
        if (Math.abs(longImp) > maxImp * 0.9) w.spinSlip = Math.abs(longImp) / Math.max(maxImp, 1e-3) - 0.9;
        latImp *= sc;
        longImp *= sc;
      }
      w.slip = Math.abs(vLat);

      // Apply tyre forces near centre-of-mass height so the body barely rolls.
      const h = _tmp.copy(_com).sub(w.contact).dot(_up);
      _p.copy(w.contact).addScaledVector(_up, h * DRIVING.tyreForceLift);
      _imp.x = _ws.x * latImp + _wf.x * longImp;
      _imp.y = _ws.y * latImp + _wf.y * longImp;
      _imp.z = _ws.z * latImp + _wf.z * longImp;
      _pt.x = _p.x;
      _pt.y = _p.y;
      _pt.z = _p.z;
      body.applyImpulseAtPoint(_imp, _pt, wake);

      w.spinRate = vLong / s.wheelRadius;
      if (w.drive && inp.handbrake === false && w.spinSlip > 0.2) w.spinRate += Math.sign(engineAccel) * 25;
      if (inp.handbrake && !w.front) w.spinRate = 0;
      w.spin += w.spinRate * dt;
    }

    const yawRate = _av.dot(_up);
    if (grounded >= 2) {
      // Downforce
      const df = mass * SIM.gravity * s.downforce * Math.min(1.5, (speed / s.topSpeed) ** 2);
      _imp.x = -_up.x * df * dt;
      _imp.y = -_up.y * df * dt;
      _imp.z = -_up.z * df * dt;
      body.applyImpulse(_imp, wake);

      // Drift assist: steering adds yaw while sliding.
      if ((this.sliding || inp.handbrake) && speed > 4) {
        const iy = mass * (s.body[0] ** 2 + s.body[2] ** 2) * 0.33;
        const desired = -inp.steer * Math.min(s.driftYawAssist, DRIVING.driftLateral / Math.max(speed, 1)) * Math.min(1, speed / 8);
        const tq = (desired - yawRate) * iy * 2.2 * dt;
        _imp.x = _up.x * tq;
        _imp.y = _up.y * tq;
        _imp.z = _up.z * tq;
        body.applyTorqueImpulse(_imp, true);
      } else if (speed > 8) {
        // Calm yaw at speed when not sliding, so straight lines stay straight.
        const iy = mass * (s.body[0] ** 2 + s.body[2] ** 2) * 0.33;
        // Only damp yaw beyond what the steering asks for (oversteer); never add yaw.
        const expected = (-fwdSpeed * Math.tan(this.steerAngle)) / (s.axleFront - s.axleRear);
        if (Math.abs(yawRate) > Math.abs(expected) || yawRate * expected < 0) {
          const excess = yawRate - (yawRate * expected > 0 ? expected : 0);
          const tq = -excess * iy * DRIVING.yawCalm * dt * Math.min(1, speed / 25);
          _imp.x = _up.x * tq;
          _imp.y = _up.y * tq;
          _imp.z = _up.z * tq;
          body.applyTorqueImpulse(_imp, wake);
        }
      }
      // Drift carry: swing the velocity toward the heading without losing speed,
      // so a slide flows through the corner instead of scrubbing to a halt.
      if (this.sliding && speed > 5 && inp.throttle > 0) {
        const vUp = _vel.dot(_up);
        _tmp.copy(_vel).addScaledVector(_up, -vUp); // horizontal velocity
        const vh = _tmp.length();
        const dir = fwdSpeed >= 0 ? 1 : -1;
        _axis.copy(_fwd).multiplyScalar(dir).addScaledVector(_up, -_fwd.dot(_up) * dir).normalize();
        const cos = Math.max(-1, Math.min(1, _tmp.dot(_axis) / Math.max(vh, 1e-3)));
        const ang = Math.acos(cos);
        if (ang > 0.01 && ang < 2.2) {
          const t = Math.min(1, (DRIVING.driftCarry * dt) / ang);
          // target = slerp-ish: lerp then rescale to the same speed
          _p.copy(_tmp).lerp(_axis.multiplyScalar(vh), t).setLength(vh);
          _imp.x = (_p.x - _tmp.x) * mass;
          _imp.y = (_p.y - _tmp.y) * mass;
          _imp.z = (_p.z - _tmp.z) * mass;
          body.applyImpulse(_imp, true);
        }
      }
      // Two-wheelers: stay upright with a strong roll spring.
      if (s.twoWheeler) this.levelRoll(dt, 30, 6);
    }

    if (grounded === 0) {
      this.airTime += dt;
      // Level pitch and roll toward world up; let the player nudge yaw.
      _axis.crossVectors(_up, UP);
      const iAvg = mass * (s.body[1] ** 2 + s.body[2] ** 2) * 0.33 * 1.6;
      const worldYawRate = _av.y;
      const tilt = _av.setY(0);
      const strength = Math.min(1, this.airTime * 2.5);
      _imp.x = (_axis.x * DRIVING.airLevel * strength - tilt.x * DRIVING.airDamp) * iAvg * dt;
      _imp.y = _axis.y * DRIVING.airLevel * strength * iAvg * dt;
      _imp.z = (_axis.z * DRIVING.airLevel * strength - tilt.z * DRIVING.airDamp) * iAvg * dt;
      // Steering nudges yaw in the air toward a gentle target rate.
      _imp.y += (-inp.steer * DRIVING.airSteer - worldYawRate) * iAvg * 0.6 * dt;
      body.applyTorqueImpulse(_imp, true);
    } else {
      this.airTime = 0;
    }
    if (grounded > 0 && grounded < 4 && !s.twoWheeler && this.up.y > 0.5) {
      // On two wheels: gently push back down so kerbs and ramps never flip it.
      this.levelRoll(dt, 6, 2.5);
    }
    this.wasGrounded = grounded > 0;

    // Upside down and slow: right itself after a moment.
    if (_up.y < 0.3 && speed < 3) {
      this.upsideDownTime += dt;
      if (this.upsideDownTime > DRIVING.autoRightDelay) this.rightSelf();
    } else {
      this.upsideDownTime = 0;
    }
  }

  /** Torque the body toward zero roll about its forward axis. */
  private levelRoll(dt: number, stiffness: number, damping: number): void {
    const s = this.spec;
    // roll angle: how far body right tilts out of the horizontal plane
    const roll = Math.asin(Math.max(-1, Math.min(1, this.right.y)));
    const av = this.body.angvel();
    const rollRate = av.x * this.fwd.x + av.y * this.fwd.y + av.z * this.fwd.z;
    const iz = s.mass * (s.body[0] ** 2 + s.body[1] ** 2) * 0.33 * s.inertiaScale[2];
    const tq = (roll * stiffness - rollRate * damping) * iz * dt;
    _imp.x = this.fwd.x * tq;
    _imp.y = this.fwd.y * tq;
    _imp.z = this.fwd.z * tq;
    this.body.applyTorqueImpulse(_imp, true);
  }

  /** Flip upright on the spot, lifted clear of the ground. */
  rightSelf(): void {
    this.readState();
    const yaw = Math.atan2(this.fwd.x, this.fwd.z);
    this.place(this.pos.x, this.pos.y + 1.4, this.pos.z, yaw);
  }

  /** Teleport to a pose with zero velocity. */
  place(x: number, y: number, z: number, yaw: number): void {
    this.body.setTranslation({ x, y, z }, true);
    this.body.setRotation(yawQuat(yaw), true);
    this.body.setLinvel(_zero, true);
    this.body.setAngvel(_zero, true);
    this.steerAngle = 0;
    this.sliding = false;
    this.upsideDownTime = 0;
    this.airTime = 0;
    this.submergedTime = 0;
    this.flying = false;
    this.turningBack = false;
    for (const w of this.wheels) {
      w.suspLen = this.spec.restLength;
      w.prevSuspLen = this.spec.restLength;
    }
    this.readState();
  }

  /** Lowest point of the wheels below the body origin at rest, for spawning. */
  rideHeight(): number {
    const s = this.spec;
    // a boat or a helicopter rests on the bottom of its hull
    if ((s.mode ?? 'car') !== 'car') return s.body[1] - s.bodyY;
    return -(s.attachY - s.restLength * 0.8 - s.wheelRadius);
  }

  dispose(): void {
    this.world.removeRigidBody(this.body);
  }

  get wasOnGround(): boolean {
    return this.wasGrounded;
  }
}

export function yawQuat(yaw: number): { x: number; y: number; z: number; w: number } {
  return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
}
