// Golden chips: twenty glowing cones of chips hidden round Gullhaven. Most
// can be walked to; the ones hanging in the air past a ramp lip can only be
// grabbed mid-jump. Found ones stay found (the save keeps their ids).

import { InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import type { Physics } from '../core/physics';
import type { WorldLike } from '../core/types';
import { GeoBuilder } from '../world/geo';
import { worldMaterial } from '../world/materials';

export interface ChipSpot {
  id: number;
  pos: Vector3;
  /** Only reachable in the air. */
  air: boolean;
}

/** Ground spots, by place. Ids are positions in this list, then the ramps. */
const GROUND: readonly [number, number][] = [
  [38, 184], // by the spawn
  [40, 308], // the end of the pier
  [44, 250], // halfway down the pier
  [52, 276], // under the big wheel
  [-20, 230], // on the beach
  [-60, 200], // along the front
  [20, 85], // the market
  [16, -110], // the steps
  [10, -175], // top of the steps
  [-200, 20], // the headland
  [-232, 222], // on the lighthouse green
  [232, 50], // under the crane
  [186, 224], // the far end of the quay
];
const RAMPS = ['Jumpers Point', 'Yard Leap', 'Sand Launcher', 'Market Kicker', 'Lighthouse Lip', 'Quay Jump', 'Pier End'];

export function chipSpots(world: WorldLike, physics: Physics): ChipSpot[] {
  const out: ChipSpot[] = [];
  const sea = world.seaLevel ?? -1e9;
  GROUND.forEach(([x, z], id) => {
    // from just above the land or sea: decks count, rooftops do not
    const base = Math.max(world.heightAt(x, z), sea);
    const g = physics.groundHeight(x, z, base + 6);
    if (g === null || g < sea + 0.2 || g - base > 5) return;
    out.push({ id, pos: new Vector3(x, g + 1.0, z), air: false });
  });
  const ramps = world.ramps ?? [];
  RAMPS.forEach((name, i) => {
    const r = ramps.find((x) => x.name === name);
    if (!r) return;
    const fx = Math.sin(r.yaw);
    const fz = Math.cos(r.yaw);
    out.push({ id: GROUND.length + i, pos: new Vector3(r.lip.x + fx * 3, r.lip.y + 1.8 + r.height * 0.3, r.lip.z + fz * 3), air: true });
  });
  return out;
}

const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3(1.6, 1.6, 1.6);
const _up = new Vector3(0, 1, 0);
const _zero = new Matrix4().makeScale(0, 0, 0);

export class GoldenChips {
  readonly mesh: InstancedMesh;
  private found = new Set<number>();
  private t = 0;

  constructor(
    readonly spots: readonly ChipSpot[],
    found: readonly number[],
  ) {
    for (const id of found) this.found.add(id);
    const g = new GeoBuilder();
    // a paper cone, stuffed with glowing chips
    g.cylinder(0, -0.05, 0, 0.03, 0.42, 8, 0xd8402f, 'y', 0xf6e7c8, 0.17);
    g.cylinder(0, 0.15, 0, 0.165, 0.03, 8, 0xf6e7c8, 'y', 0xf6e7c8, 0.17);
    const chips: [number, number, number, number][] = [
      [0, 0.24, 0, 0],
      [0.06, 0.22, 0.03, 0.5],
      [-0.06, 0.21, 0.02, -0.4],
      [0.02, 0.23, -0.07, 0.25],
      [-0.03, 0.25, 0.06, -0.2],
      [0.08, 0.2, -0.04, 0.7],
      [-0.08, 0.2, -0.03, -0.7],
    ];
    for (const [x, y, z, a] of chips) g.box(x, y, z, 0.035, 0.2, 0.035, 0xf5a623, { glow: -1.04 }, a);
    this.mesh = new InstancedMesh(g.build(), worldMaterial(), Math.max(1, spots.length));
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.draw();
  }

  get total(): number {
    return this.spots.length;
  }

  get count(): number {
    let n = 0;
    for (const s of this.spots) if (this.found.has(s.id)) n++;
    return n;
  }

  /** Nearest chip not yet found (for tests and hints). */
  nearest(x: number, z: number): ChipSpot | null {
    let best: ChipSpot | null = null;
    let bd = Infinity;
    for (const s of this.spots) {
      if (this.found.has(s.id)) continue;
      const d = Math.hypot(s.pos.x - x, s.pos.z - z);
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  }

  /** Spin them; returns the spot grabbed this frame, if any. */
  update(dt: number, at: Vector3, reach: number): ChipSpot | null {
    this.t += dt;
    let got: ChipSpot | null = null;
    for (const s of this.spots) {
      if (this.found.has(s.id)) continue;
      if (Math.abs(s.pos.x - at.x) > reach + 1 || Math.abs(s.pos.z - at.z) > reach + 1) continue;
      if (at.distanceTo(s.pos) < reach) {
        this.found.add(s.id);
        got = s;
        break;
      }
    }
    this.draw();
    return got;
  }

  private draw(): void {
    this.spots.forEach((s, i) => {
      if (this.found.has(s.id)) {
        this.mesh.setMatrixAt(i, _zero);
        return;
      }
      _q.setFromAxisAngle(_up, this.t * 2.2 + i);
      _p.copy(s.pos);
      _p.y += Math.sin(this.t * 2.4 + i * 1.7) * 0.12;
      this.mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
