// Smal: blonde ponytail, marmalade bomber jacket, white tee, navy jeans and
// sea-glass boots, on the shared character rig.

import { Group, Vector3 } from 'three';
import { PALETTE } from '../config/palette';
import { Animator, buildCharacter, type Look } from '../characters/rig';
import type { Vehicle } from '../vehicles/vehicle';
import type { HeroAnimState } from './hero';

export interface HeroModel {
  root: Group;
  update(dt: number, anim: HeroAnimState, vehicle: Vehicle | null): void;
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

export function createHeroModel(): HeroModel {
  const ch = buildCharacter(SMAL_LOOK);
  const anim = new Animator(ch);
  return {
    root: ch.root,
    update(dt, a, vehicle) {
      const bike = !!vehicle?.spec.twoWheeler;
      ch.root.visible = (a.state !== 'driving' && a.state !== 'entering') || bike;
      ch.root.getWorldPosition(_p);
      const parent = ch.root.parent;
      const facing = parent ? parent.rotation.y : 0;
      anim.update(dt, { ...a, bike }, _p, facing);
    },
  };
}
