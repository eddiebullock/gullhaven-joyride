import { OrthographicCamera, PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { CAMERA } from '../../src/config/tuning';
import { zoomOf } from '../../src/core/lod';

describe('zoomOf', () => {
  it('is 1 at the usual view, more when zoomed in, less when the view widens', () => {
    expect(zoomOf(new PerspectiveCamera(CAMERA.fov))).toBeCloseTo(1);
    expect(zoomOf(new PerspectiveCamera(18))).toBeGreaterThan(3);
    expect(zoomOf(new PerspectiveCamera(CAMERA.fov + CAMERA.fovSpeedBonus))).toBeLessThan(1);
    expect(zoomOf(new PerspectiveCamera(1))).toBe(4);
    expect(zoomOf(new OrthographicCamera())).toBe(1);
  });
});
