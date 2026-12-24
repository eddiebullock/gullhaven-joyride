// Ground material: blends sand, grass, rock and paving from the procedural
// texture array by per-vertex weights. Flat layers are projected from above,
// rock is projected from the side (two planes) so cliffs do not stretch.

import { MeshStandardMaterial } from 'three';
import { DETAIL_GAIN, SURF, surfaceTextures } from './textures';

let shared: MeshStandardMaterial | null = null;

export function terrainMaterial(): MeshStandardMaterial {
  if (shared) return shared;
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  const tex = surfaceTextures();
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSurfAlbedo = { value: tex.albedo };
    shader.uniforms.uSurfNormal = { value: tex.normal };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         attribute vec4 tw;
         varying vec4 vTW;
         varying vec3 vWPos;
         varying vec3 vWNor;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vTW = tw;
         vWPos = (modelMatrix * vec4(position, 1.0)).xyz;
         vWNor = normalize(mat3(modelMatrix) * normal);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2DArray uSurfAlbedo;
         uniform sampler2DArray uSurfNormal;
         varying vec4 vTW;
         varying vec3 vWPos;
         varying vec3 vWNor;
         vec3 tDetail;
         vec3 tNormalW;
         float tRough;
         vec3 nTap(vec2 uv, float layer) { return texture(uSurfNormal, vec3(uv, layer)).xyz * 2.0 - 1.0; }
         void terrainSample() {
           vec4 w = vTW / max(1e-3, vTW.x + vTW.y + vTW.z + vTW.w);
           vec2 uvTop = vWPos.xz;
           vec3 N = normalize(vWNor);
           vec3 alb = vec3(0.0);
           vec3 nTop = vec3(0.0);
           if (w.x > 0.01) {
             vec2 uv = uvTop / 4.0;
             alb += texture(uSurfAlbedo, vec3(uv, ${SURF.sand}.0)).rgb * w.x;
             nTop += nTap(uv, ${SURF.sand}.0) * w.x;
           }
           if (w.y > 0.01) {
             vec2 uv = uvTop / 4.0;
             // second, larger tap breaks up tiling on big lawns
             vec3 a = texture(uSurfAlbedo, vec3(uv, ${SURF.grass}.0)).rgb;
             vec3 b = texture(uSurfAlbedo, vec3(uv * 0.21 + 0.37, ${SURF.grass}.0)).rgb;
             alb += mix(a, a * b * 1.35, 0.5) * w.y;
             nTop += nTap(uv, ${SURF.grass}.0) * w.y;
           }
           if (w.w > 0.01) {
             vec2 uv = uvTop / 3.0;
             alb += texture(uSurfAlbedo, vec3(uv, ${SURF.pavement}.0)).rgb * w.w;
             nTop += nTap(uv, ${SURF.pavement}.0) * w.w;
           }
           vec3 wTop = vec3(nTop.x, 0.0, nTop.y) + N * max(0.0, nTop.z);
           vec3 wRock = vec3(0.0);
           if (w.z > 0.01) {
             float bx = abs(N.x) / max(1e-3, abs(N.x) + abs(N.z));
             vec2 uvX = vec2(vWPos.z, vWPos.y) / 7.0;
             vec2 uvZ = vec2(vWPos.x, vWPos.y) / 7.0;
             vec3 ax = texture(uSurfAlbedo, vec3(uvX, ${SURF.rock}.0)).rgb;
             vec3 az = texture(uSurfAlbedo, vec3(uvZ, ${SURF.rock}.0)).rgb;
             alb += mix(az, ax, bx) * w.z;
             vec3 nx = nTap(uvX, ${SURF.rock}.0);
             vec3 nz = nTap(uvZ, ${SURF.rock}.0);
             vec3 wx = vec3(0.0, nx.y, nx.x) + N * nx.z;
             vec3 wz = vec3(nz.x, nz.y, 0.0) + N * nz.z;
             wRock = mix(wz, wx, bx) * w.z;
           }
           tDetail = alb * ${DETAIL_GAIN.toFixed(3)};
           tNormalW = normalize(wTop * (1.0 - w.z) + wRock + N * 0.001);
           // the tide line: darker, glossy wet sand
           float wet = (1.0 - smoothstep(0.25, 0.9, vWPos.y)) * w.x;
           tDetail *= 1.0 - wet * 0.32;
           tRough = mix(0.94, 0.38, wet);
         }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         terrainSample();
         diffuseColor.rgb *= tDetail;`,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = tRough;')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
         normal = normalize((viewMatrix * vec4(tNormalW, 0.0)).xyz);`,
      );
  };
  mat.customProgramCacheKey = () => 'terrain-v1';
  shared = mat;
  return mat;
}
