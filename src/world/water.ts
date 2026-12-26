// The sea: one large plane, coloured by depth (read from the terrain),
// with moving wave normals, shoreline foam and sky reflections.

import {
  Color,
  DataTexture,
  LinearFilter,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  RedFormat,
  UnsignedByteType,
} from 'three';
import { PALETTE } from '../config/palette';
import { SURF, surfaceTextures } from './textures';
import type { Terrain } from './terrain';

const MAX_DEPTH = 25;

export class Water {
  readonly mesh: Mesh;
  private time = { value: 0 };

  constructor(terrain: Terrain) {
    const vx = terrain.nx + 1;
    const vz = terrain.nz + 1;
    const data = new Uint8Array(vx * vz);
    for (let i = 0; i < vx * vz; i++) {
      const d = Math.min(MAX_DEPTH, Math.max(0, -terrain.heights[i]!));
      data[i] = Math.round((d / MAX_DEPTH) * 255);
    }
    const depthTex = new DataTexture(data, vx, vz, RedFormat, UnsignedByteType);
    depthTex.magFilter = LinearFilter;
    depthTex.minFilter = LinearFilter;
    depthTex.needsUpdate = true;

    const mat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.06, metalness: 0 });
    mat.envMapIntensity = 1.1;
    const tex = surfaceTextures();
    const { x0, z0, cell } = terrain;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uDepth = { value: depthTex };
      shader.uniforms.uTime = this.time;
      shader.uniforms.uNormals = { value: tex.normal };
      shader.uniforms.uShallow = { value: new Color(PALETTE.seaShallow) };
      shader.uniforms.uDeep = { value: new Color(PALETTE.seaDeep) };
      shader.uniforms.uSand = { value: new Color(PALETTE.wetSand) };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(position, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform sampler2D uDepth;
           uniform sampler2DArray uNormals;
           uniform float uTime;
           uniform vec3 uShallow, uDeep, uSand;
           varying vec3 vWPos;
           float wHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
           float wNoise(vec2 p) {
             vec2 i = floor(p); vec2 f = fract(p);
             vec2 u = f * f * (3.0 - 2.0 * f);
             return mix(mix(wHash(i), wHash(i + vec2(1, 0)), u.x), mix(wHash(i + vec2(0, 1)), wHash(i + vec2(1, 1)), u.x), u.y);
           }
           float wDepth;
           float wFoam;
           vec3 waveNormal(vec2 p, float fade) {
             vec2 g = vec2(0.0);
             // long swell rolling in from the south-west, plus chop
             const int N = 4;
             vec2 D[4]; D[0] = normalize(vec2(0.3, -1.0)); D[1] = normalize(vec2(-0.7, -0.6)); D[2] = normalize(vec2(0.9, -0.2)); D[3] = normalize(vec2(-0.2, 0.8));
             float A[4]; A[0] = 0.35; A[1] = 0.18; A[2] = 0.1; A[3] = 0.06;
             float K[4]; K[0] = 0.09; K[1] = 0.21; K[2] = 0.47; K[3] = 0.83;
             for (int i = 0; i < N; i++) {
               float w = sqrt(9.8 * K[i]);
               float ph = dot(D[i], p) * K[i] - uTime * w;
               g += D[i] * (A[i] * K[i] * cos(ph));
             }
             vec3 n1 = texture(uNormals, vec3(p / 9.0 + vec2(uTime * 0.02, uTime * 0.013), ${SURF.plaster}.0)).xyz * 2.0 - 1.0;
             vec3 n2 = texture(uNormals, vec3(p / 23.0 - vec2(uTime * 0.011, uTime * 0.017), ${SURF.plaster}.0)).xyz * 2.0 - 1.0;
             g += (n1.xy + n2.xy) * 0.18;
             g *= fade;
             return normalize(vec3(-g.x, 1.0, -g.y));
           }`,
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           {
             vec2 duv = ((vWPos.xz - vec2(${x0.toFixed(1)}, ${z0.toFixed(1)})) / ${cell.toFixed(1)} + 0.5) / vec2(${vx.toFixed(1)}, ${vz.toFixed(1)});
             float inside = step(0.0, duv.x) * step(duv.x, 1.0) * step(0.0, duv.y) * step(duv.y, 1.0);
             wDepth = mix(${MAX_DEPTH.toFixed(1)}, texture2D(uDepth, duv).r * ${MAX_DEPTH.toFixed(1)}, inside);
             float k = 1.0 - exp(-wDepth * 0.22);
             vec3 col = mix(uSand * 0.9, uShallow, smoothstep(0.0, 1.4, wDepth));
             col = mix(col, uDeep, k);
             col = mix(col, uDeep * 0.55, smoothstep(10.0, 25.0, wDepth));
             float surge = 0.6 + 0.35 * sin(uTime * 0.9 + vWPos.x * 0.04 + vWPos.z * 0.03);
             float shore = 1.0 - smoothstep(0.0, surge, wDepth);
             float n = wNoise(vWPos.xz * 0.6 + vec2(uTime * 0.35, uTime * 0.2)) * 0.6 + wNoise(vWPos.xz * 1.7 - uTime * 0.5) * 0.4;
             wFoam = smoothstep(0.5, 0.8, n * 0.7 + shore * 0.75) * shore;
             // scattered whitecaps far out
             wFoam += smoothstep(0.86, 0.97, wNoise(vWPos.xz * 0.08 + uTime * 0.05)) * smoothstep(4.0, 12.0, wDepth) * 0.35;
             diffuseColor.rgb = mix(col, vec3(0.96, 0.97, 0.95), clamp(wFoam, 0.0, 1.0));
           }`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          'float roughnessFactor = mix(roughness, 0.75, clamp(wFoam, 0.0, 1.0));',
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           {
             float dist = length(vWPos - cameraPosition);
             float fade = 1.0 / (1.0 + dist * 0.004);
             vec3 wn = waveNormal(vWPos.xz, fade * (1.0 - clamp(wFoam, 0.0, 1.0) * 0.6));
             normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
           }`,
        );
    };
    mat.customProgramCacheKey = () => 'water-v1';

    const geo = new PlaneGeometry(6000, 6000, 1, 1);
    geo.rotateX(-Math.PI / 2);
    this.mesh = new Mesh(geo, mat);
    this.mesh.position.y = 0;
    this.mesh.renderOrder = -1;
    this.mesh.name = 'sea';
  }

  update(dt: number): void {
    this.time.value = (this.time.value + dt) % 1000;
  }
}
