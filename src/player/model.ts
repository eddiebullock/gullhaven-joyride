// Placeholder hero model for milestone 1 (replaced by the full rig in m3).

import { CapsuleGeometry, Group, Mesh, MeshLambertMaterial, SphereGeometry } from 'three';
import { PALETTE } from '../config/palette';
import type { Vehicle } from '../vehicles/vehicle';
import type { HeroAnimState } from './hero';

export interface HeroModel {
  root: Group;
  update(dt: number, anim: HeroAnimState, vehicle: Vehicle | null): void;
}

export function createHeroModel(): HeroModel {
  const root = new Group();
  const body = new Mesh(new CapsuleGeometry(0.3, 0.9, 4, 10), new MeshLambertMaterial({ color: PALETTE.marmalade }));
  body.position.y = 0.75;
  body.castShadow = true;
  const head = new Mesh(new SphereGeometry(0.22, 12, 10), new MeshLambertMaterial({ color: PALETTE.skin[0] }));
  head.position.y = 1.5;
  head.castShadow = true;
  const hair = new Mesh(new SphereGeometry(0.25, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), new MeshLambertMaterial({ color: PALETTE.hairBlonde }));
  hair.position.y = 1.55;
  hair.castShadow = true;
  root.add(body, head, hair);
  return {
    root,
    update(_dt, anim, vehicle) {
      root.visible = anim.state !== 'driving' || !!vehicle?.spec.twoWheeler;
    },
  };
}
