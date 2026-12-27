// The hero: a kinematic capsule driven by Rapier's character controller.
// Fast, a bit exaggerated, generous in the air, quick to get in and out of
// anything with wheels.

import type RAPIER from '@dimforge/rapier3d-compat';
import { Group, Vector3 } from 'three';
import { DRIVING, HERO, WORLD } from '../config/tuning';
import type { EventBus } from '../core/events';
import type { Input } from '../core/input';
import { GROUPS, RAPIER as R, type Physics } from '../core/physics';
import type { WorldLike } from '../core/types';
import type { Vehicle } from '../vehicles/vehicle';

export type HeroState = 'foot' | 'entering' | 'driving' | 'exiting' | 'tumble' | 'getup' | 'roll' | 'swim' | 'climb';

export interface HeroCtx {
  physics: Physics;
  input: Input;
  events: EventBus;
  world: WorldLike;
  vehicles: () => readonly Vehicle[];
  cameraYaw: () => number;
  /** E close to a cat or a dog: pets it instead of shoving (true if it did). */
  pet?: () => boolean;
}

/** What the animation layer needs each frame. */
export interface HeroAnimState {
  state: HeroState;
  speed: number;
  grounded: boolean;
  vy: number;
  sprinting: boolean;
  dancing: boolean;
  shoving: number;
  /** 1 -> 0 while she pets a cat or a dog. */
  petting: number;
  firing: number;
  landing: number;
  stateTime: number;
  tumbleSpin: Vector3;
  aiming: boolean;
  /** Hanging under the parachute. */
  chute: boolean;
}

const _v = new Vector3();
const _w = new Vector3();
const _move = { x: 0, y: 0, z: 0 };
const _next = { x: 0, y: 0, z: 0 };

export class Hero {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  private kcc: RAPIER.KinematicCharacterController;
  readonly root = new Group();
  readonly vel = new Vector3();
  /** Capsule centre. */
  readonly pos = new Vector3();
  facing = 0;
  state: HeroState = 'foot';
  stateTime = 0;
  grounded = true;
  private sinceGrounded = 0;
  private jumpBuffered = 0;
  private jumpHeld = false;
  private jumpCutDone = false;
  sprinting = false;
  dancing = false;
  shoving = 0;
  /** Seconds left petting a stray. */
  petting = 0;
  firing = 0;
  landing = 0;
  vehicle: Vehicle | null = null;
  /** Hit points; the game knocks her out at zero. */
  health = 100;
  /** Seconds since she was last hurt (health comes back after a while). */
  sinceHurt = 99;
  private enterFrom = new Vector3();
  private enterTo = new Vector3();
  private airPeakVy = 0;
  /** Under an open parachute (only ever in the 'foot' state, in the air). */
  chute = false;
  /** Seconds since the parachute opened. */
  chuteTime = 0;
  /** Could open the parachute now: falling, high enough, nothing in the way. */
  chuteReady = false;
  /** Gliding with Jump held (a flare). */
  flaring = false;
  private flareArmed = false;
  readonly tumbleSpin = new Vector3();
  private tumbleBody: RAPIER.RigidBody | null = null;

  private prevPos = new Vector3();
  readonly renderPos = new Vector3();
  /** Height from capsule centre to feet. */
  readonly footOffset = HERO.halfHeight + HERO.radius;

  constructor(private ctx: HeroCtx, x: number, y: number, z: number, yaw: number) {
    const world = ctx.physics.world;
    this.body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y + this.footOffset, z));
    this.collider = world.createCollider(
      R.ColliderDesc.capsule(HERO.halfHeight, HERO.radius).setCollisionGroups(GROUPS.hero),
      this.body,
    );
    this.kcc = world.createCharacterController(0.04);
    this.kcc.setUp({ x: 0, y: 1, z: 0 });
    this.kcc.enableAutostep(HERO.stepHeight, 0.2, false);
    this.kcc.enableSnapToGround(0.4);
    this.kcc.setMaxSlopeClimbAngle((HERO.maxSlopeDeg * Math.PI) / 180);
    this.kcc.setMinSlopeSlideAngle(((HERO.maxSlopeDeg + 6) * Math.PI) / 180);
    this.kcc.setApplyImpulsesToDynamicBodies(true);
    this.kcc.setCharacterMass(70);
    this.kcc.setSlideEnabled(true);
    this.pos.set(x, y + this.footOffset, z);
    this.prevPos.copy(this.pos);
    this.renderPos.copy(this.pos);
    this.facing = yaw;
  }

  get feet(): Vector3 {
    return _w.set(this.renderPos.x, this.renderPos.y - this.footOffset, this.renderPos.z);
  }

  get onFoot(): boolean {
    return this.state !== 'driving' && this.state !== 'entering';
  }

  anim(): HeroAnimState {
    return {
      state: this.state,
      speed: Math.hypot(this.vel.x, this.vel.z),
      grounded: this.grounded,
      vy: this.vel.y,
      sprinting: this.sprinting,
      dancing: this.dancing,
      shoving: this.shoving,
      petting: this.petting / HERO.petTime,
      firing: this.firing,
      landing: this.landing,
      stateTime: this.stateTime,
      tumbleSpin: this.tumbleSpin,
      aiming: this.firing > 0,
      chute: this.chute,
    };
  }

  private setState(s: HeroState): void {
    this.state = s;
    this.stateTime = 0;
    if (s !== 'foot') this.closeChute();
    // Her own collider only exists while she is walking about.
    this.collider.setEnabled(s !== 'driving' && s !== 'entering' && s !== 'tumble');
  }

  fixedUpdate(dt: number): void {
    this.prevPos.copy(this.pos);
    this.stateTime += dt;
    this.shoving = Math.max(0, this.shoving - dt);
    this.petting = Math.max(0, this.petting - dt);
    this.firing = Math.max(0, this.firing - dt);
    this.sinceHurt += dt;
    if (this.sinceHurt > 6 && this.health > 0 && this.health < 100) this.health = Math.min(100, this.health + dt * 6);
    this.landing = Math.max(0, this.landing - dt);
    const input = this.ctx.input;

    switch (this.state) {
      case 'driving':
        this.followVehicle();
        if (input.pressed('enter')) this.exitVehicle();
        return;
      case 'entering': {
        const t = Math.min(1, this.stateTime / 0.32);
        const v = this.vehicle;
        if (v) {
          this.doorPoint(v, this.enterTo);
          this.pos.lerpVectors(this.enterFrom, this.enterTo, t);
          this.facing = Math.atan2(v.phys.fwd.x, v.phys.fwd.z);
        }
        if (t >= 1) this.finishEnter();
        return;
      }
      case 'tumble':
        this.updateTumble(dt);
        return;
      case 'getup':
        if (this.stateTime > HERO.getUpTime) this.setState('foot');
        this.moveFoot(dt, 0);
        return;
      default:
        this.moveFoot(dt, 1);
    }
  }

  private moveFoot(dt: number, control: number): void {
    if (this.chute) {
      this.glide(dt);
      return;
    }
    const input = this.ctx.input;
    const camYaw = this.ctx.cameraYaw();
    const fx = Math.sin(camYaw);
    const fz = Math.cos(camYaw);
    // right = forward x up
    const rx = -fz;
    const rz = fx;
    let mx = (fx * input.moveY + rx * input.moveX) * control;
    let mz = (fz * input.moveY + rz * input.moveX) * control;
    const mlen = Math.hypot(mx, mz);
    if (mlen > 1) {
      mx /= mlen;
      mz /= mlen;
    }
    const moving = mlen > 0.05;
    if (moving) {
      this.dancing = false;
      this.petting = 0;
    }
    if (control > 0 && input.pressed('dance') && this.grounded) this.dancing = !this.dancing;
    if (control > 0 && input.pressed('interact') && this.grounded && this.ctx.pet?.()) {
      this.petting = HERO.petTime;
      this.dancing = false;
    } else if (control > 0 && input.pressed('interact')) {
      this.shoving = 0.35;
      this.dancing = false;
      this.ctx.events.emit('player:shove', {
        x: this.pos.x,
        z: this.pos.z,
        facing: this.facing,
        power: this.sprinting ? 1.5 : 1,
      });
    }

    this.sprinting = moving && input.held('sprint') && control > 0;
    const top = this.sprinting ? HERO.sprintSpeed : HERO.runSpeed;
    const tx = mx * top;
    const tz = mz * top;
    const accel = this.grounded ? (moving ? HERO.groundAccel : HERO.groundDecel) : HERO.airAccel;
    const dvx = tx - this.vel.x;
    const dvz = tz - this.vel.z;
    const dvl = Math.hypot(dvx, dvz);
    const maxDv = accel * dt;
    if (dvl > maxDv) {
      this.vel.x += (dvx / dvl) * maxDv;
      this.vel.z += (dvz / dvl) * maxDv;
    } else {
      this.vel.x = tx;
      this.vel.z = tz;
    }
    if (moving) {
      const target = Math.atan2(mx, mz);
      let d = target - this.facing;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.facing += d * Math.min(1, HERO.turnRate * dt);
    }

    // Jumping with coyote time and a buffer
    if (control > 0 && input.pressed('jump')) this.jumpBuffered = HERO.jumpBuffer;
    else this.jumpBuffered = Math.max(0, this.jumpBuffered - dt);
    const canJump = this.grounded || this.sinceGrounded < HERO.coyoteTime;
    if (this.jumpBuffered > 0 && canJump && this.vel.y <= 0.5) {
      this.vel.y = HERO.jumpSpeed * (this.sprinting ? 1.08 : 1);
      this.jumpBuffered = 0;
      this.grounded = false;
      this.sinceGrounded = HERO.coyoteTime;
      this.jumpHeld = true;
      this.jumpCutDone = false;
      this.dancing = false;
      this.ctx.events.emit('player:jump', {});
    }
    if (this.jumpHeld && !input.held('jump')) {
      this.jumpHeld = false;
      if (!this.jumpCutDone && this.vel.y > 0) {
        this.vel.y *= HERO.jumpCut;
        this.jumpCutDone = true;
      }
    }

    // Gravity
    if (!this.grounded) this.vel.y = Math.max(-HERO.maxFall, this.vel.y - HERO.gravity * dt);
    else if (this.vel.y < 0) this.vel.y = -2;

    this.airPeakVy = Math.min(this.airPeakVy, this.vel.y);
    this.chuteReady = control > 0 && this.canOpenChute();
    if (this.chuteReady && input.pressed('jump')) {
      this.openChute();
      return;
    }
    this.integrate(dt);

    if (control > 0 && input.pressed('enter')) this.tryEnter();
  }

  // ---- the parachute ------------------------------------------------------

  /** Height of her feet above whatever is under her: ground, a roof or the sea. */
  dropHeight(): number {
    const feet = this.pos.y - this.footOffset;
    const ground = this.ctx.physics.groundHeight(this.pos.x, this.pos.z, this.pos.y) ?? this.ctx.world.heightAt(this.pos.x, this.pos.z);
    const sea = this.ctx.world.seaLevel;
    return feet - Math.max(ground, sea ?? -1e9);
  }

  private canOpenChute(): boolean {
    if (this.state !== 'foot' || this.grounded || this.sinceGrounded < 0.25 || this.vel.y > -2) return false;
    return this.dropHeight() > HERO.chuteMinHeight;
  }

  private openChute(): void {
    this.chute = true;
    this.chuteTime = 0;
    this.chuteReady = false;
    this.flareArmed = false;
    this.flaring = false;
    this.jumpBuffered = 0;
    this.dancing = false;
    this.sprinting = false;
    this.ctx.events.emit('player:chute', { open: true });
  }

  closeChute(): void {
    if (!this.chute) return;
    this.chute = false;
    this.flaring = false;
    this.airPeakVy = 0;
    this.ctx.events.emit('player:chute', { open: false });
  }

  /** Under the canopy: steer towards the stick, as on foot, at a steady glide. */
  private glide(dt: number): void {
    const input = this.ctx.input;
    this.chuteTime += dt;
    const camYaw = this.ctx.cameraYaw();
    const fx = Math.sin(camYaw);
    const fz = Math.cos(camYaw);
    const mx = fx * input.moveY - fz * input.moveX;
    const mz = fz * input.moveY + fx * input.moveX;
    if (Math.hypot(mx, mz) > 0.2) {
      let d = Math.atan2(mx, mz) - this.facing;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      const turn = HERO.chuteTurn * dt;
      this.facing += Math.max(-turn, Math.min(turn, d));
    }
    // the press that opened it is not a flare: only a fresh hold is
    if (!input.held('jump')) this.flareArmed = true;
    this.flaring = this.flareArmed && input.held('jump');
    const speed = this.flaring ? HERO.chuteFlareSpeed : HERO.chuteSpeed;
    const sink = this.flaring ? HERO.chuteFlareSink : HERO.chuteSink;
    const k = 1 - Math.exp(-dt * 2.2);
    this.vel.x += (Math.sin(this.facing) * speed - this.vel.x) * k;
    this.vel.z += (Math.cos(this.facing) * speed - this.vel.z) * k;
    // the canopy bites hard: free fall to a steady sink in about a second
    this.vel.y += (-sink - this.vel.y) * (1 - Math.exp(-dt * 3.5));
    // a parachute landing is never a hard one, whatever the fall before it
    this.airPeakVy = this.vel.y;
    this.integrate(dt);
    const sea = this.ctx.world.seaLevel;
    if (this.grounded || (sea !== null && this.pos.y - this.footOffset < sea + 0.05)) this.closeChute();
  }

  /** Move the capsule through the world with the character controller. */
  private integrate(dt: number): void {
    _move.x = this.vel.x * dt;
    _move.y = this.vel.y * dt;
    _move.z = this.vel.z * dt;
    this.kcc.computeColliderMovement(this.collider, _move, R.QueryFilterFlags.EXCLUDE_SENSORS, GROUPS.heroQuery);
    const m = this.kcc.computedMovement();
    const wasGrounded = this.grounded;
    this.grounded = this.kcc.computedGrounded();
    // Hit a ceiling: stop rising
    if (this.vel.y > 0 && m.y < _move.y * 0.5) this.vel.y = 0;
    this.pos.x += m.x;
    this.pos.y += m.y;
    this.pos.z += m.z;
    if (this.grounded) {
      this.sinceGrounded = 0;
      if (!wasGrounded) {
        const impact = -this.airPeakVy;
        this.landing = Math.min(0.3, impact / 60);
        this.ctx.events.emit('player:land', { speed: impact });
        if (impact > HERO.hardLanding) this.startTumble(_v.set(this.vel.x, 2, this.vel.z), impact / 25);
      }
      this.airPeakVy = 0;
    } else {
      this.sinceGrounded += dt;
    }
    this.safety();
    _next.x = this.pos.x;
    _next.y = this.pos.y;
    _next.z = this.pos.z;
    this.body.setNextKinematicTranslation(_next);
  }

  /** Never fall out of the world: if below the terrain or bounds, put her back. */
  private safety(): void {
    const w = this.ctx.world;
    const ground = w.heightAt(this.pos.x, this.pos.z);
    const feet = this.pos.y - this.footOffset;
    const sea = w.seaLevel;
    const floor = sea !== null ? Math.min(ground, sea - 12) : ground;
    if (feet < floor - 3 || !Number.isFinite(this.pos.x + this.pos.y + this.pos.z)) {
      const p = w.nearestRoad(Number.isFinite(this.pos.x) ? this.pos.x : 0, Number.isFinite(this.pos.z) ? this.pos.z : 0);
      this.teleport(p.x, p.y + 1, p.z);
    }
    const b = w.bounds;
    this.pos.x = Math.min(b.maxX, Math.max(b.minX, this.pos.x));
    this.pos.z = Math.min(b.maxZ, Math.max(b.minZ, this.pos.z));
  }

  afterStep(): void {
    if (this.tumbleBody) {
      const t = this.tumbleBody.translation();
      this.pos.set(t.x, t.y, t.z);
    }
  }

  render(alpha: number): void {
    const v = this.vehicle;
    if (this.state === 'driving' && v) {
      // Ride with the vehicle's interpolated pose so she never lags the seat.
      _v.set(v.spec.seat[0], v.spec.seat[1], v.spec.seat[2]).applyQuaternion(v.renderQuat).add(v.renderPos);
      this.root.position.set(_v.x, _v.y - 0.45, _v.z);
      this.root.quaternion.copy(v.renderQuat);
      this.renderPos.set(_v.x, _v.y - 0.45 + this.footOffset, _v.z);
      return;
    }
    this.renderPos.lerpVectors(this.prevPos, this.pos, alpha);
    this.root.position.set(this.renderPos.x, this.renderPos.y - this.footOffset, this.renderPos.z);
    this.root.rotation.set(0, this.facing, 0);
  }

  // ---- vehicles -------------------------------------------------------

  private nearestVehicle(): Vehicle | null {
    let best: Vehicle | null = null;
    let bestD = Infinity;
    for (const v of this.ctx.vehicles()) {
      const dx = v.phys.pos.x - this.pos.x;
      const dz = v.phys.pos.z - this.pos.z;
      const dy = v.phys.pos.y - this.pos.y;
      const reach = HERO.enterRange + Math.max(v.spec.body[0], v.spec.body[2]) * 0.6;
      const d = Math.hypot(dx, dz);
      if (d < reach && Math.abs(dy) < 3 && d < bestD && v.driver !== 'player') {
        best = v;
        bestD = d;
      }
    }
    return best;
  }

  /** Nearest vehicle she could get into right now (for the prompt). */
  enterCandidate(): Vehicle | null {
    return this.state === 'foot' ? this.nearestVehicle() : null;
  }

  private tryEnter(): void {
    const v = this.nearestVehicle();
    if (!v) return;
    this.vehicle = v;
    this.enterFrom.copy(this.pos);
    this.dancing = false;
    this.setState('entering');
    this.collider.setEnabled(false);
    v.driver = 'player';
  }

  private finishEnter(): void {
    const v = this.vehicle!;
    this.setState('driving');
    this.vel.set(0, 0, 0);
    v.phys.body.wakeUp();
    this.ctx.events.emit('player:enter', { vehicleId: v.id });
  }

  /** Driver-side door, outside the body (right-hand drive: the right side). */
  private doorPoint(v: Vehicle, out: Vector3): Vector3 {
    const p = v.phys;
    const side = v.spec.twoWheeler ? 0.9 : v.spec.body[0] + 0.55;
    return out
      .copy(p.pos)
      .addScaledVector(p.right, side)
      .addScaledVector(p.fwd, v.spec.seat[2])
      .setY(p.pos.y + 0.2);
  }

  private followVehicle(): void {
    const v = this.vehicle;
    if (!v) return;
    const p = v.phys;
    // Sit in the seat (render follows the vehicle's interpolated pose separately).
    _v.set(v.spec.seat[0], v.spec.seat[1], v.spec.seat[2]).applyQuaternion(p.quat).add(p.pos);
    this.pos.set(_v.x, _v.y + this.footOffset - 0.45, _v.z);
    this.facing = Math.atan2(p.fwd.x, p.fwd.z);
    _next.x = this.pos.x;
    _next.y = this.pos.y;
    _next.z = this.pos.z;
    this.body.setNextKinematicTranslation(_next);
  }

  exitVehicle(): void {
    const v = this.vehicle;
    if (!v) return;
    const p = v.phys;
    const speed = p.speed;
    const aloft = (v.spec.mode === 'heli' || v.spec.mode === 'plane') && this.heightOver(p.pos) > HERO.bailHeight;
    // out of the bottom when bailing out: a plane's wings reach past any side door
    const exitPos = aloft ? new Vector3().copy(p.pos).setY(p.pos.y - v.spec.body[1] - this.footOffset - 1.2) : this.findExit(v);
    v.driver = null;
    v.phys.input.throttle = 0;
    v.phys.input.brake = 0;
    v.phys.input.steer = 0;
    v.phys.input.handbrake = speed < DRIVING.diveExitSpeed;
    v.phys.input.boost = false;
    v.lastUsed = performance.now();
    this.vehicle = null;
    this.setState('foot');
    this.teleport(exitPos.x, exitPos.y, exitPos.z);
    this.facing = Math.atan2(p.fwd.x, p.fwd.z);
    const dive = speed > DRIVING.diveExitSpeed && !aloft;
    if (aloft) {
      // bailing out: fall away with most of its speed, free to open the parachute
      this.vel.set(p.vel.x * 0.8, Math.min(p.vel.y, 0), p.vel.z * 0.8);
      this.grounded = false;
      this.sinceGrounded = 1;
    } else if (dive) {
      // Dive and roll: keep some of the car's momentum, kick out sideways.
      this.vel.set(p.vel.x * 0.55, 3.5, p.vel.z * 0.55).addScaledVector(p.right, 4);
      this.startTumble(this.vel, Math.min(1.5, speed / 15));
    } else {
      this.vel.set(0, 0, 0);
    }
    this.ctx.events.emit('player:exit', { vehicleId: v.id, dive });
  }

  private heightOver(at: Vector3): number {
    const ground = this.ctx.physics.groundHeight(at.x, at.z, at.y - 0.5) ?? this.ctx.world.heightAt(at.x, at.z);
    return at.y - Math.max(ground, this.ctx.world.seaLevel ?? -1e9);
  }

  private findExit(v: Vehicle): Vector3 {
    const p = v.phys;
    const world = this.ctx.physics.world;
    const shape = new R.Capsule(HERO.halfHeight, HERO.radius);
    const rot = { x: 0, y: 0, z: 0, w: 1 };
    const candidates: Vector3[] = [];
    const sideDist = v.spec.twoWheeler ? 0.9 : v.spec.body[0] + 0.6;
    for (const side of [1, -1]) {
      candidates.push(
        new Vector3()
          .copy(p.pos)
          .addScaledVector(p.right, side * sideDist)
          .addScaledVector(p.fwd, v.spec.seat[2]),
      );
    }
    candidates.push(new Vector3().copy(p.pos).addScaledVector(p.fwd, -(v.spec.body[2] + 0.8)));
    candidates.push(new Vector3().copy(p.pos).addScaledVector(p.fwd, v.spec.body[2] + 0.8));
    for (const c of candidates) {
      const ground = this.ctx.physics.groundHeight(c.x, c.z, c.y + 2.5) ?? c.y;
      c.y = Math.max(ground, c.y - 1.2) + this.footOffset + 0.05;
      let blocked = false;
      world.intersectionsWithShape(
        { x: c.x, y: c.y, z: c.z },
        rot,
        shape,
        (col) => {
          if (col.parent()?.handle === p.body.handle) return true;
          blocked = true;
          return false;
        },
        R.QueryFilterFlags.EXCLUDE_SENSORS,
        GROUPS.heroQuery,
      );
      if (!blocked) return c;
    }
    // Everything blocked: out through the roof.
    return new Vector3().copy(p.pos).setY(p.pos.y + v.spec.cabinOffset[1] + v.spec.cabin[1] + this.footOffset + 0.4);
  }

  // ---- tumbling ---------------------------------------------------------

  /** Knocked over: switch to a dynamic body, flop about, then get up. */
  startTumble(vel: Vector3, intensity: number): void {
    if (this.state === 'tumble' || this.state === 'driving') return;
    const world = this.ctx.physics.world;
    this.setState('tumble');
    this.dancing = false;
    this.collider.setEnabled(false);
    const b = world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(this.pos.x, this.pos.y, this.pos.z)
        .setLinvel(vel.x, vel.y, vel.z)
        .setAngularDamping(1.5)
        .setLinearDamping(0.3)
        .setCcdEnabled(true),
    );
    world.createCollider(
      R.ColliderDesc.capsule(HERO.halfHeight * 0.8, HERO.radius)
        .setMass(60)
        .setFriction(0.8)
        .setRestitution(0.2)
        .setCollisionGroups(GROUPS.ped),
      b,
    );
    this.tumbleBody = b;
    this.tumbleSpin.set((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 6).multiplyScalar(0.5 + intensity);
    this.ctx.events.emit('player:tumble', { intensity });
  }

  private updateTumble(dt: number): void {
    const b = this.tumbleBody;
    if (!b) {
      this.setState('foot');
      return;
    }
    const lv = b.linvel();
    const sp = Math.hypot(lv.x, lv.y, lv.z);
    this.tumbleSpin.multiplyScalar(Math.max(0, 1 - dt * 1.2));
    this.facing += this.tumbleSpin.y * dt;
    this.vel.set(lv.x, lv.y, lv.z);
    const sea = this.ctx.world.seaLevel;
    const inWater = sea !== null && this.pos.y < sea - 0.4;
    if ((this.stateTime > HERO.tumbleMinTime && sp < 1.2) || this.stateTime > 4 || inWater) {
      const t = b.translation();
      this.ctx.physics.world.removeRigidBody(b);
      this.tumbleBody = null;
      const ground = this.ctx.physics.groundHeight(t.x, t.z, t.y + 1.5) ?? t.y - this.footOffset;
      this.setState(inWater ? 'foot' : 'getup');
      this.teleport(t.x, Math.max(ground, t.y - this.footOffset) + this.footOffset + 0.02, t.z);
      this.vel.set(0, 0, 0);
    }
  }

  /** Take damage; returns true if this hit took her to zero. */
  hurt(amount: number): boolean {
    if (amount <= 0 || this.health <= 0) return false;
    this.health = Math.max(0, this.health - amount);
    this.sinceHurt = 0;
    this.ctx.events.emit('player:hurt', { amount });
    return this.health <= 0;
  }

  /** Place the capsule centre at a point (feet = y - footOffset). */
  teleport(x: number, y: number, z: number): void {
    this.pos.set(x, y, z);
    this.prevPos.copy(this.pos);
    this.renderPos.copy(this.pos);
    this.body.setTranslation({ x, y, z }, true);
    this.body.setNextKinematicTranslation({ x, y, z });
    this.airPeakVy = 0;
  }

  /** Teleport by feet position (debug and respawn). */
  placeFeet(x: number, y: number, z: number): void {
    if (this.vehicle) this.exitVehicle();
    this.closeChute();
    if (this.tumbleBody) {
      this.ctx.physics.world.removeRigidBody(this.tumbleBody);
      this.tumbleBody = null;
    }
    this.setState('foot');
    this.vel.set(0, 0, 0);
    this.teleport(x, y + this.footOffset + 0.05, z);
  }

  get swimming(): boolean {
    const sea = this.ctx.world.seaLevel;
    return sea !== null && this.pos.y - this.footOffset < sea - WORLD.swimDepth;
  }
}
