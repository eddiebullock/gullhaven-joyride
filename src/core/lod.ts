// How far away is "far" for the cheaper shapes (trees, palms, wheels,
// people) depends on how big things look, not only on metres: the photo
// camera can zoom to an 18 degree view, which makes a car 60 m off look as
// close as one at 17 m, and the chase camera widens at speed.

import type { Box3, Camera, PerspectiveCamera } from 'three';
import { CAMERA } from '../config/tuning';

const BASE = Math.tan((CAMERA.fov * Math.PI) / 360);

/**
 * How much the camera magnifies compared with the game's usual view: 1
 * normally, about 3.6 for a photo zoomed to 18 degrees, under 1 when the
 * view widens at speed. Detail distances are multiplied by it.
 */
export function zoomOf(camera: Camera): number {
  const c = camera as Partial<PerspectiveCamera>;
  if (!c.isPerspectiveCamera || !c.fov) return 1;
  const z = (BASE / Math.tan((c.fov * Math.PI) / 360)) * (c.zoom ?? 1);
  return Math.min(4, Math.max(0.5, z));
}

/**
 * How far a point is from a box across the ground (0 inside it). Tiles past
 * the fog's far distance by this measure are all fog: bounding spheres round
 * a flat tile reach far past its ground and keep it drawn.
 */
export function groundDistance(b: Box3, x: number, z: number): number {
  const dx = Math.max(b.min.x - x, 0, x - b.max.x);
  const dz = Math.max(b.min.z - z, 0, z - b.max.z);
  return Math.hypot(dx, dz);
}
