// A vehicle in the world: physics body, model, interpolation and damage.

import { BufferGeometry, Euler, Frustum, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Sphere, Vector2, Vector3, type Camera } from 'three';
import type { VehicleKind, VehicleSpec } from '../config/tuning';
import { VEHICLES } from '../config/tuning';
import { zoomOf } from '../core/lod';
import { RAPIER, type Physics } from '../core/physics';
import { vehicleMaterial, worldMaterial, type GlowUniform } from '../world/materials';
import { buildPropeller, buildRotor, buildTailRotor, buildVehicleBody, buildWheel, buildWheelFar } from './models';
import { VehiclePhysics } from './physics';

export type DriverKind = 'player' | 'ai' | null;

/** Wheels further than this from the camera use the cheap shape. */
const WHEEL_DETAIL = 40;
/** Generous sphere round a wheel for the view test. */
const WHEEL_CULL_R = 1.5;

interface WheelSet {
  near: InstancedMesh;
  far: InstancedMesh;
  /** Where every wheel really is, slot by slot; zero scale means hidden. */
  local: Float32Array;
  free: number[];
  live: Uint8Array;
  /** One past the highest slot in use. */
  top: number;
}

export interface WheelSlot {
  set: WheelSet;
  index: number;
}

/**
 * Every wheel in the world shares a few instanced meshes (one per wheel
 * size), so a car costs one draw call for its body and nothing for wheels.
 * Cars write their wheels into slots; once a frame, after the camera has
 * moved, flush() packs the wheels in view into the meshes, full detail near
 * the camera and a cheap shape further out. Wheels cost more triangles than
 * the bodies they carry (four times 132), and the pool used to draw every
 * one of them in the town, behind the camera too.
 */
class WheelPool {
  readonly root = new Group();
  private sets = new Map<string, WheelSet>();
  private static readonly CAP = 160;
  private frustum = new Frustum();
  private pv = new Matrix4();
  private sphere = new Sphere(new Vector3(), WHEEL_CULL_R);
  private shadows = true;
  /** Wheels drawn last frame, and how many of those were the cheap shape (tests and the debug overlay). */
  drawn = 0;
  drawnFar = 0;

  alloc(spec: VehicleSpec): WheelSlot {
    const key = `${spec.wheelRadius}-${spec.wheelWidth}`;
    let set = this.sets.get(key);
    if (!set) {
      const make = (geo: BufferGeometry) => {
        const m = new InstancedMesh(geo, worldMaterial(), WheelPool.CAP);
        m.castShadow = this.shadows;
        m.frustumCulled = false; // flush() does the culling, wheel by wheel
        m.count = 0;
        m.visible = false;
        this.root.add(m);
        return m;
      };
      set = {
        near: make(buildWheel(spec.wheelRadius, spec.wheelWidth)),
        far: make(buildWheelFar(spec.wheelRadius, spec.wheelWidth)),
        local: new Float32Array(WheelPool.CAP * 16),
        free: [...Array(WheelPool.CAP).keys()].reverse(),
        live: new Uint8Array(WheelPool.CAP),
        top: 0,
      };
      this.sets.set(key, set);
    }
    // lowest free slot first, so the packing loop stays short
    let best = -1;
    for (let i = 0; i < set.free.length; i++) if (best < 0 || set.free[i]! < set.free[best]!) best = i;
    if (best < 0) throw new Error('wheel pool full');
    const index = set.free[best]!;
    set.free[best] = set.free[set.free.length - 1]!;
    set.free.pop();
    set.live[index] = 1;
    set.local.fill(0, index * 16, index * 16 + 16);
    set.top = Math.max(set.top, index + 1);
    return { set, index };
  }

  write(slot: WheelSlot, m: Matrix4): void {
    m.toArray(slot.set.local, slot.index * 16);
  }

  hide(slot: WheelSlot): void {
    slot.set.local.fill(0, slot.index * 16, slot.index * 16 + 16);
  }

  release(slot: WheelSlot): void {
    const s = slot.set;
    this.hide(slot);
    s.free.push(slot.index);
    s.live[slot.index] = 0;
    while (s.top > 0 && !s.live[s.top - 1]) s.top--;
  }

  setShadows(on: boolean): void {
    this.shadows = on;
    for (const s of this.sets.values()) s.near.castShadow = s.far.castShadow = on;
  }

  /** Once a frame, after the camera has moved and before drawing. */
  flush(camera: Camera): void {
    camera.updateMatrixWorld();
    this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pv);
    const e = camera.matrixWorld.elements;
    const cx = e[12]!;
    const cy = e[13]!;
    const cz = e[14]!;
    const near2 = (WHEEL_DETAIL * zoomOf(camera)) ** 2;
    const c = this.sphere.center;
    let drawn = 0;
    let far = 0;
    for (const s of this.sets.values()) {
      const L = s.local;
      const na = s.near.instanceMatrix.array as Float32Array;
      const fa = s.far.instanceMatrix.array as Float32Array;
      let nn = 0;
      let nf = 0;
      for (let i = 0; i < s.top; i++) {
        const o = i * 16;
        // hidden (zero scale): the first column has no length
        if (!s.live[i] || (L[o] === 0 && L[o + 1] === 0 && L[o + 2] === 0)) continue;
        c.set(L[o + 12]!, L[o + 13]!, L[o + 14]!);
        if (!this.frustum.intersectsSphere(this.sphere)) continue;
        const dx = c.x - cx;
        const dy = c.y - cy;
        const dz = c.z - cz;
        if (dx * dx + dy * dy + dz * dz < near2) na.set(L.subarray(o, o + 16), nn++ * 16);
        else fa.set(L.subarray(o, o + 16), nf++ * 16);
      }
      for (const [m, n] of [[s.near, nn], [s.far, nf]] as const) {
        m.count = n;
        m.visible = n > 0;
        if (n > 0) {
          m.instanceMatrix.clearUpdateRanges();
          m.instanceMatrix.addUpdateRange(0, n * 16);
          m.instanceMatrix.needsUpdate = true;
        }
      }
      drawn += nn + nf;
      far += nf;
    }
    this.drawn = drawn;
    this.drawnFar = far;
  }
}

export const wheelPool = new WheelPool();

let nextId = 1;
const _v = new Vector3();
const _wm = new Matrix4();
const _wq = new Quaternion();
const _we = new Euler();
const _ws = new Vector3(1, 1, 1);
const _wp = new Vector3();

export class Vehicle {
  readonly id = nextId++;
  readonly spec: VehicleSpec;
  readonly phys: VehiclePhysics;
  readonly root = new Group();
  readonly bodyMesh: Mesh;
  private wheelSlots: WheelSlot[] = [];
  /** A helicopter's rotors or a plane's propeller: they spin (everything else is one mesh). */
  private spinners: { mesh: Mesh; axis: 'x' | 'y' | 'z'; rate: number }[] = [];
  /** Too far from the camera to be worth a draw call: body, rotors and wheels hidden. */
  culled = false;
  readonly lights: GlowUniform = { value: 0 };
  /** Beacon phases (blue, red) for police light bars. */
  readonly flash = { value: new Vector2() };
  /** Who is driving. */
  driver: DriverKind = null;
  headlightsOn = false;
  /** Beacons flashing. */
  siren = false;
  /** 0 pristine .. 1 battered (cosmetic only). */
  damage = 0;
  /** Hit points; at zero it catches fire, then explodes. */
  health = 100;
  /** Seconds it has been burning (0 = not on fire). */
  burning = 0;
  /** Burnt out: cannot be driven. */
  wrecked = false;
  /** Her own car, bought at Gullhaven Motors. */
  owned = false;
  /** What is left of every knock (armour plating on her own cars). */
  armour = 1;
  /** False while parked in a pool, out of the world. */
  active = true;
  private envBase = 1;
  color: number;
  /** Set when the hero last left it, for despawn decisions. */
  lastUsed = 0;

  private prevPos = new Vector3();
  private currPos = new Vector3();
  private prevQuat = new Quaternion();
  private currQuat = new Quaternion();
  /** Interpolated render pose. */
  readonly renderPos = new Vector3();
  readonly renderQuat = new Quaternion();

  constructor(
    physics: Physics,
    kind: VehicleKind,
    x: number,
    y: number,
    z: number,
    yaw: number,
    color?: number,
    /** Her own car's tuned handling (a copy, so upgrades can change it in place). */
    spec?: VehicleSpec,
  ) {
    this.spec = spec ?? VEHICLES[kind];
    this.color = color ?? this.spec.color;
    this.phys = new VehiclePhysics(RAPIER, physics.world, this.spec, x, y, z, yaw);
    this.phys.place(x, y + this.phys.rideHeight(), z, yaw);
    for (const c of this.phys.colliders) vehicleColliders.set(c.handle, this);

    const mat = vehicleMaterial(this.lights, this.flash);
    this.envBase = mat.envMapIntensity;
    this.bodyMesh = new Mesh(buildVehicleBody(this.spec, this.color), mat);
    this.bodyMesh.castShadow = true;
    this.bodyMesh.receiveShadow = true;
    this.root.add(this.bodyMesh);
    for (let i = 0; i < this.phys.wheels.length; i++) this.wheelSlots.push(wheelPool.alloc(this.spec));
    if (this.spec.mode === 'heli') {
      const s = this.spec;
      const main = new Mesh(buildRotor(5), worldMaterial());
      main.position.set(0, s.bodyY + s.body[1] * 1.35 + 0.22, 0);
      const tail = new Mesh(buildTailRotor(0.7), worldMaterial());
      tail.position.set(0.24, s.cabinOffset[1] + 0.5, s.cabinOffset[2] - s.cabin[2] + 0.1);
      main.castShadow = true;
      this.root.add(main, tail);
      this.spinners.push({ mesh: main, axis: 'y', rate: 1 }, { mesh: tail, axis: 'x', rate: 2.3 });
    } else if (this.spec.mode === 'plane') {
      const prop = new Mesh(buildPropeller(1.05), worldMaterial());
      prop.position.set(0, 0.05, this.spec.body[2] + 0.08);
      this.root.add(prop);
      this.spinners.push({ mesh: prop, axis: 'z', rate: 1 });
    }
    this.snapInterpolation();
  }

  get kind(): VehicleKind {
    return this.spec.kind;
  }

  /** Copy the current body pose into both interpolation slots (after teleports). */
  snapInterpolation(): void {
    this.phys.readState();
    this.currPos.copy(this.phys.pos);
    this.currQuat.copy(this.phys.quat);
    this.prevPos.copy(this.currPos);
    this.prevQuat.copy(this.currQuat);
    this.renderPos.copy(this.currPos);
    this.renderQuat.copy(this.currQuat);
  }

  beforeStep(dt: number): void {
    if (!this.active) return;
    if (this.wrecked || this.burning > 0) {
      const i = this.phys.input;
      i.throttle = 0;
      i.boost = false;
      if (this.wrecked) {
        i.brake = 0;
        i.handbrake = true;
      }
    }
    this.prevPos.copy(this.currPos);
    this.prevQuat.copy(this.currQuat);
    this.phys.occupied = this.driver === 'player';
    this.phys.dead = this.wrecked || this.burning > 0;
    this.phys.step(dt);
  }

  /** A boat, a helicopter or the plane (no wheels on the road code, no roads). */
  get craft(): boolean {
    return (this.spec.mode ?? 'car') !== 'car';
  }

  afterStep(): void {
    if (!this.active) return;
    this.phys.readState();
    this.currPos.copy(this.phys.pos);
    this.currQuat.copy(this.phys.quat);
  }

  render(alpha: number): void {
    if (!this.active) return;
    this.renderPos.lerpVectors(this.prevPos, this.currPos, alpha);
    this.renderQuat.slerpQuaternions(this.prevQuat, this.currQuat, alpha);
    this.root.position.copy(this.renderPos);
    this.root.quaternion.copy(this.renderQuat);
    this.root.updateMatrix();
    const s = this.spec;
    if (this.culled) {
      for (const slot of this.wheelSlots) wheelPool.hide(slot);
      return;
    }
    for (const sp of this.spinners) sp.mesh.rotation[sp.axis] = this.phys.rotorAngle * sp.rate;
    for (let i = 0; i < this.wheelSlots.length; i++) {
      const w = this.phys.wheels[i]!;
      const slot = this.wheelSlots[i]!;
      if (s.twoWheeler && !w.left) {
        // scooter: one visible wheel per axle, centred
        wheelPool.hide(slot);
        continue;
      }
      if (s.twoWheeler) _wp.set(0, w.local.y - w.suspLen, w.local.z);
      else {
        const side = w.left ? 1 : -1;
        _wp.set(w.local.x - side * s.wheelWidth * 0.1, w.local.y - w.suspLen, w.local.z);
      }
      _wq.setFromEuler(_we.set(w.spin, w.front ? -this.phys.steerAngle : 0, 0, 'YXZ'));
      _wm.compose(_wp, _wq, _ws).premultiply(this.root.matrix);
      wheelPool.write(slot, _wm);
    }
    this.lights.value = this.headlightsOn && !this.wrecked ? 1 : 0;
    if (this.siren) {
      const t = performance.now() / 1000;
      const a = Math.sin(t * 13) > 0 ? 1 : 0;
      this.flash.value.set(a, 1 - a);
    } else this.flash.value.set(0, 0);
  }

  /** Take it out of the world (pooled) or put it back. */
  setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    this.phys.body.setEnabled(on);
    this.root.visible = on;
    if (!on) {
      for (const w of this.wheelSlots) wheelPool.hide(w);
      this.driver = null;
      this.siren = false;
    }
  }

  /** Burnt out: charred paint, no lights, no engine. */
  wreck(): void {
    this.wrecked = true;
    this.burning = 0;
    this.health = 0;
    this.siren = false;
    this.headlightsOn = false;
    const m = this.bodyMesh.material as MeshStandardMaterial;
    m.color.setRGB(0.07, 0.065, 0.06);
    m.envMapIntensity = 0.2;
  }

  /** As new (when a pooled car comes back into service). */
  repair(): void {
    this.wrecked = false;
    this.burning = 0;
    this.health = 100;
    this.damage = 0;
    const m = this.bodyMesh.material as MeshStandardMaterial;
    m.color.setScalar(1);
    m.envMapIntensity = this.envBase;
  }

  /** Apply damage; returns true if this hit set it on fire. */
  hurt(amount: number): boolean {
    if (this.wrecked || this.burning > 0 || amount <= 0) return false;
    amount *= this.armour;
    this.health -= amount;
    this.damage = Math.min(1, this.damage + amount / 150);
    if (this.health <= 0) {
      this.health = 0;
      this.burning = 0.001;
      return true;
    }
    return false;
  }

  /** Teleport and clear motion. */
  place(x: number, y: number, z: number, yaw: number): void {
    this.phys.place(x, y + this.phys.rideHeight(), z, yaw);
    this.snapInterpolation();
  }

  /** Forward direction on the ground plane. */
  heading(out = _v): Vector3 {
    return out.set(this.phys.fwd.x, 0, this.phys.fwd.z).normalize();
  }

  get speed(): number {
    return this.phys.speed;
  }

  /** Draw it or not; the physics carries on either way. */
  setCulled(culled: boolean): void {
    if (culled === this.culled) return;
    this.culled = culled;
    this.bodyMesh.visible = !culled;
    for (const sp of this.spinners) sp.mesh.visible = !culled;
  }

  dispose(physics: Physics): void {
    for (const c of this.phys.colliders) vehicleColliders.delete(c.handle);
    physics.world.removeRigidBody(this.phys.body);
    for (const w of this.wheelSlots) wheelPool.release(w);
    this.wheelSlots = [];
    this.bodyMesh.geometry.dispose();
    (this.bodyMesh.material as { dispose(): void }).dispose();
    for (const sp of this.spinners) sp.mesh.geometry.dispose();
    this.root.removeFromParent();
  }
}

/** Collider handle to vehicle, for impact and hit lookups. */
export const vehicleColliders = new Map<number, Vehicle>();
