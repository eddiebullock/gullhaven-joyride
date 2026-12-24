// Near and far versions of a crowd of identical things (the trees). Each
// instance is drawn by one of two InstancedMeshes: the full shape within
// `range` of the camera, a cheap one further out, where nobody can count
// facets through the haze. The split is redone only when the camera has moved
// a few metres or zoomed, and the GPU copy is rewritten only when an instance
// actually changed side.
//
// The shadow goes with the near set only, as a stand-in on the shadow layer
// (see shadowProxy.ts): the sun's shadow reaches 55 m at most, well inside
// the near range, so far trees would only have cost triangles in the shadow
// map. Without this split, the whole crowd went into the shadow map whenever
// any one tree was close, because an InstancedMesh is culled as one piece.

import { Group, InstancedMesh, type BufferGeometry, type Material, type Matrix4 } from 'three';
import { SHADOW_LAYER } from './shadowProxy';

export interface LodOptions {
  name: string;
  near: BufferGeometry;
  far: BufferGeometry;
  /** Position-only stand-in for the shadow; none means no shadow at all. */
  shadow?: BufferGeometry;
  material: Material;
  matrices: Matrix4[];
  /** Metres from her to the far shape. */
  range: number;
  /** How far she moves before the split is redone. */
  step?: number;
}

export class InstancedLod {
  readonly root = new Group();
  readonly near: InstancedMesh;
  readonly far: InstancedMesh;
  readonly shadow: InstancedMesh | null;
  private readonly all: Float32Array;
  private readonly xz: Float32Array;
  private readonly side: Uint8Array;
  private readonly range: number;
  private readonly step: number;
  private lastX = Infinity;
  private lastZ = Infinity;
  private lastZoom = 1;

  constructor(o: LodOptions) {
    const n = o.matrices.length;
    this.range = o.range;
    this.step = o.step ?? 6;
    this.all = new Float32Array(n * 16);
    this.xz = new Float32Array(n * 2);
    this.side = new Uint8Array(n).fill(2); // 0 near, 1 far, 2 not placed yet
    o.matrices.forEach((m, i) => {
      m.toArray(this.all, i * 16);
      this.xz[i * 2] = m.elements[12]!;
      this.xz[i * 2 + 1] = m.elements[14]!;
    });
    this.root.name = o.name;
    this.near = new InstancedMesh(o.near, o.material, n);
    this.far = new InstancedMesh(o.far, o.material, n);
    this.near.name = `${o.name} near`;
    this.far.name = `${o.name} far`;
    // one sphere round the whole crowd, worked out once with every instance in
    this.near.instanceMatrix.array.set(this.all);
    this.near.computeBoundingSphere();
    const sphere = this.near.boundingSphere!.clone();
    this.far.boundingSphere = sphere.clone();
    for (const m of [this.near, this.far]) {
      m.castShadow = false;
      m.receiveShadow = true;
      m.count = 0;
      m.visible = false;
      this.root.add(m);
    }
    this.shadow = null;
    if (o.shadow) {
      const s = new InstancedMesh(o.shadow, o.material, n);
      s.instanceMatrix = this.near.instanceMatrix; // the near set's own buffer
      s.boundingSphere = sphere.clone();
      s.layers.set(SHADOW_LAYER);
      s.castShadow = true;
      s.receiveShadow = false;
      s.count = 0;
      s.visible = false;
      s.name = `${o.name} shadow`;
      this.shadow = s;
      this.root.add(s);
    }
  }

  /**
   * Re-split round the camera at (x, z) once it has moved far enough, or
   * zoomed: `zoom` stretches the near range (see core/lod.ts).
   */
  update(x: number, z: number, zoom = 1): void {
    const dx = x - this.lastX;
    const dz = z - this.lastZ;
    if (dx * dx + dz * dz < this.step * this.step && Math.abs(zoom / this.lastZoom - 1) < 0.05) return;
    this.lastX = x;
    this.lastZ = z;
    this.lastZoom = zoom;
    const range2 = (this.range * zoom) ** 2;
    const n = this.side.length;
    let changed = false;
    for (let i = 0; i < n; i++) {
      const ex = this.xz[i * 2]! - x;
      const ez = this.xz[i * 2 + 1]! - z;
      const s = ex * ex + ez * ez < range2 ? 0 : 1;
      if (s !== this.side[i]) {
        this.side[i] = s;
        changed = true;
      }
    }
    if (!changed) return;
    const na = this.near.instanceMatrix.array as Float32Array;
    const fa = this.far.instanceMatrix.array as Float32Array;
    let nn = 0;
    let nf = 0;
    for (let i = 0; i < n; i++) {
      const src = this.all.subarray(i * 16, i * 16 + 16);
      if (this.side[i] === 0) na.set(src, nn++ * 16);
      else fa.set(src, nf++ * 16);
    }
    this.near.count = nn;
    this.far.count = nf;
    this.near.visible = nn > 0;
    this.far.visible = nf > 0;
    this.near.instanceMatrix.needsUpdate = true;
    this.far.instanceMatrix.needsUpdate = true;
    if (this.shadow) {
      this.shadow.count = nn;
      this.shadow.visible = nn > 0;
    }
  }

  get nearCount(): number {
    return this.near.count;
  }
}
