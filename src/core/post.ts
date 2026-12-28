// Post-processing: bloom on the HDR image, then tone mapping, then a
// cinematic grade (split toning, saturation, contrast, vignette, fine grain).
// Low quality renders straight to the screen instead.

import { HalfFloatType, UniformsUtils, Vector2, WebGLRenderTarget, type Camera, type Scene, type WebGLRenderer } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

const GRADE_UNIFORMS = {
  uTime: { value: 0 },
  uVignette: { value: 0.32 },
  uSaturation: { value: 1.12 },
  uContrast: { value: 1.08 },
  uWarmth: { value: 0.06 },
  uGrain: { value: 0.025 },
  uFlash: { value: 0 },
};

const GRADE_PARS = /* glsl */ `
  uniform float uTime, uVignette, uSaturation, uContrast, uWarmth, uGrain, uFlash;
  float gradeRand(vec2 co) { return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }
`;

/** Runs on the tone-mapped, sRGB-encoded colour, last thing before the screen. */
const GRADE_MAIN = /* glsl */ `
  {
    vec3 c = gl_FragColor.rgb;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    // split toning: teal shadows, warm highlights
    vec3 shadowTint = vec3(-0.02, 0.01, 0.035);
    vec3 highTint = vec3(0.05, 0.02, -0.035);
    c += mix(shadowTint, highTint, smoothstep(0.15, 0.75, l)) * uWarmth * 8.0 * (1.0 - abs(l - 0.5));
    // saturation and contrast around mid grey
    c = mix(vec3(l), c, uSaturation);
    c = (c - 0.5) * uContrast + 0.5;
    // vignette
    vec2 d = vUv - 0.5;
    float v = 1.0 - dot(d, d) * uVignette * 2.2;
    c *= clamp(v, 0.0, 1.0);
    // grain
    c += (gradeRand(vUv * 731.0 + uTime) - 0.5) * uGrain;
    c = mix(c, vec3(1.0), uFlash);
    gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
  }
`;

/**
 * three's output pass (tone mapping and sRGB) with the grade on the end, so
 * the two cost one full-screen draw instead of two.
 */
class GradedOutputPass extends OutputPass {
  constructor() {
    super();
    Object.assign(this.uniforms, UniformsUtils.clone(GRADE_UNIFORMS));
    const src = this.material.fragmentShader;
    const end = src.lastIndexOf('}');
    this.material.fragmentShader = src
      .slice(0, end)
      .replace('varying vec2 vUv;', `varying vec2 vUv;\n${GRADE_PARS}`)
      .concat(GRADE_MAIN, '}');
    if (!this.material.fragmentShader.includes('gradeRand(vec2')) throw new Error('grade: output shader changed shape');
  }
}

export class Post {
  composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private grade: GradedOutputPass | null = null;
  enabled = false;
  /** Brief white flash (camera shutter, explosions). */
  flash = 0;

  constructor(
    private renderer: WebGLRenderer,
    private scene: Scene,
    private camera: Camera,
    /** MSAA samples on the post target (phones use fewer). */
    private samples = 4,
  ) {}

  /** The target the scene is drawn into: the post chain's when it is on, else the screen. */
  get target(): WebGLRenderTarget | null {
    return this.enabled && this.composer ? this.composer.renderTarget1 : null;
  }

  /** `cssGrade`: without post, warm the picture with a cheap CSS filter instead. */
  setEnabled(on: boolean, bloom: boolean, cssGrade = true): void {
    this.enabled = on;
    if (!on) {
      this.renderer.domElement.style.filter = cssGrade ? 'saturate(1.12) contrast(1.06)' : '';
      return;
    }
    this.renderer.domElement.style.filter = '';
    if (!this.composer) this.build();
    if (this.bloom) this.bloom.enabled = bloom;
  }

  private build(): void {
    const size = this.renderer.getDrawingBufferSize(new Vector2());
    const target = new WebGLRenderTarget(size.x, size.y, { type: HalfFloatType, samples: this.samples });
    const composer = new EffectComposer(this.renderer, target);
    composer.addPass(new RenderPass(this.scene, this.camera));
    const bloom = new UnrealBloomPass(new Vector2(size.x / 2, size.y / 2), 0.55, 0.5, 1.05);
    composer.addPass(bloom);
    const grade = new GradedOutputPass();
    composer.addPass(grade);
    this.composer = composer;
    this.bloom = bloom;
    this.grade = grade;
  }

  /** Night needs a softer threshold so lamps and windows glow. */
  setNight(night: number): void {
    if (!this.bloom) return;
    this.bloom.threshold = 1.25 - night * 0.45;
    this.bloom.strength = 0.3 + night * 0.3;
  }

  setSize(w: number, h: number, pixelRatio: number): void {
    if (!this.composer) return;
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
  }

  render(dt: number): void {
    if (this.enabled && this.composer) {
      if (this.grade) {
        const u = this.grade.uniforms as Record<string, { value: number }>;
        u.uTime!.value = (u.uTime!.value + dt) % 100;
        u.uFlash!.value = this.flash;
      }
      this.flash = Math.max(0, this.flash - dt * 3);
      this.composer.render(dt);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }
}
