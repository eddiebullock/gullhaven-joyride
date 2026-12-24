import { BoxGeometry, Matrix4, MeshBasicMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { InstancedLod } from '../../src/world/instancedLod';
import { SHADOW_LAYER, ShadowShape } from '../../src/world/shadowProxy';

function make(xs: number[]): InstancedLod {
  return new InstancedLod({
    name: 'test',
    near: new BoxGeometry(1, 1, 1),
    far: new BoxGeometry(1, 1, 1),
    shadow: new ShadowShape().blob(0, 0, 0, 1, 1, 1).build(),
    material: new MeshBasicMaterial(),
    matrices: xs.map((x) => new Matrix4().makeTranslation(x, 0, 0)),
    range: 100,
    step: 6,
  });
}

describe('InstancedLod', () => {
  it('draws nothing until it knows where she is', () => {
    const lod = make([0, 50, 200]);
    expect(lod.near.visible || lod.far.visible).toBe(false);
  });

  it('splits by distance and keeps every instance exactly once', () => {
    const lod = make([0, 50, 200, 400]);
    lod.update(0, 0);
    expect(lod.near.count).toBe(2);
    expect(lod.far.count).toBe(2);
    const xs = (m: typeof lod.near) => Array.from({ length: m.count }, (_, i) => m.instanceMatrix.array[i * 16 + 12]);
    expect(xs(lod.near)).toEqual([0, 50]);
    expect(xs(lod.far)).toEqual([200, 400]);
    // the shadow follows the near set, on its own layer, sharing its buffer
    expect(lod.shadow!.count).toBe(2);
    expect(lod.shadow!.instanceMatrix).toBe(lod.near.instanceMatrix);
    expect(lod.shadow!.layers.mask).toBe(1 << SHADOW_LAYER);
    expect(lod.near.castShadow || lod.far.castShadow).toBe(false);
  });

  it('only re-splits after she has moved a few metres, and only uploads changes', () => {
    const lod = make([0, 104]);
    lod.update(0, 0);
    expect(lod.near.count).toBe(1);
    const v = lod.near.instanceMatrix.version;
    lod.update(5, 0); // under the step: nothing happens
    expect(lod.near.count).toBe(1);
    lod.update(1, 7); // moved, but nobody changed side: no upload
    expect(lod.near.instanceMatrix.version).toBe(v);
    lod.update(10, 0); // now the second one is near
    expect(lod.near.count).toBe(2);
    expect(lod.far.count).toBe(0);
    expect(lod.far.visible).toBe(false);
    expect(lod.near.instanceMatrix.version).toBeGreaterThan(v);
  });

  it('has one bounding sphere round the whole crowd for every part', () => {
    const lod = make([0, 400]);
    lod.update(0, 0);
    for (const m of [lod.near, lod.far, lod.shadow!]) {
      expect(m.boundingSphere!.center.x).toBeCloseTo(200, 0);
      expect(m.boundingSphere!.radius).toBeGreaterThan(200);
    }
  });
});

describe('ShadowShape', () => {
  it('counts its triangles', () => {
    const s = new ShadowShape().prism(0, 0, 0, 2, 0.2, 0.1, 5).blob(0, 3, 0, 1, 1, 1);
    expect(s.triangles).toBe(10 + 20);
  });
});

describe('zoom', () => {
  it('a zoomed camera keeps the full shape further out, and re-splits when it zooms', () => {
    const lod = make([0, 200]);
    lod.update(0, 0);
    expect(lod.near.count).toBe(1);
    lod.update(0, 0, 2.5); // same place, zoomed in: the 200 m one is now near
    expect(lod.near.count).toBe(2);
    lod.update(0, 0, 2.52); // a hair more zoom: nothing to do
    expect(lod.near.count).toBe(2);
    lod.update(0, 0, 0.8);
    expect(lod.near.count).toBe(1);
  });
});
