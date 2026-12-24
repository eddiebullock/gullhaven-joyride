// Shared materials. The `glow` vertex attribute adds emissive light scaled by
// a uniform (night-time windows and lamps, a car's own headlights).

import { MeshLambertMaterial, MeshStandardMaterial, type IUniform } from 'three';

export interface GlowUniform {
  value: number;
}

/** Global night factor 0..1, driven by the time of day. */
export const NIGHT: GlowUniform = { value: 0 };

function patchGlow(mat: MeshLambertMaterial | MeshStandardMaterial, uniform: GlowUniform, strength: number): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGlow = uniform as IUniform<number>;
    shader.uniforms.uGlowStrength = { value: strength };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGlow;\nuniform float uGlowStrength;\nvarying float vGlow;')
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * vGlow * uGlow * uGlowStrength;',
      );
  };
  mat.customProgramCacheKey = () => 'glow' + strength;
}

/** Plain vertex-coloured Lambert with night glow (buildings, props, terrain). */
export function worldMaterial(uniform: GlowUniform = NIGHT, strength = 2.2): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ vertexColors: true });
  patchGlow(m, uniform, strength);
  return m;
}

/** Slightly glossy material for vehicles; glow is that vehicle's lights. */
export function vehicleMaterial(uniform: GlowUniform): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.08 });
  patchGlow(m, uniform, 3);
  return m;
}
