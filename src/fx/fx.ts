// Effects: skid marks, tyre smoke, sparks, splashes, dust and debris puffs.
// Every system is a fixed-size ring buffer drawn in one call.

import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  Mesh,
  NormalBlending,
  Points,
  ShaderMaterial,
  type Blending,
} from 'three';

interface SystemOpts {
  cap: number;
  blending: Blending;
  gravity: number;
  drag: number;
  /** Size growth per second (multiplier on start size). */
  grow: number;
  /** Fade in over this fraction of life. */
  fadeIn: number;
}

class Particles {
  readonly points: Points;
  private pos: Float32Array;
  private vel: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private size0: Float32Array;
  private alpha: Float32Array;
  private life: Float32Array;
  private age: Float32Array;
  private next = 0;
  private live = 0;
  private geo: BufferGeometry;
  readonly mat: ShaderMaterial;

  constructor(private o: SystemOpts) {
    const n = o.cap;
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.col = new Float32Array(n * 3);
    this.size = new Float32Array(n);
    this.size0 = new Float32Array(n);
    this.alpha = new Float32Array(n);
    this.life = new Float32Array(n);
    this.age = new Float32Array(n).fill(1e9);
    const g = new BufferGeometry();
    const attr = (a: Float32Array, k: number) => {
      const b = new BufferAttribute(a, k);
      b.setUsage(DynamicDrawUsage);
      return b;
    };
    g.setAttribute('position', attr(this.pos, 3));
    g.setAttribute('color', attr(this.col, 3));
    g.setAttribute('size', attr(this.size, 1));
    g.setAttribute('alpha', attr(this.alpha, 1));
    this.geo = g;
    this.mat = new ShaderMaterial({
      uniforms: { uScale: { value: 400 }, uLight: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: o.blending,
      vertexShader: /* glsl */ `
        attribute float size;
        attribute float alpha;
        attribute vec3 color;
        uniform float uScale;
        varying float vA;
        varying vec3 vC;
        void main() {
          vA = alpha;
          vC = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = alpha > 0.0 ? size * uScale / max(0.5, -mv.z) : 0.0;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uLight;
        varying float vA;
        varying vec3 vC;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = dot(d, d) * 4.0;
          if (r > 1.0) discard;
          float a = (1.0 - r) * (1.0 - r) * vA;
          gl_FragColor = vec4(vC * (${o.blending === AdditiveBlending ? 'a' : 'uLight'}), a);
        }`,
    });
    this.points = new Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, c: Color): void {
    const i = this.next;
    this.next = (this.next + 1) % this.o.cap;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.col[i * 3] = c.r;
    this.col[i * 3 + 1] = c.g;
    this.col[i * 3 + 2] = c.b;
    this.size0[i] = size;
    this.size[i] = size;
    this.life[i] = life;
    this.age[i] = 0;
    this.live = Math.min(this.o.cap, this.live + 1);
  }

  update(dt: number): void {
    const o = this.o;
    const n = o.cap;
    const drag = Math.exp(-o.drag * dt);
    let any = false;
    for (let i = 0; i < n; i++) {
      const age = (this.age[i]! += dt);
      const life = this.life[i]!;
      if (age >= life) {
        this.alpha[i] = 0;
        continue;
      }
      any = true;
      const k = i * 3;
      this.vel[k] = this.vel[k]! * drag;
      this.vel[k + 1] = this.vel[k + 1]! * drag - o.gravity * dt;
      this.vel[k + 2] = this.vel[k + 2]! * drag;
      this.pos[k] = this.pos[k]! + this.vel[k]! * dt;
      this.pos[k + 1] = this.pos[k + 1]! + this.vel[k + 1]! * dt;
      this.pos[k + 2] = this.pos[k + 2]! + this.vel[k + 2]! * dt;
      const t = age / life;
      const fade = o.fadeIn > 0 ? Math.min(1, t / o.fadeIn) : 1;
      this.alpha[i] = fade * (1 - t) * (1 - t * 0.3);
      this.size[i] = this.size0[i]! * (1 + o.grow * age);
    }
    this.points.visible = any;
    if (!any) return;
    for (const name of ['position', 'color', 'size', 'alpha']) this.geo.getAttribute(name).needsUpdate = true;
  }

  setLight(l: number): void {
    this.mat.uniforms.uLight!.value = l;
  }

  setScale(s: number): void {
    this.mat.uniforms.uScale!.value = s;
  }
}

/** Dark tyre tracks laid as quads in a ring buffer. */
class SkidMarks {
  readonly mesh: Mesh;
  private pos: Float32Array;
  private alpha: Float32Array;
  private next = 0;
  private geo: BufferGeometry;
  private last = new Map<string, { x: number; y: number; z: number; rx: number; rz: number; age: number }>();
  private dirty = false;

  constructor(private cap = 2400) {
    this.pos = new Float32Array(cap * 6 * 3);
    this.alpha = new Float32Array(cap * 6);
    const g = new BufferGeometry();
    const p = new BufferAttribute(this.pos, 3);
    p.setUsage(DynamicDrawUsage);
    const a = new BufferAttribute(this.alpha, 1);
    a.setUsage(DynamicDrawUsage);
    g.setAttribute('position', p);
    g.setAttribute('alpha', a);
    this.geo = g;
    const mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -12,
      vertexShader: /* glsl */ `
        attribute float alpha;
        varying float vA;
        void main() { vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying float vA;
        void main() { gl_FragColor = vec4(0.03, 0.03, 0.035, vA * 0.7); }`,
    });
    this.mesh = new Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  /** Continue (or start) the track for one wheel. */
  mark(key: string, x: number, y: number, z: number, dirX: number, dirZ: number, width: number, strength: number): void {
    const l = Math.hypot(dirX, dirZ) || 1;
    const rx = (-dirZ / l) * width * 0.5;
    const rz = (dirX / l) * width * 0.5;
    const prev = this.last.get(key);
    // sit above the road ribbon, which is drawn a few centimetres over the physics ground
    const yy = y + 0.065;
    if (prev && prev.age < 0.12 && (prev.x - x) ** 2 + (prev.z - z) ** 2 < 4) {
      if ((prev.x - x) ** 2 + (prev.z - z) ** 2 < 0.04) return;
      const i = this.next;
      this.next = (this.next + 1) % this.cap;
      // wound to face up (counter-clockwise seen from above)
      const v = [
        prev.x - prev.rx, prev.y, prev.z - prev.rz,
        x + rx, yy, z + rz,
        x - rx, yy, z - rz,
        prev.x - prev.rx, prev.y, prev.z - prev.rz,
        prev.x + prev.rx, prev.y, prev.z + prev.rz,
        x + rx, yy, z + rz,
      ];
      this.pos.set(v, i * 18);
      for (let k = 0; k < 6; k++) this.alpha[i * 6 + k] = 0.35 + 0.65 * Math.min(1, strength);
      this.dirty = true;
    }
    this.last.set(key, { x, y: yy, z, rx, rz, age: 0 });
  }

  update(dt: number): void {
    for (const [k, v] of this.last) {
      v.age += dt;
      if (v.age > 1) this.last.delete(k);
    }
    if (this.dirty) {
      this.geo.getAttribute('position').needsUpdate = true;
      this.geo.getAttribute('alpha').needsUpdate = true;
      this.dirty = false;
    }
  }
}

const SMOKE = new Color(0.86, 0.84, 0.8);
const DUST = new Color(0.78, 0.68, 0.52);
const SPARK = new Color(1.0, 0.62, 0.22);
const SPLASH = new Color(0.88, 0.95, 1.0);
const DEBRIS = new Color(0.55, 0.5, 0.45);
const FIRE = new Color(1.7, 0.72, 0.18);
const FLAME_CORE = new Color(2.2, 1.6, 0.5);
const FEATHER = new Color(0.96, 0.95, 0.92);
const FEATHER_GREY = new Color(0.62, 0.66, 0.7);
const _c = new Color();

export class Fx {
  readonly root = new Group();
  private smoke = new Particles({ cap: 500, blending: NormalBlending, gravity: -0.6, drag: 1.2, grow: 1.6, fadeIn: 0.12 });
  private sparks = new Particles({ cap: 300, blending: AdditiveBlending, gravity: 14, drag: 0.6, grow: -0.6, fadeIn: 0 });
  private water = new Particles({ cap: 600, blending: NormalBlending, gravity: 12, drag: 0.4, grow: 0.6, fadeIn: 0 });
  private fire = new Particles({ cap: 360, blending: NormalBlending, gravity: -3, drag: 1.5, grow: 0.5, fadeIn: 0.05 });
  private featherPs = new Particles({ cap: 160, blending: NormalBlending, gravity: 1.4, drag: 2.6, grow: 0, fadeIn: 0 });
  readonly skids = new SkidMarks();
  /** Multiplier on particle counts (quality). */
  budget = 1;

  constructor() {
    this.root.add(this.skids.mesh, this.smoke.points, this.water.points, this.sparks.points, this.fire.points, this.featherPs.points);
  }

  /** Brightness of unlit particles (smoke, spray): dimmer at night. */
  setLight(l: number): void {
    this.smoke.setLight(l);
    this.water.setLight(l);
    this.featherPs.setLight(l);
  }

  setViewportHeight(h: number, fovDeg: number): void {
    const s = h / (2 * Math.tan((fovDeg * Math.PI) / 360));
    for (const p of [this.smoke, this.sparks, this.water, this.fire, this.featherPs]) p.setScale(s);
  }

  tyreSmoke(x: number, y: number, z: number, vx: number, vz: number, amount: number): void {
    const n = amount * this.budget * 1.6;
    for (let i = 0; i < 2; i++) {
      if (Math.random() > n - i) return;
      const shade = 0.9 + Math.random() * 0.12;
      _c.setRGB(SMOKE.r * shade, SMOKE.g * shade, SMOKE.b * shade);
      this.smoke.emit(
        x + (Math.random() - 0.5) * 0.4,
        y + 0.1,
        z + (Math.random() - 0.5) * 0.4,
        vx * 0.15 + (Math.random() - 0.5) * 1.4,
        0.5 + Math.random() * 0.9,
        vz * 0.15 + (Math.random() - 0.5) * 1.4,
        1.2 + Math.random() * 1.2,
        0.4 + Math.random() * 0.3,
        _c,
      );
    }
  }

  dust(x: number, y: number, z: number, amount: number): void {
    if (Math.random() > amount * this.budget) return;
    this.smoke.emit(x, y + 0.1, z, (Math.random() - 0.5) * 1.5, 0.5 + Math.random() * 0.6, (Math.random() - 0.5) * 1.5, 1.0 + Math.random() * 0.6, 0.6, DUST);
  }

  /** Burst of sparks and a puff of grit at an impact. */
  impact(x: number, y: number, z: number, intensity: number): void {
    const n = Math.round(Math.min(40, 6 + intensity * 10) * this.budget);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 3 + Math.random() * 7 * Math.min(2, intensity);
      this.sparks.emit(x, y, z, Math.cos(a) * sp, 2 + Math.random() * 5, Math.sin(a) * sp, 0.25 + Math.random() * 0.4, 0.09 + Math.random() * 0.06, SPARK);
    }
    const m = Math.round(Math.min(10, 2 + intensity * 3) * this.budget);
    for (let i = 0; i < m; i++) {
      this.smoke.emit(x, y, z, (Math.random() - 0.5) * 3, Math.random() * 2, (Math.random() - 0.5) * 3, 0.8 + Math.random() * 0.6, 0.5 + Math.random() * 0.4, DEBRIS);
    }
  }

  /** Crown of spray where something hits the water. */
  splash(x: number, z: number, size: number): void {
    const n = Math.round(Math.min(140, 30 + size * 30) * this.budget);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random();
      const sp = (1.5 + r * 4) * Math.min(2.5, 0.6 + size * 0.5);
      this.water.emit(x + Math.cos(a) * r, 0.1, z + Math.sin(a) * r, Math.cos(a) * sp, 4 + Math.random() * 6 * Math.min(2, size), Math.sin(a) * sp, 0.7 + Math.random() * 0.6, 0.1 + Math.random() * 0.14, SPLASH);
    }
    // a low ring of mist
    const m = Math.round(10 * this.budget);
    for (let i = 0; i < m; i++) {
      const a = (i / m) * Math.PI * 2;
      this.smoke.emit(x + Math.cos(a) * 1.2, 0.2, z + Math.sin(a) * 1.2, Math.cos(a) * 2.5, 0.8 + Math.random(), Math.sin(a) * 2.5, 1.0 + Math.random() * 0.6, 0.9, SPLASH);
    }
  }

  /** A boat's wake: a few droplets thrown up and out to both sides behind it. */
  spray(x: number, z: number, vx: number, vz: number, amount: number): void {
    const sp = Math.hypot(vx, vz) || 1;
    const px = -vz / sp;
    const pz = vx / sp;
    const n = Math.round(Math.min(4, amount * 2.5) * this.budget);
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1;
      const out = 1.5 + Math.random() * 2.5;
      this.water.emit(
        x + px * side * 0.6,
        0.15,
        z + pz * side * 0.6,
        vx * 0.25 + px * side * out,
        1.2 + Math.random() * 2.4 * amount,
        vz * 0.25 + pz * side * out,
        0.45 + Math.random() * 0.4,
        0.07 + Math.random() * 0.08,
        SPLASH,
      );
    }
  }

  /** Flames and black smoke from a wrecked car (for burning vehicles). */
  burn(x: number, y: number, z: number, amount: number): void {
    for (let i = 0; i < 2; i++) {
      if (Math.random() > amount * this.budget) break;
      const core = Math.random() < 0.35;
      this.fire.emit(
        x + (Math.random() - 0.5) * 0.9,
        y,
        z + (Math.random() - 0.5) * 0.9,
        (Math.random() - 0.5) * 0.5,
        1.5 + Math.random() * 1.8,
        (Math.random() - 0.5) * 0.5,
        0.45 + Math.random() * 0.4,
        core ? 0.35 + Math.random() * 0.2 : 0.55 + Math.random() * 0.45,
        core ? FLAME_CORE : FIRE,
      );
    }
    if (Math.random() < amount * 0.6 * this.budget) {
      _c.setRGB(0.12, 0.11, 0.1);
      this.smoke.emit(x, y + 0.8, z, (Math.random() - 0.5) * 0.8, 1.5 + Math.random(), (Math.random() - 0.5) * 0.8, 2.5 + Math.random() * 1.5, 1.0, _c);
    }
  }

  /** A burst of white and grey feathers (a gull clipped by a car). */
  feathers(x: number, y: number, z: number): void {
    const n = Math.round(22 * Math.max(0.5, this.budget));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1 + Math.random() * 3.5;
      _c.copy(Math.random() < 0.7 ? FEATHER : FEATHER_GREY);
      this.featherPs.emit(x, y, z, Math.cos(a) * sp, 0.5 + Math.random() * 3, Math.sin(a) * sp, 1.6 + Math.random() * 1.4, 0.1 + Math.random() * 0.08, _c);
    }
  }

  /** A puff of grey smoke from a damaged engine. */
  smokePuff(x: number, y: number, z: number, shade: number, size: number): void {
    if (Math.random() > this.budget) return;
    _c.setRGB(shade + 0.1, shade + 0.09, shade + 0.08);
    this.smoke.emit(
      x + (Math.random() - 0.5) * 0.4,
      y,
      z + (Math.random() - 0.5) * 0.4,
      (Math.random() - 0.5) * 0.6,
      1.2 + Math.random() * 0.8,
      (Math.random() - 0.5) * 0.6,
      1.6 + Math.random(),
      size * (0.7 + Math.random() * 0.5),
      _c,
    );
  }

  /** Big boom: fireball, sparks and smoke. */
  explosion(x: number, y: number, z: number): void {
    for (let i = 0; i < 60 * this.budget; i++) {
      const a = Math.random() * Math.PI * 2;
      const e = Math.random() * Math.PI * 0.5;
      const sp = 3 + Math.random() * 9;
      this.fire.emit(x, y + 0.5, z, Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + 2, Math.sin(a) * Math.cos(e) * sp, 0.5 + Math.random() * 0.5, 1.2 + Math.random(), FIRE);
    }
    this.impact(x, y + 0.5, z, 4);
    for (let i = 0; i < 25 * this.budget; i++) {
      _c.setRGB(0.15, 0.13, 0.12);
      this.smoke.emit(x, y + 1, z, (Math.random() - 0.5) * 6, 2 + Math.random() * 4, (Math.random() - 0.5) * 6, 2.5 + Math.random() * 2, 1.6 + Math.random(), _c);
    }
  }

  update(dt: number): void {
    this.smoke.update(dt);
    this.sparks.update(dt);
    this.water.update(dt);
    this.fire.update(dt);
    this.featherPs.update(dt);
    this.skids.update(dt);
  }
}
