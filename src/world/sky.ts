// Sky dome, sun and moon light, hemisphere fill, fog and the day cycle.

import {
  BackSide,
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  Mesh,
  Object3D,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type Scene,
} from 'three';
import { PALETTE } from '../config/palette';
import { WORLD } from '../config/tuning';
import { NIGHT } from './materials';

interface Key {
  e: number;
  top: number;
  hor: number;
  sun: number;
  sunI: number;
  hemiSky: number;
  hemiGround: number;
  hemiI: number;
  fog: number;
  night: number;
}

// Keyframes by sun elevation (sine of altitude).
const KEYS: Key[] = [
  { e: -0.4, top: PALETTE.skyNightTop, hor: PALETTE.skyNightHorizon, sun: PALETTE.moon, sunI: 0.55, hemiSky: 0x5a6fa8, hemiGround: 0x1a2236, hemiI: 0.9, fog: 0x1a2742, night: 1 },
  { e: -0.12, top: 0x1d2a52, hor: 0x3a3f66, sun: PALETTE.moon, sunI: 0.35, hemiSky: 0x5c6aa0, hemiGround: 0x2a2436, hemiI: 0.85, fog: 0x2e3558, night: 1 },
  { e: -0.02, top: PALETTE.skyDuskTop, hor: PALETTE.skyDuskHorizon, sun: 0xff7a50, sunI: 0.25, hemiSky: 0x7a6ea8, hemiGround: 0x4a3036, hemiI: 0.8, fog: 0x8a6070, night: 0.75 },
  { e: 0.05, top: PALETTE.skyGoldenTop, hor: 0xf4a86e, sun: 0xff9448, sunI: 2.2, hemiSky: 0x9fb4d8, hemiGround: 0x8a5e44, hemiI: 0.85, fog: 0xe8b088, night: 0.3 },
  { e: 0.16, top: PALETTE.skyGoldenTop, hor: PALETTE.skyGoldenHorizon, sun: 0xffbb6e, sunI: 3.0, hemiSky: 0xa8c6e0, hemiGround: 0x9a7a5a, hemiI: 0.95, fog: 0xf0d0a8, night: 0 },
  { e: 0.42, top: PALETTE.skyDayTop, hor: PALETTE.skyDayHorizon, sun: PALETTE.sunDay, sunI: 3.1, hemiSky: 0xbfe0ee, hemiGround: 0x9c8e70, hemiI: 1.05, fog: 0xcfe6e6, night: 0 },
  { e: 1.0, top: 0x5aa8d4, hor: 0xc4e4e8, sun: PALETTE.sunDay, sunI: 3.2, hemiSky: 0xc4e4f0, hemiGround: 0x9c8e70, hemiI: 1.1, fog: 0xc8e2e6, night: 0 },
];

const _ca = new Color();
const _cb = new Color();

function lerpHex(out: Color, a: number, b: number, t: number): Color {
  _ca.set(a);
  _cb.set(b);
  return out.copy(_ca).lerp(_cb, t);
}

export class Sky {
  /** 0..1, 0 = midnight, 0.5 = noon. */
  time: number = WORLD.startTime;
  /** Seconds per full day. */
  dayLength: number = WORLD.dayLength;
  paused = false;
  readonly sunDir = new Vector3();
  readonly light: DirectionalLight;
  readonly hemi: HemisphereLight;
  readonly fog: Fog;
  readonly dome: Mesh;
  night = 0;
  /** Sun elevation, sine of altitude. */
  elevation = 0;
  private uniforms;
  private target = new Object3D();
  private shadowRange = 55;

  constructor(scene: Scene) {
    this.uniforms = {
      uTop: { value: new Color() },
      uHorizon: { value: new Color() },
      uBottom: { value: new Color() },
      uSunDir: { value: new Vector3(0, 1, 0) },
      uSunColor: { value: new Color() },
      uNight: { value: 0 },
      uSunVis: { value: 1 },
    };
    const mat = new ShaderMaterial({
      uniforms: this.uniforms,
      side: BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uBottom;
        uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uNight; uniform float uSunVis;
        varying vec3 vDir;
        float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 col = mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.55));
          col = mix(col, uBottom, smoothstep(0.0, -0.12, h));
          float sd = max(dot(d, uSunDir), 0.0);
          col += uSunColor * uSunVis * (pow(sd, 1200.0) * 8.0 + pow(sd, 90.0) * 0.6 + pow(sd, 8.0) * 0.22);
          // moon disc opposite the sun
          float md = max(dot(d, -uSunDir), 0.0);
          col += vec3(0.85, 0.9, 1.0) * uNight * (pow(md, 2400.0) * 3.0 + pow(md, 60.0) * 0.08);
          if (uNight > 0.01 && h > 0.0) {
            vec3 cell = floor(d * 260.0);
            float n = hash(cell);
            float tw = 0.6 + 0.4 * sin(n * 400.0);
            col += step(0.9965, n) * uNight * smoothstep(0.02, 0.25, h) * tw * vec3(1.0, 0.96, 0.9);
          }
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.dome = new Mesh(new SphereGeometry(900, 24, 16), mat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    scene.add(this.dome);

    this.light = new DirectionalLight(0xffffff, 3);
    this.light.castShadow = true;
    this.light.shadow.mapSize.set(2048, 2048);
    this.light.shadow.bias = -0.0004;
    this.light.shadow.normalBias = 0.04;
    this.setShadowRange(55);
    this.light.target = this.target;
    scene.add(this.light, this.target);

    this.hemi = new HemisphereLight(0xffffff, 0x888888, 1);
    scene.add(this.hemi);

    this.fog = new Fog(0xcfe6e6, 160, 760);
    scene.fog = this.fog;
    this.apply();
  }

  setShadowRange(range: number): void {
    this.shadowRange = range;
    const cam = this.light.shadow.camera;
    cam.left = -range;
    cam.right = range;
    cam.top = range;
    cam.bottom = -range;
    cam.near = 1;
    cam.far = 420;
    cam.updateProjectionMatrix();
  }

  setShadowMapSize(size: number): void {
    if (this.light.shadow.mapSize.x === size) return;
    this.light.shadow.mapSize.set(size, size);
    this.light.shadow.map?.dispose();
    this.light.shadow.map = null;
  }

  setTime(t: number): void {
    this.time = ((t % 1) + 1) % 1;
    this.apply();
  }

  update(dt: number, focus: Vector3, cameraPos: Vector3): void {
    if (!this.paused) this.time = (this.time + dt / this.dayLength) % 1;
    this.apply();
    this.dome.position.copy(cameraPos);

    // Shadow box follows the focus, snapped to texels to stop shimmering.
    const texel = (this.shadowRange * 2) / this.light.shadow.mapSize.x;
    const fx = Math.round(focus.x / texel) * texel;
    const fz = Math.round(focus.z / texel) * texel;
    this.target.position.set(fx, focus.y, fz);
    const L = this.elevation > -0.04 ? this.sunDir : _moon.copy(this.sunDir).negate().setY(Math.abs(this.sunDir.y) + 0.35).normalize();
    this.light.position.set(fx + L.x * 200, focus.y + L.y * 200, fz + L.z * 200);
    this.target.updateMatrixWorld();
  }

  private apply(): void {
    // Sun path: rises in the east (+x), sets in the west (-x) over the sea, arcs through the south.
    const ang = (this.time - 0.25) * Math.PI * 2;
    const elev = Math.sin(ang);
    this.elevation = elev;
    const alt = elev * 1.05; // radians-ish, max ~60 degrees
    const az = Math.cos(ang);
    this.sunDir.set(az, Math.sin(alt) * 0.95 + 0.02, 0.45).normalize();

    let i = 0;
    while (i < KEYS.length - 2 && elev > KEYS[i + 1]!.e) i++;
    const a = KEYS[i]!;
    const b = KEYS[i + 1]!;
    const t = Math.min(1, Math.max(0, (elev - a.e) / (b.e - a.e)));
    const u = this.uniforms;
    lerpHex(u.uTop.value, a.top, b.top, t);
    lerpHex(u.uHorizon.value, a.hor, b.hor, t);
    lerpHex(this.fog.color, a.fog, b.fog, t);
    u.uBottom.value.copy(this.fog.color);
    lerpHex(this.light.color, a.sun, b.sun, t);
    u.uSunColor.value.copy(this.light.color);
    u.uSunDir.value.copy(this.sunDir);
    this.light.intensity = a.sunI + (b.sunI - a.sunI) * t;
    lerpHex(this.hemi.color, a.hemiSky, b.hemiSky, t);
    lerpHex(this.hemi.groundColor, a.hemiGround, b.hemiGround, t);
    this.hemi.intensity = a.hemiI + (b.hemiI - a.hemiI) * t;
    this.night = a.night + (b.night - a.night) * t;
    u.uNight.value = this.night;
    u.uSunVis.value = Math.min(1, Math.max(0, (elev + 0.06) / 0.1));
    NIGHT.value = this.night;
  }

  /** Clock string for the HUD, e.g. "18:20". */
  clock(): string {
    const mins = Math.floor(this.time * 24 * 60);
    return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
  }
}

const _moon = new Vector3();
