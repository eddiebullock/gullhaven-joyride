// Flat proving ground for handling work: ramps, kerbs, walls and a slope.
// Load with ?level=test.

import { Group, Mesh } from 'three';
import { PALETTE } from '../config/palette';
import { GROUPS, RAPIER, type Physics } from '../core/physics';
import type { Pose, VehicleSpawn, WorldLike } from '../core/types';
import { GeoBuilder } from './geo';
import { worldMaterial } from './materials';

export class TestGround implements WorldLike {
  readonly name = 'test';
  readonly root = new Group();
  readonly spawn: Pose = { x: 0, y: 0, z: -6, yaw: 0 };
  readonly vehicleSpawns: VehicleSpawn[] = [];
  readonly bounds = { minX: -300, maxX: 300, minZ: -300, maxZ: 300 };
  readonly seaLevel = null;
  readonly landmarks: Record<string, Pose> = {
    start: { x: 0, y: 0, z: 0, yaw: 0 },
    ramp: { x: 0, y: 0, z: 40, yaw: 0 },
    kerbs: { x: -60, y: 0, z: 0, yaw: 0 },
  };

  constructor(physics: Physics) {
    const g = new GeoBuilder();
    const body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const add = (desc: RAPIER.ColliderDesc) => physics.world.createCollider(desc.setCollisionGroups(GROUPS.static), body);

    // Ground with a checker of tiles so speed is readable
    add(RAPIER.ColliderDesc.cuboid(300, 1, 300).setTranslation(0, -1, 0).setFriction(0.9));
    for (let x = -300; x < 300; x += 20) {
      for (let z = -300; z < 300; z += 20) {
        const odd = ((x + z) / 20) % 2 === 0;
        g.box(x + 10, -0.05, z + 10, 20, 0.1, 20, odd ? PALETTE.asphalt : PALETTE.asphaltLight, { skipBottom: true });
      }
    }
    // Ramps rising toward +z
    const rampAt = (x: number, z: number, w: number, len: number, h: number) => {
      const angle = Math.atan2(h, len);
      const half = Math.hypot(len, h) / 2;
      const cy = h / 2 - 0.25 * Math.cos(angle);
      add(
        RAPIER.ColliderDesc.cuboid(w / 2, 0.25, half)
          .setTranslation(x, cy, z)
          .setRotation({ x: -Math.sin(angle / 2), y: 0, z: 0, w: Math.cos(angle / 2) }),
      );
      const m = new Mesh(bevelBox(w, 0.5, half * 2, PALETTE.marmalade), worldMaterial());
      m.position.set(x, cy, z);
      m.rotation.x = -angle;
      m.castShadow = true;
      m.receiveShadow = true;
      this.root.add(m);
    };
    rampAt(0, 40, 8, 10, 2.6);
    rampAt(30, 80, 10, 16, 5);
    rampAt(-30, 120, 8, 7, 3);

    // Kerbs at angles
    for (let i = 0; i < 6; i++) {
      const z = -40 + i * 14;
      const yaw = 0.3 + i * 0.15;
      add(
        RAPIER.ColliderDesc.cuboid(14, 0.075, 0.18)
          .setTranslation(-60, 0.075, z)
          .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }),
      );
      g.box(-60, 0.075, z, 28, 0.15, 0.36, PALETTE.kerb, {}, yaw);
    }
    // Walls
    const wall = (x: number, z: number, sx: number, sz: number, h: number, c: number) => {
      add(RAPIER.ColliderDesc.cuboid(sx / 2, h / 2, sz / 2).setTranslation(x, h / 2, z));
      g.box(x, h / 2, z, sx, h, sz, c, { bevel: 0.15 });
    };
    wall(60, 0, 2, 40, 3, PALETTE.cream);
    wall(80, 30, 30, 2, 3, PALETTE.seaGlass);
    for (let i = 0; i < 8; i++) wall(-100 + i * 8, -80, 3, 3, 2 + (i % 3), PALETTE.paints[i % PALETTE.paints.length]!);
    // Boundary walls
    wall(0, -300, 600, 2, 4, PALETTE.ink);
    wall(0, 300, 600, 2, 4, PALETTE.ink);
    wall(-300, 0, 2, 600, 4, PALETTE.ink);
    wall(300, 0, 2, 600, 4, PALETTE.ink);

    const mesh = new Mesh(g.build(), worldMaterial());
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    this.root.add(mesh);

    this.vehicleSpawns.push(
      { kind: 'swift', pose: { x: 0, y: 0, z: 0, yaw: 0 } },
      { kind: 'pip', pose: { x: 6, y: 0, z: 0, yaw: 0 } },
      { kind: 'brannigan', pose: { x: 12, y: 0, z: 0, yaw: 0 } },
      { kind: 'loaf', pose: { x: -6, y: 0, z: 0, yaw: 0 } },
      { kind: 'drizzle', pose: { x: -12, y: 0, z: 0, yaw: 0 } },
      { kind: 'wasp', pose: { x: 18, y: 0, z: 0, yaw: 0 } },
      { kind: 'warden', pose: { x: -18, y: 0, z: 0, yaw: 0 } },
    );
  }

  heightAt(): number {
    return 0;
  }

  nearestRoad(x: number, z: number): Pose {
    return { x, y: 0, z, yaw: 0 };
  }

  update(): void {}
}

function bevelBox(sx: number, sy: number, sz: number, color: number) {
  const g = new GeoBuilder();
  g.box(0, 0, 0, sx, sy, sz, color, { bevel: 0.06 });
  return g.build();
}
