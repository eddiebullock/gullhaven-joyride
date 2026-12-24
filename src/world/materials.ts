// Shared physically based materials. A patched MeshStandardMaterial reads
// per-vertex texture layer, roughness, metalness and night glow, samples the
// procedural surface texture arrays and perturbs normals without tangents.

import { Color, MeshStandardMaterial, Vector2, type IUniform } from 'three';
import { DETAIL_GAIN, surfaceTextures } from './textures';

export interface GlowUniform {
  value: number;
}

/** Global darkness 0..1, driven by the time of day. */
export const NIGHT: GlowUniform = { value: 0 };
const WARM = { value: new Color(1.0, 0.72, 0.38) };

const VERT_HEAD = /* glsl */ `
attribute float glow;
attribute vec3 surf;
attribute vec2 suv;
varying float vGlow;
flat varying float vLayer;
varying float vRough;
varying float vMetal;
varying vec2 vSurfUv;
`;

const FRAG_HEAD = /* glsl */ `
uniform sampler2DArray uSurfAlbedo;
uniform sampler2DArray uSurfNormal;
uniform float uGlow;
uniform float uGlowStrength;
uniform vec3 uWarm;
uniform vec2 uFlash;
uniform float uNormalScale;
varying float vGlow;
flat varying float vLayer;
varying float vRough;
varying float vMetal;
varying vec2 vSurfUv;
vec4 sDet;
vec3 surfPerturb(vec3 eyePos, vec3 n, vec3 mapN, vec2 uv) {
  vec3 q0 = dFdx(eyePos);
  vec3 q1 = dFdy(eyePos);
  vec2 st0 = dFdx(uv);
  vec2 st1 = dFdy(uv);
  vec3 q1perp = cross(q1, n);
  vec3 q0perp = cross(n, q0);
  vec3 T = q1perp * st0.x + q0perp * st1.x;
  vec3 B = q1perp * st0.y + q0perp * st1.y;
  float det = max(dot(T, T), dot(B, B));
  float scale = (det == 0.0) ? 0.0 : inversesqrt(det);
  return normalize(T * (mapN.x * scale) + B * (mapN.y * scale) + n * mapN.z);
}
`;

interface SurfaceMatOpts {
  glow: GlowUniform;
  glowStrength: number;
  flash?: { value: Vector2 };
  normalScale?: number;
  envIntensity?: number;
  /** Pull toward the camera to sit on coplanar ground (roads, markings). */
  offset?: number;
}

function surfaceMaterial(o: SurfaceMatOpts): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  mat.envMapIntensity = o.envIntensity ?? 1;
  if (o.offset) {
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -o.offset;
    mat.polygonOffsetUnits = -o.offset * 2;
  }
  const tex = surfaceTextures();
  const flash = o.flash ?? { value: new Vector2(0, 0) };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSurfAlbedo = { value: tex.albedo };
    shader.uniforms.uSurfNormal = { value: tex.normal };
    shader.uniforms.uGlow = o.glow as IUniform<number>;
    shader.uniforms.uGlowStrength = { value: o.glowStrength };
    shader.uniforms.uWarm = WARM;
    shader.uniforms.uFlash = flash;
    shader.uniforms.uNormalScale = { value: o.normalScale ?? 1 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_HEAD}`)
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n vGlow = glow; vLayer = surf.x; vRough = surf.y; vMetal = surf.z; vSurfUv = suv;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_HEAD}`)
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         sDet = texture(uSurfAlbedo, vec3(vSurfUv, vLayer));
         diffuseColor.rgb *= sDet.rgb * ${DETAIL_GAIN.toFixed(3)};`,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(vRough, 0.05, sDet.a);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix(vMetal, 0.25, sDet.a);')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
         {
           vec3 sn = texture(uSurfNormal, vec3(vSurfUv, vLayer)).xyz * 2.0 - 1.0;
           sn.xy *= uNormalScale;
           normal = surfPerturb(-vViewPosition, normal, sn, vSurfUv);
         }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         {
           float gAbs = abs(vGlow);
           float on = gAbs > 0.001 ? smoothstep(1.0 - uGlow, 1.05 - uGlow, gAbs) : 0.0;
           float mask = (vLayer > 12.5 && vLayer < 14.5) ? sDet.a : 1.0;
           vec3 gCol = vGlow > 0.0 ? uWarm * (0.8 + 0.4 * fract(gAbs * 37.0)) : diffuseColor.rgb * 1.6;
           if (vGlow < -1.5) {
             on = vGlow < -2.5 ? uFlash.y : uFlash.x;
             mask = 1.0;
             gCol = diffuseColor.rgb * 2.4;
           }
           totalEmissiveRadiance += gCol * on * mask * uGlowStrength * (vGlow > 0.0 ? 0.42 : 1.0);
         }`,
      );
  };
  mat.customProgramCacheKey = () => 'surface-v1';
  return mat;
}

let shared: MeshStandardMaterial | null = null;

/** The one material for static city geometry and props. */
export function worldMaterial(): MeshStandardMaterial {
  if (!shared) shared = surfaceMaterial({ glow: NIGHT, glowStrength: 2.4 });
  return shared;
}

let decal: MeshStandardMaterial | null = null;

/** Same look as worldMaterial, drawn over the terrain without z-fighting. */
export function decalMaterial(): MeshStandardMaterial {
  if (!decal) decal = surfaceMaterial({ glow: NIGHT, glowStrength: 2.4, offset: 2 });
  return decal;
}

/** Per-vehicle material: its own headlight and beacon uniforms. */
export function vehicleMaterial(lights: GlowUniform, flash?: { value: Vector2 }): MeshStandardMaterial {
  return surfaceMaterial({ glow: lights, glowStrength: 3, flash, normalScale: 0.5, envIntensity: 1.2 });
}
