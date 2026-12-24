import { describe, expect, it } from 'vitest';
import { policeLook, randomLook } from '../../src/characters/looks';
import { buildCharacter } from '../../src/characters/rig';

describe('character far body', () => {
  for (const [name, look] of [['civilian', randomLook()], ['officer', policeLook()]] as const) {
    it(`a ${name}'s far body is much cheaper and fits the same skeleton`, () => {
      const ch = buildCharacter(look);
      expect(ch.mesh.geometry).toBe(ch.near);
      const far = ch.far();
      expect(ch.far()).toBe(far); // built once
      const tris = (g: typeof far) => g.getAttribute('position').count / 3;
      console.log(name, 'near', tris(ch.near), 'far', tris(far));
      expect(tris(far)).toBeLessThan(tris(ch.near) * 0.6);
      // every vertex still hangs off a real bone, and the body is the same size
      const idx = far.getAttribute('skinIndex');
      let maxBone = 0;
      for (let i = 0; i < idx.count; i++) maxBone = Math.max(maxBone, idx.getX(i));
      expect(maxBone).toBeLessThan(ch.mesh.skeleton.bones.length);
      far.computeBoundingBox();
      ch.near.computeBoundingBox();
      const h = (g: typeof far) => g.boundingBox!.max.y - g.boundingBox!.min.y;
      expect(Math.abs(h(far) - h(ch.near))).toBeLessThan(0.08);
    });
  }
});
