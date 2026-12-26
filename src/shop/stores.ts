// The three shops: Bang Bang Bargains (guns, grenades, rockets, body
// armour) in the docks, Sandy Bottoms (outfits) on the Front, and Gullhaven
// Motors (cars of her own and their upgrades) at the top of the quay. Each is
// a green ring with a short beam; stop in it (stand still on foot) and the
// shop opens, like a challenge ring. A shop she has just left waits until
// she has walked away before it can open again.

import { Color, Matrix4, Quaternion, Vector3, type InstancedMesh, type MeshBasicMaterial } from 'three';
import { makeMarkers } from '../challenges/challenges';

export type StoreId = 'guns' | 'clothes' | 'motors';

export interface Store {
  id: StoreId;
  name: string;
  blurb: string;
  x: number;
  y: number;
  z: number;
}

const DEFS: readonly Omit<Store, 'y'>[] = [
  { id: 'guns', name: 'Bang Bang Bargains', blurb: 'Guns, grenades, a rocket launcher and body armour', x: 190, z: 29 },
  // on the pavement outside the Sandy Bottoms Swimwear sign
  { id: 'clothes', name: 'Sandy Bottoms', blurb: 'Outfits', x: 70, z: 186 },
  { id: 'motors', name: 'Gullhaven Motors', blurb: 'Cars of her own, and upgrades for them', x: 160, z: 139 },
];

export const STORE_COLOUR = 0x3ddc84;
/** Ring radius. */
export const STORE_R = 3.2;
const STOP_FOOT = { speed: 0.6, time: 0.6 };
const STOP_CAR = { speed: 2.5, time: 0.6 };

export interface StoreHost {
  /** Ground under a point, decks included. */
  groundAt(x: number, z: number, from: number): number | null;
  heightAt(x: number, z: number): number;
  hero(): { pos: Vector3; vel: Vector3; state: string; vehicle: { phys: { pos: Vector3; speed: number } } | null };
  /** A challenge is under way: no shopping. */
  busy(): boolean;
  open(store: Store): void;
}

const _m = new Matrix4();
const _p = new Vector3();
const _s = new Vector3();
const _q = new Quaternion();
const _c = new Color();

export class Stores {
  readonly list: Store[];
  readonly markers: InstancedMesh;
  /** What the HUD should say while she stands in a ring. */
  prompt = '';
  private stillT = 0;
  private disarmed = new Set<StoreId>();
  private time = 0;
  private shown = true;

  constructor(private h: StoreHost) {
    this.list = DEFS.map((d) => {
      const base = h.heightAt(d.x, d.z);
      return { ...d, y: h.groundAt(d.x, d.z, base + 6) ?? base };
    });
    this.markers = makeMarkers(this.list.length * 2);
    this.markers.name = 'store-markers';
    this.layout();
  }

  private layout(): void {
    const m = this.markers;
    let i = 0;
    for (const s of this.list) {
      for (const [r, h, k] of [
        [STORE_R, 1.8, 1],
        [0.7, 9, 0.85],
      ] as const) {
        _p.set(s.x, s.y - 0.3, s.z);
        _s.set(r, h, r);
        _m.compose(_p, _q.identity(), _s);
        m.setMatrixAt(i, _m);
        m.setColorAt(i, _c.setHex(STORE_COLOUR).multiplyScalar(k));
        i++;
      }
    }
    m.count = i;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  /** Every physics step while she plays. */
  step(dt: number): void {
    this.prompt = '';
    const hero = this.h.hero();
    const car = hero.state === 'driving' ? hero.vehicle : null;
    const pos = car ? car.phys.pos : hero.pos;
    let inside: Store | null = null;
    for (const s of this.list) {
      const d = Math.hypot(pos.x - s.x, pos.z - s.z);
      if (d > STORE_R + 6) this.disarmed.delete(s.id);
      if (d < STORE_R && Math.abs(pos.y - s.y) < 4 && !this.disarmed.has(s.id)) inside = s;
    }
    if (!inside || this.h.busy()) {
      this.stillT = 0;
      return;
    }
    const speed = car ? car.phys.speed : Math.hypot(hero.vel.x, hero.vel.z);
    const rule = car ? STOP_CAR : STOP_FOOT;
    const verb = car ? 'Stop' : 'Stand still';
    this.prompt = `<b>${inside.name}</b> · ${verb} here to shop`;
    this.stillT = speed < rule.speed ? this.stillT + dt : 0;
    if (this.stillT > rule.time) {
      this.stillT = 0;
      this.disarmed.add(inside.id);
      this.h.open(inside);
    }
  }

  /** The ring she is standing in waits until she has left it (after Play, or a shop closing). */
  disarmNear(x: number, z: number): void {
    for (const s of this.list) if (Math.hypot(x - s.x, z - s.z) < STORE_R + 6) this.disarmed.add(s.id);
  }

  /** Hidden while a challenge runs, so its rings are the only ones about. */
  setShown(on: boolean): void {
    if (on === this.shown) return;
    this.shown = on;
    this.markers.visible = on;
  }

  animate(dt: number): void {
    this.time += dt;
    (this.markers.material as MeshBasicMaterial).opacity = 0.6 + Math.sin(this.time * 2.4) * 0.12;
  }

  byId(id: string): Store | undefined {
    return this.list.find((s) => s.id === id);
  }
}
