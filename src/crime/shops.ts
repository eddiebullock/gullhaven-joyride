// Shop robberies: stand at a shop door, press E, hold your nerve while the
// alarm rings, and walk off with the till.

import type { ShopSpot } from '../world/buildings';

export type RobState = { kind: 'idle' } | { kind: 'robbing'; shop: ShopSpot; progress: number } | { kind: 'done'; shop: ShopSpot; amount: number } | { kind: 'aborted'; shop: ShopSpot };

const ROB_TIME = 4;
const COOLDOWN = 180;
const REACH = 3.6;
const LEAVE = 6;

export class Shops {
  private cool = new Map<ShopSpot, number>();
  private current: { shop: ShopSpot; t: number } | null = null;
  private clock = 0;

  constructor(readonly spots: readonly ShopSpot[]) {}

  get robbing(): boolean {
    return this.current !== null;
  }

  /** A shop door she is standing at (that has something in the till). */
  near(x: number, y: number, z: number): ShopSpot | null {
    let best: ShopSpot | null = null;
    let bestD = REACH;
    for (const s of this.spots) {
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < bestD && Math.abs(s.y - y) < 2.5 && (this.cool.get(s) ?? 0) <= this.clock) {
        best = s;
        bestD = d;
      }
    }
    return best;
  }

  start(shop: ShopSpot): void {
    this.current = { shop, t: 0 };
  }

  update(dt: number, x: number, z: number, onFoot: boolean): RobState {
    this.clock += dt;
    const c = this.current;
    if (!c) return { kind: 'idle' };
    if (!onFoot || Math.hypot(c.shop.x - x, c.shop.z - z) > LEAVE) {
      this.current = null;
      this.cool.set(c.shop, this.clock + 20);
      return { kind: 'aborted', shop: c.shop };
    }
    c.t += dt;
    if (c.t >= ROB_TIME) {
      this.current = null;
      this.cool.set(c.shop, this.clock + COOLDOWN);
      return { kind: 'done', shop: c.shop, amount: 120 + Math.floor(Math.random() * 380) };
    }
    return { kind: 'robbing', shop: c.shop, progress: c.t / ROB_TIME };
  }
}
