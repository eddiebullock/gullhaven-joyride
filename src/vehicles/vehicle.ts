// A vehicle in the world: physics body, model, interpolation and damage.

import { BufferGeometry, Group, Mesh, Quaternion, Vector3 } from 'three';
import type { VehicleKind, VehicleSpec } from '../config/tuning';
import { VEHICLES } from '../config/tuning';
import { RAPIER, type Physics } from '../core/physics';
import { vehicleMaterial, type GlowUniform } from '../world/materials';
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

let nextId = 1;
const _v = new Vector3();

export class Vehicle {
  readonly id = nextId++;
  readonly spec: VehicleSpec;
  readonly phys: VehiclePhysics;
  readonly root = new Group();
  readonly bodyMesh: Mesh;
  readonly wheelMeshes: Mesh[] = [];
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
    const wg = wheelGeo(this.spec);
    for (let i = 0; i < 4; i++) {
      const m = new Mesh(wg, mat);
      m.castShadow = true;
      this.wheelMeshes.push(m);
      this.root.add(m);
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
    const s = this.spec;
    for (let i = 0; i < 4; i++) {
      const w = this.phys.wheels[i]!;
      const m = this.wheelMeshes[i]!;
      if (s.twoWheeler) {
        // scooter: one visible wheel per axle, centred
        if (!w.left) {
          m.visible = false;
          continue;
        }
        m.position.set(0, w.local.y - w.suspLen, w.local.z);
      } else {
        const side = w.left ? 1 : -1;
        m.position.set(w.local.x - side * s.wheelWidth * 0.1, w.local.y - w.suspLen, w.local.z);
      }
      m.rotation.set(w.spin, w.front ? -this.phys.steerAngle : 0, 0, 'YXZ');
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
    this.bodyMesh.geometry.dispose();
    (this.bodyMesh.material as { dispose(): void }).dispose();
    this.root.removeFromParent();
  }
}

/** Collider handle to vehicle, for impact and hit lookups. */
export const vehicleColliders = new Map<number, Vehicle>();
