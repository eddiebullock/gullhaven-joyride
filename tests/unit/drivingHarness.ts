// Headless physics rig for driving-feel tests.

import RAPIER from '@dimforge/rapier3d-compat';
import { SIM, VEHICLES, type VehicleKind, type VehicleSpec } from '../../src/config/tuning';
import { GROUPS } from '../../src/core/physics';
import { VehiclePhysics } from '../../src/vehicles/physics';

let inited = false;
export async function init(): Promise<void> {
  if (inited) return;
  const warn = console.warn;
  console.warn = () => {};
  await RAPIER.init();
  console.warn = warn;
  inited = true;
}

export interface Rig {
  world: RAPIER.World;
  car: VehiclePhysics;
  step(n?: number): void;
  wall(x: number, z: number, hx: number, hz: number, h?: number): void;
  kerb(x: number, z: number, hx: number, hz: number, h: number, yaw?: number): void;
  ramp(x: number, z: number, width: number, length: number, height: number): void;
}

export function makeRig(kind: VehicleKind, x = 0, z = 0, yaw = 0, tuned?: VehicleSpec): Rig {
  const world = new RAPIER.World({ x: 0, y: -SIM.gravity, z: 0 });
  world.timestep = 1 / SIM.hz;
  world.numSolverIterations = 4;
  const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(2000, 1, 2000).setTranslation(0, -1, 0).setCollisionGroups(GROUPS.static).setFriction(0.9),
    ground,
  );
  const spec = tuned ?? VEHICLES[kind];
  const car = new VehiclePhysics(RAPIER, world, spec, x, 0, z, yaw);
  car.place(x, car.rideHeight() + 0.05, z, yaw);
  const rig: Rig = {
    world,
    car,
    step(n = 1) {
      for (let i = 0; i < n; i++) {
        car.step(1 / SIM.hz);
        world.step();
      }
      car.readState();
    },
    wall(wx, wz, hx, hz, h = 2) {
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(hx, h, hz).setTranslation(wx, h, wz).setCollisionGroups(GROUPS.static),
        ground,
      );
    },
    kerb(kx, kz, hx, hz, h, yaw = 0) {
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(hx, h / 2, hz)
          .setTranslation(kx, h / 2, kz)
          .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
          .setCollisionGroups(GROUPS.static),
        ground,
      );
    },
    ramp(rx, rz, width, length, height) {
      // Wedge rising toward +z, built as a rotated thin box.
      const angle = Math.atan2(height, length);
      const half = Math.hypot(length, height) / 2;
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(width / 2, 0.25, half)
          .setTranslation(rx, height / 2 - 0.25 * Math.cos(angle), rz)
          .setRotation({ x: -Math.sin(angle / 2), y: 0, z: 0, w: Math.cos(angle / 2) })
          .setCollisionGroups(GROUPS.static),
        ground,
      );
    },
  };
  rig.step(30); // settle
  return rig;
}

export const MPH = 0.44704;
