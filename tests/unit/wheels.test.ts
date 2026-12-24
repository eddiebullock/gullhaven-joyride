import { Matrix4, PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import type { VehicleSpec } from '../../src/config/tuning';
import { wheelPool } from '../../src/vehicles/vehicle';

const spec = { wheelRadius: 0.41, wheelWidth: 0.27 } as VehicleSpec;
const at = (x: number, y: number, z: number) => new Matrix4().makeTranslation(x, y, z);

describe('wheel pool', () => {
  it('draws only the wheels in view, cheap ones far away', () => {
    // a camera at the origin looking down -z
    const cam = new PerspectiveCamera(60, 16 / 9, 0.1, 1000);
    cam.updateMatrixWorld();
    const slots = [wheelPool.alloc(spec), wheelPool.alloc(spec), wheelPool.alloc(spec), wheelPool.alloc(spec)];
    wheelPool.write(slots[0]!, at(0, 0, -10)); // near, in view
    wheelPool.write(slots[1]!, at(0, 0, -120)); // far, in view
    wheelPool.write(slots[2]!, at(0, 0, 20)); // behind the camera
    wheelPool.hide(slots[3]!); // a scooter's missing wheel
    wheelPool.flush(cam);
    expect(wheelPool.drawn).toBe(2);
    expect(wheelPool.drawnFar).toBe(1);
    const set = slots[0]!.set;
    expect(set.near.count).toBe(1);
    expect(set.far.count).toBe(1);
    expect(set.near.instanceMatrix.array[14]).toBeCloseTo(-10);
    expect(set.far.instanceMatrix.array[14]).toBeCloseTo(-120);
    // the far wheel is a much cheaper shape
    const tris = (m: typeof set.near) => m.geometry.getAttribute('position').count / 3;
    expect(tris(set.far)).toBeLessThan(tris(set.near) / 2);

    // zoomed right in (a photo at 18 degrees), the wheel 120 m off looks
    // close and gets the full shape
    const zoomed = new PerspectiveCamera(18, 16 / 9, 0.1, 1000);
    zoomed.updateMatrixWorld();
    zoomed.updateProjectionMatrix();
    wheelPool.flush(zoomed);
    expect(wheelPool.drawnFar).toBe(0);

    // turn round: now only the one behind is in view, and it is near
    cam.rotation.y = Math.PI;
    wheelPool.flush(cam);
    expect(wheelPool.drawn).toBe(1);
    expect(wheelPool.drawnFar).toBe(0);
    expect(set.far.visible).toBe(false);

    for (const s of slots) wheelPool.release(s);
    wheelPool.flush(cam);
    expect(wheelPool.drawn).toBe(0);
    expect(set.top).toBe(0);
  });
});
