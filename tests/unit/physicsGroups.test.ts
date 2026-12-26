// What a bullet's ray can hit. A Rapier query only hits a collider when the
// two sets of groups take each other in, so a wrong membership on the query
// lets bullets pass straight through cars and props without a sound.

import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { GROUPS } from '../../src/core/physics';

describe('the hit ray', () => {
  let world: RAPIER.World;
  beforeAll(async () => {
    await RAPIER.init();
    world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const add = (x: number, z: number, groups: number, dynamic: boolean): void => {
      const body = world.createRigidBody((dynamic ? RAPIER.RigidBodyDesc.dynamic() : RAPIER.RigidBodyDesc.fixed()).setTranslation(x, 0, z));
      world.createCollider(RAPIER.ColliderDesc.cuboid(1, 1, 1).setCollisionGroups(groups), body);
    };
    add(10, 0, GROUPS.vehicle, true);
    add(0, 10, GROUPS.prop, true);
    add(-10, 0, GROUPS.static, false);
    add(0, -10, GROUPS.ped, true);
    world.step();
  });
  const cast = (dx: number, dz: number): number | null => {
    const hit = world.castRayAndGetNormal(new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: dx, y: 0, z: dz }), 50, true, undefined, GROUPS.hitQuery);
    return hit ? hit.timeOfImpact : null;
  };

  it('stops at cars, props and the world', () => {
    expect(cast(1, 0)).toBeCloseTo(9, 3);
    expect(cast(0, 1)).toBeCloseTo(9, 3);
    expect(cast(-1, 0)).toBeCloseTo(9, 3);
  });

  it('leaves tumbling people to their own hit test', () => {
    expect(cast(0, -1)).toBeNull();
  });
});
