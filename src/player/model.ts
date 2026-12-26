// Smal: blonde ponytail, marmalade bomber jacket, white tee, navy jeans and
// sea-glass boots, on the shared character rig. Outfits from Sandy Bottoms
// change the colours and cut (the game rebuilds her in the new look), and the
// gun she is carrying appears in her right hand while she aims.

import { Group, Mesh, Vector3, type BufferGeometry } from 'three';
import { PALETTE } from '../config/palette';
import { Animator, buildCharacter, type Look } from '../characters/rig';
import type { Gun } from '../shop/catalogue';
import type { Vehicle } from '../vehicles/vehicle';
import { GeoBuilder } from '../world/geo';
import { worldMaterial } from '../world/materials';
import type { HeroAnimState } from './hero';

export interface HeroModel {
  root: Group;
  look: Look;
  update(dt: number, anim: HeroAnimState, vehicle: Vehicle | null): void;
  /** Put this gun in her hand (seen only while she aims). */
  setGun(gun: Gun): void;
  /** Free the geometry (when she changes outfit). */
  dispose(): void;
}

export const SMAL_LOOK: Look = {
  skin: PALETTE.skin[4],
  hair: PALETTE.hairBlonde,
  hairStyle: 'ponytail',
  top: 0xf6f1e8,
  jacket: PALETTE.marmalade,
  bottom: PALETTE.dungarees,
  shoes: PALETTE.boots,
  height: 1,
  build: 0.95,
  legs: 'trousers',
  extra: 'none',
};

const _p = new Vector3();

/**
 * A gun in hand space. The arm hangs along -y, so the barrel runs down -y
 * from the fist; when she aims, -y points ahead and +z points up.
 */
function gunGeometry(g: Gun): BufferGeometry {
  const b = new GeoBuilder();
  const { length: L, height: H, colour } = g.model;
  b.box(0, -L / 2 + 0.03, 0.035, 0.05, L, H, colour);
  // the grip, in her fist
  b.box(0, 0.0, -0.02, 0.04, 0.05, 0.08, 0x1f2128);
  // a muzzle ring so it reads as a gun from behind
  b.box(0, -L + 0.02, 0.035, 0.056, 0.03, H * 0.8, 0x14161c);
  return b.build();
}

export function createHeroModel(look: Look = SMAL_LOOK): HeroModel {
  const ch = buildCharacter(look);
  const anim = new Animator(ch);
  const gun = new Mesh(undefined, worldMaterial());
  gun.visible = false;
  gun.castShadow = true;
  ch.bones.handR.add(gun);
  let gunId = '';
  return {
    root: ch.root,
    look,
    update(dt, a, vehicle) {
      const bike = !!vehicle?.spec.twoWheeler;
      ch.root.visible = (a.state !== 'driving' && a.state !== 'entering') || bike;
      gun.visible = gunId !== '' && a.state === 'foot' && (a.aiming || a.firing > 0);
      ch.root.getWorldPosition(_p);
      const parent = ch.root.parent;
      const facing = parent ? parent.rotation.y : 0;
      anim.update(dt, { ...a, bike }, _p, facing);
    },
    setGun(g) {
      if (g.id === gunId) return;
      gunId = g.id;
      gun.geometry.dispose();
      gun.geometry = gunGeometry(g);
    },
    dispose() {
      gun.geometry.dispose();
      ch.near.dispose();
      ch.mesh.geometry.dispose();
    },
  };
}
