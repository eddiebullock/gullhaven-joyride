// Shadow stand-ins: cheap shapes drawn only into the sun's shadow map, on a
// layer the main camera never looks at, while the real mesh stops casting.
// The shadow keeps its outline at a fraction of the triangles, and no new
// shader is needed (a stand-in uses the real mesh's material, and the shadow
// pass only reads positions). InstancedLod uses one for the trees.

import { BufferAttribute, BufferGeometry, IcosahedronGeometry, type Vector3 } from 'three';

/** Seen by the sun's shadow camera only (the main camera draws layer 0). */
export const SHADOW_LAYER = 1;

/** Position-only triangles for a stand-in shape. */
export class ShadowShape {
  private pos: number[] = [];

  /** An open prism (ends left off: nobody sees the shadow of a trunk's lid). */
  prism(x: number, z: number, y0: number, y1: number, r0: number, r1: number, sides: number): this {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const b0 = [x + Math.cos(a0) * r0, y0, z + Math.sin(a0) * r0];
      const b1 = [x + Math.cos(a1) * r0, y0, z + Math.sin(a1) * r0];
      const t0 = [x + Math.cos(a0) * r1, y1, z + Math.sin(a0) * r1];
      const t1 = [x + Math.cos(a1) * r1, y1, z + Math.sin(a1) * r1];
      // outward-facing, like the real meshes, so the shadow pass draws the far side
      this.pos.push(...b0, ...t1, ...b1, ...b0, ...t0, ...t1);
    }
    return this;
  }

  /** A twenty-sided blob: an icosahedron scaled on each axis. */
  blob(x: number, y: number, z: number, rx: number, ry: number, rz: number): this {
    const p = new IcosahedronGeometry(1, 0).getAttribute('position');
    for (let i = 0; i < p.count; i++) this.pos.push(x + p.getX(i) * rx, y + p.getY(i) * ry, z + p.getZ(i) * rz);
    return this;
  }

  /** A thin blade: both windings, so it casts whichever way it faces the sun. */
  blade(a: Vector3, b: Vector3, c: Vector3, d: Vector3): this {
    for (const [p, q, r] of [[a, b, c], [a, c, d], [a, c, b], [a, d, c]] as const) this.pos.push(p.x, p.y, p.z, q.x, q.y, q.z, r.x, r.y, r.z);
    return this;
  }

  get triangles(): number {
    return this.pos.length / 9;
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.computeBoundingSphere();
    return g;
  }
}
