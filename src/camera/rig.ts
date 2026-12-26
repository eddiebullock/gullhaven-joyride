// Third-person camera: chase cam for vehicles, lazy orbit on foot, a slow
// flight for the title screen. Never enters walls; shakes on impacts; widens
// its field of view with speed.

import { PerspectiveCamera, Vector3 } from 'three';
import { CAMERA } from '../config/tuning';
import { GROUPS, type Physics } from '../core/physics';

export type CamMode = 'foot' | 'car' | 'title' | 'photo';

export interface CarTarget {
  pos: Vector3;
  fwd: Vector3;
  vel: Vector3;
  speed: number;
  forwardSpeed: number;
  boosting: boolean;
  size: number;
  lookBack: boolean;
}

export interface FootTarget {
  pos: Vector3;
  facing: number;
  moving: boolean;
  speed: number;
  /** Under a parachute: pull back and look up at the canopy too. */
  gliding?: boolean;
}

const _target = new Vector3();
const _desired = new Vector3();
const _dir = new Vector3();
const _look = new Vector3();

function angleLerp(a: number, b: number, t: number): number {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * t;
}

export class CameraRig {
  readonly camera: PerspectiveCamera;
  mode: CamMode = 'title';
  /** Look direction yaw: the camera looks along (sin yaw, 0, cos yaw). */
  yaw = 0;
  pitch: number = CAMERA.foot.pitch;
  private carYaw = 0;
  private distance: number = CAMERA.car.distance;
  /** 0 to 1: how far the foot camera has pulled back for a parachute. */
  private glide = 0;
  private height: number = CAMERA.car.height;
  private manualTime = 99;
  private trauma = 0;
  private fov: number = CAMERA.fov;
  private smoothPos = new Vector3();
  private initialised = false;
  private titleT = 0;
  private zoom = 1;
  /** Fixed pose for screenshots and photo mode. */
  override: { pos: [number, number, number]; look: [number, number, number]; fov?: number } | null = null;

  /** Apply the fixed override pose. Returns false if none is set. */
  updateOverride(dt: number): boolean {
    const o = this.override;
    if (!o) return false;
    this.camera.position.set(o.pos[0], o.pos[1], o.pos[2]);
    this.camera.lookAt(o.look[0], o.look[1], o.look[2]);
    this.setFov(dt, o.fov ?? CAMERA.fov);
    this.initialised = false;
    return true;
  }

  /** Title flight path, set by the world. */
  titlePath: { center: Vector3; radius: number; height: number } = { center: new Vector3(), radius: 120, height: 70 };

  constructor(private physics: Physics, aspect: number) {
    this.camera = new PerspectiveCamera(CAMERA.fov, aspect, CAMERA.near, CAMERA.far);
  }

  shake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** Mouse or right stick look input, in radians. */
  look(dx: number, dy: number, zoom: number): void {
    if (dx !== 0 || dy !== 0) {
      this.yaw -= dx;
      this.pitch = Math.min(1.1, Math.max(-0.35, this.pitch + dy));
      this.manualTime = 0;
    }
    if (zoom !== 0) this.zoom = Math.min(1.8, Math.max(0.6, this.zoom + zoom * 0.08));
  }

  /** Snap behind a target immediately (after teleports or mode changes). */
  snapBehind(yaw: number): void {
    this.yaw = yaw;
    this.carYaw = yaw;
    this.initialised = false;
  }

  updateCar(dt: number, t: CarTarget): void {
    const c = CAMERA.car;
    if (this.mode !== 'car') {
      this.mode = 'car';
      this.carYaw = this.yaw;
    }
    const heading = Math.atan2(t.fwd.x, t.fwd.z);
    let desiredYaw = heading;
    if (t.speed > 3 && t.forwardSpeed > -2) {
      const velYaw = Math.atan2(t.vel.x, t.vel.z);
      desiredYaw = angleLerp(heading, velYaw, c.velocityBlend * Math.min(1, t.speed / 12));
    }
    const follow = c.yawFollow * (0.5 + Math.min(1, t.speed / 20) * 0.8);
    this.carYaw = angleLerp(this.carYaw, desiredYaw, 1 - Math.exp(-follow * dt));
    if (this.manualTime < 1.5) {
      // Mouse look temporarily overrides the chase angle
      this.manualTime += dt;
    } else {
      this.yaw = this.carYaw;
    }
    const yaw = (this.manualTime < 1.5 ? this.yaw : this.carYaw) + (t.lookBack ? Math.PI : 0);
    const sizeScale = 0.75 + t.size * 0.12;
    const targetDist = (c.distance + Math.min(t.speed, 45) * c.distancePerSpeed) * sizeScale * this.zoom;
    this.distance += (targetDist - this.distance) * Math.min(1, dt * 3);
    const targetH = c.height * sizeScale * this.zoom;
    this.height += (targetH - this.height) * Math.min(1, dt * c.heightFollow);

    _target.copy(t.pos).y += c.lookHeight * sizeScale;
    _dir.set(Math.sin(yaw), 0, Math.cos(yaw));
    _desired.copy(_target).addScaledVector(_dir, -this.distance).y += this.height - c.lookHeight;
    if (!this.initialised) {
      this.smoothPos.copy(_desired);
      this.initialised = true;
    }
    this.smoothPos.lerp(_desired, 1 - Math.exp(-14 * dt));
    _look.copy(_target).addScaledVector(_dir, c.lookAhead);
    const speedF = Math.min(1, t.speed / 40);
    this.applyCamera(dt, _target, this.smoothPos, _look, CAMERA.fov + CAMERA.fovSpeedBonus * speedF * speedF + (t.boosting ? CAMERA.fovBoostBonus : 0));
  }

  updateFoot(dt: number, t: FootTarget): void {
    const f = CAMERA.foot;
    if (this.mode !== 'foot') {
      this.mode = 'foot';
      this.pitch = f.pitch;
    }
    this.manualTime += dt;
    if (t.moving && this.manualTime > f.autoFollowDelay) {
      // Lazily swing behind her when she runs somewhere.
      const rate = f.autoFollowRate * Math.min(1, t.speed / 7);
      this.yaw = angleLerp(this.yaw, t.facing, 1 - Math.exp(-rate * dt));
      // under a parachute, look down at the ground she is coming in to
      this.pitch += (f.pitch + this.glide * 0.42 - this.pitch) * Math.min(1, dt * 0.8);
    }
    this.glide += ((t.gliding ? 1 : 0) - this.glide) * Math.min(1, dt * 1.5);
    _target.copy(t.pos).y += f.lookHeight - 0.85 + this.glide * 1.6;
    const cp = Math.cos(this.pitch);
    _dir.set(Math.sin(this.yaw) * cp, -Math.sin(this.pitch), Math.cos(this.yaw) * cp);
    const dist = (f.distance + this.glide * 5.5) * this.zoom;
    _desired.copy(_target).addScaledVector(_dir, -dist);
    if (!this.initialised) {
      this.smoothPos.copy(_desired);
      this.initialised = true;
    }
    this.smoothPos.lerp(_desired, 1 - Math.exp(-18 * dt));
    _look.copy(_target);
    this.applyCamera(dt, _target, this.smoothPos, _look, CAMERA.fov - 2);
  }

  updateTitle(dt: number): void {
    this.mode = 'title';
    this.titleT += dt * 0.035;
    const p = this.titlePath;
    const a = this.titleT;
    _desired.set(
      p.center.x + Math.cos(a) * p.radius,
      p.center.y + p.height + Math.sin(a * 2.1) * 8,
      p.center.z + Math.sin(a) * p.radius,
    );
    _look.set(p.center.x + Math.cos(a + 1.4) * p.radius * 0.35, p.center.y + 4, p.center.z + Math.sin(a + 1.4) * p.radius * 0.35);
    this.camera.position.copy(_desired);
    this.camera.lookAt(_look);
    this.setFov(dt, CAMERA.fov - 6);
    this.initialised = false;
    const d = _look.sub(_desired);
    this.yaw = Math.atan2(d.x, d.z);
  }

  /** Keep the camera out of walls, add shake, set FOV. */
  private applyCamera(dt: number, target: Vector3, pos: Vector3, look: Vector3, fov: number): void {
    _dir.subVectors(pos, target);
    const len = _dir.length();
    if (len > 0.01) {
      _dir.divideScalar(len);
      const hit = this.physics.rayDistance(target.x, target.y, target.z, _dir.x, _dir.y, _dir.z, len, GROUPS.cameraRay);
      if (hit >= 0) {
        const d = Math.max(0.6, hit - CAMERA.collisionPadding);
        pos.copy(target).addScaledVector(_dir, d);
      }
    }
    // Never below the ground under the camera
    const ground = this.physics.groundHeight(pos.x, pos.z, pos.y + 2, GROUPS.cameraRay);
    if (ground !== null && pos.y < ground + 0.5) pos.y = ground + 0.5;

    this.camera.position.copy(pos);
    this.camera.lookAt(look);
    if (this.trauma > 0) {
      const s = this.trauma * this.trauma;
      const t = performance.now() * 0.001;
      this.camera.rotateX(Math.sin(t * 37.1) * 0.035 * s);
      this.camera.rotateY(Math.sin(t * 29.7 + 1.3) * 0.035 * s);
      this.camera.rotateZ(Math.sin(t * 23.3 + 2.1) * 0.05 * s);
      this.trauma = Math.max(0, this.trauma - CAMERA.shakeDecay * dt);
    }
    this.setFov(dt, fov);
  }

  private setFov(dt: number, fov: number): void {
    this.fov += (fov - this.fov) * Math.min(1, dt * 3);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
