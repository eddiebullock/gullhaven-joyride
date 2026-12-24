// Dropped cash: bundles of notes that spin on the ground until Smal runs (or
// drives) over them. One instanced mesh for all of them.

import { InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import { GeoBuilder } from '../world/geo';
import { worldMaterial } from '../world/materials';

interface Cash {
  pos: Vector3;
  amount: number;
  t: number;
  vy: number;
  ground: number;
}

const CAP = 48;
const _m = new Matrix4();
const _q = new Quaternion();
const _s = new Vector3(1, 1, 1);
const _p = new Vector3();
const _up = new Vector3(0, 1, 0);
const _zero = new Matrix4().makeScale(0, 0, 0);

export class Pickups {
  readonly mesh: InstancedMesh;
  private items: Cash[] = [];

  constructor() {
    const g = new GeoBuilder();
    g.box(0, 0, 0, 0.36, 0.1, 0.2, 0x4f9a5c, { bevel: 0.02 });
    g.box(0, 0.06, 0, 0.32, 0.04, 0.17, 0x6ab878, { bevel: 0.01 });
    g.box(0, 0.01, 0, 0.08, 0.13, 0.22, 0xf0e2b0);
    this.mesh = new InstancedMesh(g.build(), worldMaterial(), CAP);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    for (let i = 0; i < CAP; i++) this.mesh.setMatrixAt(i, _zero);
  }

  /** Drop a bundle; it pops up and lands at ground height. */
  drop(x: number, y: number, z: number, ground: number, amount: number): void {
    if (this.items.length >= CAP) this.items.shift();
    this.items.push({ pos: new Vector3(x, y, z), amount, t: 0, vy: 3.5, ground });
  }

  /** Spin, bob, collect. Returns the cash collected this frame. */
  update(dt: number, px: number, py: number, pz: number, reach: number): number {
    let got = 0;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const c = this.items[i]!;
      c.t += dt;
      if (c.pos.y > c.ground + 0.25 || c.vy > 0) {
        c.vy -= 14 * dt;
        c.pos.y = Math.max(c.ground + 0.25, c.pos.y + c.vy * dt);
        if (c.pos.y <= c.ground + 0.25) c.vy = 0;
      }
      const near = Math.hypot(c.pos.x - px, c.pos.z - pz) < reach && Math.abs(c.pos.y - py) < 2.5;
      if ((near && c.t > 0.4) || c.t > 45) {
        if (near) got += c.amount;
        this.items.splice(i, 1);
      }
    }
    for (let i = 0; i < CAP; i++) {
      const c = this.items[i];
      if (!c) {
        this.mesh.setMatrixAt(i, _zero);
        continue;
      }
      _q.setFromAxisAngle(_up, c.t * 2.6);
      _p.set(c.pos.x, c.pos.y + Math.sin(c.t * 3) * 0.06, c.pos.z);
      // blink in the last few seconds
      const vis = c.t < 40 || Math.floor(c.t * 6) % 2 === 0;
      _s.setScalar(vis ? 1.4 : 0);
      this.mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    return got;
  }

  get count(): number {
    return this.items.length;
  }
}
