// A vehicle in the world: physics body, model, interpolation and damage.

import { BufferGeometry, Euler, Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import type { VehicleKind, VehicleSpec } from '../config/tuning';
import { VEHICLES } from '../config/tuning';
import { RAPIER, type Physics } from '../core/physics';
import { vehicleMaterial, worldMaterial, type GlowUniform } from '../world/materials';
import { buildVehicleBody, buildWheel } from './models';
import { VehiclePhysics } from './physics';

export type DriverKind = 'player' | 'ai' | null;

const wheelCache = new Map<string, BufferGeometry>();
function wheelGeo(spec: VehicleSpec): BufferGeometry {
  const key = `${spec.wheelRadius}-${spec.wheelWidth}`;
  let g = wheelCache.get(key);
  if (!g) {
    g = buildWheel(spec.wheelRadius, spec.wheelWidth);
    wheelCache.set(key, g);
  }
  return g;
}

/**
 * Every wheel in the world shares a few instanced meshes (one per wheel
 * size), so a car costs one draw call for its body and nothing for wheels.
 */
class WheelPool {
  readonly root = new Group();
  private pools = new Map<string, { mesh: InstancedMesh; free: number[] }>();
  private static readonly CAP = 160;
  private zero = new Matrix4().makeScale(0, 0, 0);

  alloc(spec: VehicleSpec): { mesh: InstancedMesh; index: number } {
    const key = `${spec.wheelRadius}-${spec.wheelWidth}`;
    let p = this.pools.get(key);
    if (!p) {
      const mesh = new InstancedMesh(wheelGeo(spec), worldMaterial(), WheelPool.CAP);
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      for (let i = 0; i < WheelPool.CAP; i++) mesh.setMatrixAt(i, this.zero);
      p = { mesh, free: [...Array(WheelPool.CAP).keys()].reverse() };
      this.pools.set(key, p);
      this.root.add(mesh);
    }
    const index = p.free.pop();
    if (index === undefined) throw new Error('wheel pool full');
    return { mesh: p.mesh, index };
  }

  release(mesh: InstancedMesh, index: number): void {
    for (const p of this.pools.values()) {
      if (p.mesh !== mesh) continue;
      mesh.setMatrixAt(index, this.zero);
      mesh.instanceMatrix.needsUpdate = true;
      p.free.push(index);
    }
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
  private wheelSlots: { mesh: InstancedMesh; index: number }[] = [];
  readonly lights: GlowUniform = { value: 0 };
  /** Who is driving. */
  driver: DriverKind = null;
  headlightsOn = false;
  /** 0 pristine .. 1 battered (cosmetic only). */
  damage = 0;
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
  ) {
    this.spec = VEHICLES[kind];
    this.color = color ?? this.spec.color;
    this.phys = new VehiclePhysics(RAPIER, physics.world, this.spec, x, y, z, yaw);
    this.phys.place(x, y + this.phys.rideHeight(), z, yaw);
    for (const c of this.phys.colliders) vehicleColliders.set(c.handle, this);

    const mat = vehicleMaterial(this.lights);
    this.bodyMesh = new Mesh(buildVehicleBody(this.spec, this.color), mat);
    this.bodyMesh.castShadow = true;
    this.bodyMesh.receiveShadow = true;
    this.root.add(this.bodyMesh);
    for (let i = 0; i < 4; i++) this.wheelSlots.push(wheelPool.alloc(this.spec));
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
    this.prevPos.copy(this.currPos);
    this.prevQuat.copy(this.currQuat);
    this.phys.step(dt);
  }

  afterStep(): void {
    this.phys.readState();
    this.currPos.copy(this.phys.pos);
    this.currQuat.copy(this.phys.quat);
  }

  render(alpha: number): void {
    this.renderPos.lerpVectors(this.prevPos, this.currPos, alpha);
    this.renderQuat.slerpQuaternions(this.prevQuat, this.currQuat, alpha);
    this.root.position.copy(this.renderPos);
    this.root.quaternion.copy(this.renderQuat);
    this.root.updateMatrix();
    const s = this.spec;
    for (let i = 0; i < 4; i++) {
      const w = this.phys.wheels[i]!;
      const slot = this.wheelSlots[i]!;
      if (s.twoWheeler && !w.left) {
        // scooter: one visible wheel per axle, centred
        slot.mesh.setMatrixAt(slot.index, _wm.makeScale(0, 0, 0));
        slot.mesh.instanceMatrix.needsUpdate = true;
        continue;
      }
      if (s.twoWheeler) _wp.set(0, w.local.y - w.suspLen, w.local.z);
      else {
        const side = w.left ? 1 : -1;
        _wp.set(w.local.x - side * s.wheelWidth * 0.1, w.local.y - w.suspLen, w.local.z);
      }
      _wq.setFromEuler(_we.set(w.spin, w.front ? -this.phys.steerAngle : 0, 0, 'YXZ'));
      _wm.compose(_wp, _wq, _ws).premultiply(this.root.matrix);
      slot.mesh.setMatrixAt(slot.index, _wm);
      slot.mesh.instanceMatrix.needsUpdate = true;
    }
    this.lights.value = this.headlightsOn ? 1 : 0;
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

  dispose(physics: Physics): void {
    for (const c of this.phys.colliders) vehicleColliders.delete(c.handle);
    physics.world.removeRigidBody(this.phys.body);
    for (const w of this.wheelSlots) wheelPool.release(w.mesh, w.index);
    this.wheelSlots = [];
    this.bodyMesh.geometry.dispose();
    (this.bodyMesh.material as { dispose(): void }).dispose();
    this.root.removeFromParent();
  }
}

/** Collider handle to vehicle, for impact and hit lookups. */
export const vehicleColliders = new Map<number, Vehicle>();
