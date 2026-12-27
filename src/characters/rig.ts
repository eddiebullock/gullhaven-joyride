// Procedural characters: a rigidly skinned mesh (one draw call) on a small
// skeleton, built from rounded primitives, plus a pose-blending animator with
// a sprung ponytail. Smal, pedestrians and police all use this.

import { Bone, BufferAttribute, BufferGeometry, Group, Matrix4, Skeleton, SkinnedMesh, Vector3 } from 'three';
import { GeoBuilder, SURFACES, type Surface } from '../world/geo';
import { worldMaterial } from '../world/materials';

export type HairStyle = 'ponytail' | 'bob' | 'short' | 'bun' | 'cap' | 'bald';

export interface Look {
  skin: number;
  hair: number;
  hairStyle: HairStyle;
  top: number;
  /** Open jacket over the top, or 0 for none. */
  jacket: number;
  bottom: number;
  shoes: number;
  /** Uniform scale. */
  height: number;
  /** Width multiplier for the body. */
  build: number;
  /** Skirt or shorts instead of trousers. */
  legs: 'trousers' | 'shorts' | 'skirt';
  /** Police hat, sunglasses and so on. */
  extra?: 'police' | 'shades' | 'none';
}

const BONES = [
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'eyes',
  'pony0',
  'pony1',
  'pony2',
  'shoulderL',
  'elbowL',
  'handL',
  'shoulderR',
  'elbowR',
  'handR',
  'thighL',
  'kneeL',
  'footL',
  'thighR',
  'kneeR',
  'footR',
] as const;
export type BoneName = (typeof BONES)[number];

const PARENT: Record<BoneName, BoneName | null> = {
  hips: null,
  spine: 'hips',
  chest: 'spine',
  neck: 'chest',
  head: 'neck',
  eyes: 'head',
  pony0: 'head',
  pony1: 'pony0',
  pony2: 'pony1',
  shoulderL: 'chest',
  elbowL: 'shoulderL',
  handL: 'elbowL',
  shoulderR: 'chest',
  elbowR: 'shoulderR',
  handR: 'elbowR',
  thighL: 'hips',
  kneeL: 'thighL',
  footL: 'kneeL',
  thighR: 'hips',
  kneeR: 'thighR',
  footR: 'kneeR',
};

const REST: Record<BoneName, [number, number, number]> = {
  hips: [0, 0.9, 0],
  spine: [0, 0.1, 0],
  chest: [0, 0.19, 0],
  neck: [0, 0.2, 0],
  head: [0, 0.06, 0],
  eyes: [0, 0.125, 0.105],
  pony0: [0, 0.21, -0.12],
  pony1: [0, -0.15, -0.01],
  pony2: [0, -0.16, 0],
  shoulderL: [0.165, 0.15, -0.01],
  elbowL: [0, -0.27, 0],
  handL: [0, -0.24, 0],
  shoulderR: [-0.165, 0.15, -0.01],
  elbowR: [0, -0.27, 0],
  handR: [0, -0.24, 0],
  thighL: [0.092, -0.04, 0],
  kneeL: [0, -0.4, 0],
  footL: [0, -0.42, 0],
  thighR: [-0.092, -0.04, 0],
  kneeR: [0, -0.4, 0],
  footR: [0, -0.42, 0],
};

export interface Character {
  root: Group;
  mesh: SkinnedMesh;
  bones: Record<BoneName, Bone>;
  look: Look;
  /** The full body (the mesh's geometry as built). */
  near: BufferGeometry;
  /** A cheaper body for a distance, built the first time it is asked for. */
  far(): BufferGeometry;
}

const DENIM: Surface = { ...SURFACES.fabric, rough: 0.9, scale: 0.6 };
const SKIN: Surface = { ...SURFACES.plain, rough: 0.55 };
const HAIR: Surface = { ...SURFACES.fabric, rough: 0.45, scale: 0.25 };
const CLOTH: Surface = { ...SURFACES.fabric, rough: 0.85 };
const LEATHER: Surface = { ...SURFACES.plain, rough: 0.4, metal: 0.05 };

function limb(g: GeoBuilder, len: number, r0: number, r1: number, color: number, surf: Surface, seg = 9): void {
  g.cylinder(0, -len / 2, 0, r0, len, seg, color, 'y', color, r1, 0, surf);
  g.sphere(0, 0, 0, r0, r0, r0, color, surf, seg, 4);
}

/** Geometry for each bone, in that bone's local space. */
function parts(look: Look): Partial<Record<BoneName, (g: GeoBuilder) => void>> {
  const w = look.build;
  const jacket = look.jacket || look.top;
  const sleeve = look.jacket ? look.jacket : look.top;
  const hairOn = look.hairStyle !== 'bald';
  return {
    hips: (g) => {
      g.box(0, -0.03, 0, 0.29 * w, 0.17, 0.19 * w, look.bottom, { surf: DENIM, bevel: 0.05 });
      g.box(0, 0.045, 0, 0.3 * w, 0.035, 0.2 * w, 0x3a2a20, { surf: LEATHER, bevel: 0.01 });
      if (look.legs === 'skirt') g.cylinder(0, -0.12, 0, 0.2 * w, 0.22, 12, look.bottom, 'y', look.bottom, 0.15 * w, 0, CLOTH);
    },
    spine: (g) => {
      g.box(0, 0.07, -0.005, 0.25 * w, 0.15, 0.155 * w, look.top, { surf: CLOTH, bevel: 0.05, taperX: 1.08 });
      if (look.jacket) {
        // jacket body down to a ribbed hem
        for (const sx of [-1, 1]) g.box(sx * 0.095 * w, 0.08, 0.07 * w, 0.1 * w, 0.17, 0.045, look.jacket, { surf: CLOTH, bevel: 0.02, taperX: 1.1 });
        g.box(0, 0.08, -0.03 * w, 0.29 * w, 0.17, 0.13 * w, look.jacket, { surf: CLOTH, bevel: 0.04, taperX: 1.1 });
        g.box(0, 0.0, -0.005, 0.29 * w, 0.045, 0.19 * w, darker(look.jacket, 0.75), { surf: CLOTH, bevel: 0.02 });
      }
    },
    chest: (g) => {
      g.box(0, 0.1, 0, 0.3 * w, 0.25, 0.2 * w, look.top, { surf: CLOTH, bevel: 0.06, taperX: 1.18, taperZ: 0.95 });
      if (look.jacket) {
        // open jacket: two front panels, back and collar
        for (const sx of [-1, 1]) g.box(sx * 0.1 * w, 0.1, 0.085 * w, 0.11 * w, 0.27, 0.05, jacket, { surf: CLOTH, bevel: 0.02, taperX: 1.2 });
        g.box(0, 0.1, -0.03 * w, 0.32 * w, 0.27, 0.16 * w, jacket, { surf: CLOTH, bevel: 0.05, taperX: 1.16 });
        g.box(0, 0.235, -0.02, 0.24 * w, 0.06, 0.17 * w, jacket, { surf: CLOTH, bevel: 0.025 });
      }
      if (look.extra === 'police') {
        g.box(0, 0.12, 0.105 * w, 0.26 * w, 0.2, 0.02, 0xd8e84a, { surf: CLOTH, glow: 0 });
        g.box(0.07, 0.18, 0.118 * w, 0.05, 0.05, 0.01, 0xd0d0d0, { surf: SURFACES.chrome });
      }
    },
    neck: (g) => {
      g.cylinder(0, 0.04, 0, 0.048, 0.12, 8, look.skin, 'y', look.skin, 0.045, 0, SKIN);
    },
    head: (g) => {
      g.sphere(0, 0.12, 0.01, 0.112, 0.135, 0.12, look.skin, SKIN, 12, 9);
      // nose and ears
      g.box(0, 0.105, 0.128, 0.026, 0.04, 0.03, look.skin, { surf: SKIN, bevel: 0.01 });
      for (const sx of [-1, 1]) g.sphere(sx * 0.112, 0.11, 0, 0.018, 0.03, 0.022, look.skin, SKIN, 6, 4);
      // mouth
      g.box(0, 0.06, 0.122, 0.04, 0.008, 0.01, 0x9a3a3a, { surf: SKIN });
      if (hairOn) hair(g, look);
      if (look.extra === 'police') {
        g.cylinder(0, 0.24, 0, 0.13, 0.07, 14, 0x1a2238, 'y', 0x1a2238, 0.13, 0, CLOTH);
        g.cylinder(0, 0.285, -0.005, 0.135, 0.03, 14, 0x1a2238, 'y', 0x111111, 0.12, 0, CLOTH);
        g.box(0, 0.215, 0.12, 0.2, 0.012, 0.08, 0x111111, { surf: LEATHER });
        g.box(0, 0.255, 0.128, 0.03, 0.03, 0.01, 0xd8c050, { surf: SURFACES.metal });
      }
    },
    eyes: (g) => {
      for (const sx of [-1, 1]) {
        if (look.extra === 'shades') {
          g.box(sx * 0.042, 0, 0.012, 0.06, 0.03, 0.012, 0x111318, { surf: SURFACES.glass });
        } else {
          g.box(sx * 0.04, 0, 0.012, 0.022, 0.026, 0.01, 0x1a1410, { surf: SURFACES.gloss });
          g.box(sx * 0.04, 0.036, 0.006, 0.04, 0.008, 0.01, darker(look.hair), { surf: SKIN });
        }
      }
      if (look.extra === 'shades') g.box(0, 0, 0.014, 0.03, 0.008, 0.008, 0x111318, { surf: SURFACES.steel });
    },
    pony0: (g) => {
      if (look.hairStyle !== 'ponytail') return;
      g.cylinder(0, 0, 0, 0.032, 0.035, 8, 0xd8412f, 'y', 0xd8412f, 0.032, 0, CLOTH);
      g.sphere(0, -0.075, -0.005, 0.055, 0.095, 0.05, look.hair, HAIR, 8, 6);
    },
    pony1: (g) => {
      if (look.hairStyle !== 'ponytail') return;
      g.sphere(0, -0.07, 0, 0.05, 0.1, 0.046, look.hair, HAIR, 8, 6);
    },
    pony2: (g) => {
      if (look.hairStyle !== 'ponytail') return;
      g.sphere(0, -0.05, 0, 0.036, 0.09, 0.032, darker(look.hair, 0.92), HAIR, 8, 6);
    },
    shoulderL: (g) => limb(g, 0.27, 0.056 * w, 0.046 * w, sleeve, CLOTH),
    shoulderR: (g) => limb(g, 0.27, 0.056 * w, 0.046 * w, sleeve, CLOTH),
    elbowL: (g) => forearm(g, look, sleeve),
    elbowR: (g) => forearm(g, look, sleeve),
    handL: (g) => hand(g, look),
    handR: (g) => hand(g, look),
    thighL: (g) => thigh(g, look),
    thighR: (g) => thigh(g, look),
    kneeL: (g) => shin(g, look),
    kneeR: (g) => shin(g, look),
    footL: (g) => foot(g, look),
    footR: (g) => foot(g, look),
  };
}

function darker(c: number, k = 0.7): number {
  const r = Math.round(((c >> 16) & 255) * k);
  const g = Math.round(((c >> 8) & 255) * k);
  const b = Math.round((c & 255) * k);
  return (r << 16) | (g << 8) | b;
}

function hair(g: GeoBuilder, look: Look): void {
  const c = look.hair;
  const s = look.hairStyle;
  if (s === 'cap') {
    g.sphere(0, 0.15, 0, 0.122, 0.12, 0.13, look.jacket || 0xd8412f, CLOTH, 12, 6, 0.5);
    g.box(0, 0.16, 0.14, 0.18, 0.015, 0.1, look.jacket || 0xd8412f, { surf: CLOTH, bevel: 0.005 });
    g.sphere(0, 0.1, -0.03, 0.118, 0.1, 0.11, c, HAIR, 10, 6, 0.75);
    return;
  }
  // crown and back
  g.sphere(0, 0.135, -0.005, 0.122, 0.145, 0.13, c, HAIR, 12, 8, 0.55);
  g.sphere(0, 0.1, -0.035, 0.118, 0.13, 0.11, c, HAIR, 12, 8, s === 'short' ? 0.6 : 0.78);
  if (s === 'short') return;
  // fringe swept to one side
  g.box(0.03, 0.215, 0.1, 0.17, 0.05, 0.06, c, { surf: HAIR, bevel: 0.02, taperX: 0.85 });
  g.box(-0.05, 0.2, 0.112, 0.09, 0.07, 0.03, darker(c, 0.94), { surf: HAIR, bevel: 0.012 });
  // side locks framing the face
  for (const sx of [-1, 1]) {
    const len = s === 'bob' ? 0.16 : 0.2;
    g.box(sx * 0.105, 0.1 - len / 2 + 0.08, 0.04, 0.035, len, 0.07, c, { surf: HAIR, bevel: 0.015, taperZ: 0.7 });
  }
  if (s === 'bob') g.sphere(0, 0.06, -0.03, 0.13, 0.11, 0.12, c, HAIR, 12, 6, 0.85);
  if (s === 'bun') g.sphere(0, 0.25, -0.07, 0.06, 0.055, 0.06, c, HAIR, 8, 6);
  if (s === 'ponytail') {
    // hair gathered up to the tie
    g.box(0, 0.19, -0.095, 0.1, 0.06, 0.05, c, { surf: HAIR, bevel: 0.02 });
  }
}

function forearm(g: GeoBuilder, look: Look, sleeve: number): void {
  const w = look.build;
  if (look.jacket) {
    // pushed-up sleeves
    g.cylinder(0, -0.04, 0, 0.05 * w, 0.08, 9, sleeve, 'y', sleeve, 0.048 * w, 0, CLOTH);
    limb(g, 0.23, 0.04 * w, 0.034 * w, look.skin, SKIN);
  } else {
    limb(g, 0.23, 0.042 * w, 0.034 * w, look.skin, SKIN);
    g.cylinder(0, -0.03, 0, 0.047 * w, 0.06, 9, look.top, 'y', look.top, 0.045 * w, 0, CLOTH);
  }
}

function hand(g: GeoBuilder, look: Look): void {
  g.box(0, -0.045, 0.005, 0.045, 0.085, 0.032, look.skin, { surf: SKIN, bevel: 0.014 });
  g.box(0, -0.03, 0.025, 0.02, 0.045, 0.02, look.skin, { surf: SKIN, bevel: 0.008 });
}

function thigh(g: GeoBuilder, look: Look): void {
  const w = look.build;
  if (look.legs === 'trousers') limb(g, 0.4, 0.074 * w, 0.058 * w, look.bottom, DENIM);
  else {
    g.cylinder(0, -0.1, 0, 0.078 * w, 0.2, 9, look.bottom, 'y', look.bottom, 0.07 * w, 0, look.legs === 'skirt' ? CLOTH : DENIM);
    limb(g, 0.4, 0.066 * w, 0.054 * w, look.skin, SKIN);
  }
}

function shin(g: GeoBuilder, look: Look): void {
  const w = look.build;
  const c = look.legs === 'trousers' ? look.bottom : look.skin;
  limb(g, 0.34, 0.056 * w, 0.045 * w, c, look.legs === 'trousers' ? DENIM : SKIN);
  // boot cuff
  g.cylinder(0, -0.36, 0, 0.056, 0.12, 9, look.shoes, 'y', look.shoes, 0.052, 0, LEATHER);
}

function foot(g: GeoBuilder, look: Look): void {
  g.box(0, -0.005, 0.045, 0.1, 0.085, 0.24, look.shoes, { surf: LEATHER, bevel: 0.03 });
  g.box(0, -0.045, 0.045, 0.106, 0.025, 0.25, 0x2a2420, { surf: SURFACES.rubber, bevel: 0.008 });
}

/** A pedestrian's body for a distance: about half the sides and no bevels. */
const FAR_DETAIL = 0.5;

/** One skinned body from the parts, each placed by its bone's rest matrix. */
function assemble(look: Look, rest: Matrix4[], detail: number): BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const glow: number[] = [];
  const surf: number[] = [];
  const suv: number[] = [];
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  const P = parts(look);
  const v = new Vector3();
  const nm = new Matrix4();
  BONES.forEach((name, bi) => {
    const fn = P[name];
    if (!fn) return;
    const g = new GeoBuilder();
    g.detail = detail;
    fn(g);
    if (!g.vertexCount) return;
    const m = rest[bi]!;
    nm.extractRotation(m);
    for (let i = 0; i < g.pos.length; i += 3) {
      v.set(g.pos[i]!, g.pos[i + 1]!, g.pos[i + 2]!).applyMatrix4(m);
      pos.push(v.x, v.y, v.z);
      v.set(g.nor[i]!, g.nor[i + 1]!, g.nor[i + 2]!).applyMatrix4(nm).normalize();
      nor.push(v.x, v.y, v.z);
    }
    col.push(...g.col);
    glow.push(...g.glow);
    surf.push(...g.surf);
    suv.push(...g.suv);
    for (let i = 0; i < g.vertexCount; i++) {
      skinIndex.push(bi, 0, 0, 0);
      skinWeight.push(1, 0, 0, 0);
    }
  });
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  geo.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  geo.setAttribute('glow', new BufferAttribute(new Float32Array(glow), 1));
  geo.setAttribute('surf', new BufferAttribute(new Float32Array(surf), 3));
  geo.setAttribute('suv', new BufferAttribute(new Float32Array(suv), 2));
  geo.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(skinIndex), 4));
  geo.setAttribute('skinWeight', new BufferAttribute(new Float32Array(skinWeight), 4));
  geo.computeBoundingSphere();
  return geo;
}

export function buildCharacter(look: Look): Character {
  const bones = {} as Record<BoneName, Bone>;
  for (const name of BONES) {
    const b = new Bone();
    b.name = name;
    const r = REST[name];
    b.position.set(r[0], r[1], r[2]);
    bones[name] = b;
  }
  for (const name of BONES) {
    const p = PARENT[name];
    if (p) bones[p].add(bones[name]);
  }
  bones.hips.updateMatrixWorld(true);
  // kept, so the far body can be built later against the same rest pose
  const rest = BONES.map((n) => bones[n].matrixWorld.clone());
  const geo = assemble(look, rest, 1);

  const mesh = new SkinnedMesh(geo, worldMaterial());
  mesh.add(bones.hips);
  mesh.bind(new Skeleton(BONES.map((n) => bones[n])));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // bones move the mesh around its origin; keep it from being culled mid-tumble
  mesh.frustumCulled = false;
  const root = new Group();
  root.scale.setScalar(look.height);
  root.add(mesh);
  let far: BufferGeometry | null = null;
  return { root, mesh, bones, look, near: geo, far: () => (far ??= assemble(look, rest, FAR_DETAIL)) };
}

// ---- animation --------------------------------------------------------------------

/** Joint channels, blended as one vector. */
const enum C {
  hipsY,
  hipsX,
  hipsYaw,
  hipsZ,
  spineX,
  spineY,
  spineZ,
  chestX,
  chestY,
  chestZ,
  neckX,
  neckY,
  headX,
  headY,
  headZ,
  shLX,
  shLY,
  shLZ,
  elL,
  shRX,
  shRY,
  shRZ,
  elR,
  thLX,
  thLY,
  thLZ,
  knL,
  ftL,
  thRX,
  thRY,
  thRZ,
  knR,
  ftR,
  hiddenEyes,
  count,
}

export interface AnimInput {
  /** foot, driving, tumble, getup, roll, swim, climb, entering, exiting, sit, cower, fight */
  state: string;
  speed: number;
  grounded: boolean;
  vy: number;
  sprinting: boolean;
  dancing: boolean;
  /** 1 -> 0 after a shove. */
  shoving: number;
  /** 1 -> 0 while she pets a cat or a dog. */
  petting?: number;
  /** 1 -> 0 after firing. */
  firing: number;
  /** 1 -> 0 after a hard landing. */
  landing: number;
  stateTime: number;
  /** Aiming with the right arm (police, armed peds, the hero). */
  aiming?: boolean;
  /** Seated on a two-wheeler rather than in a cabin. */
  bike?: boolean;
  /** Hands-up surrender or cower. */
  handsUp?: boolean;
  /** Fist punch, 1 -> 0. */
  punch?: number;
  /** Hanging under a parachute. */
  chute?: boolean;
}

const rest = new Float32Array(C.count);
rest[C.shLZ] = 0.1;
rest[C.shRZ] = -0.1;
rest[C.elL] = -0.15;
rest[C.elR] = -0.15;

export class Animator {
  private cur = new Float32Array(C.count);
  private tgt = new Float32Array(C.count);
  private phase = 0;
  private t = 0;
  private blink = 2;
  private pony = { x: 0, vx: 0, z: 0, vz: 0 };
  private pony1 = { x: 0, vx: 0 };
  private lastPos = new Vector3();
  private lastVel = new Vector3();
  private hasLast = false;
  private tumbleRot = new Vector3();
  private lookTimer = 3;
  private lookYaw = 0;

  constructor(private c: Character) {
    this.cur.set(rest);
  }

  update(dt: number, a: AnimInput, worldPos?: Vector3, facing = 0): void {
    if (dt <= 0) return;
    dt = Math.min(dt, 0.05);
    this.t += dt;
    const T = this.tgt;
    T.set(rest);
    let rate = 14;
    const s = a.speed;
    const st = a.state;

    if (st === 'driving' || st === 'sit') {
      this.seated(T, a);
      rate = 10;
    } else if (st === 'tumble') {
      this.tumble(T, a, dt);
      rate = 18;
    } else if (st === 'down') {
      // flat on her back, limbs out: knocked out for a moment
      T[C.hipsY] = -0.76;
      T[C.hipsX] = -1.52;
      T[C.spineX] = 0.05;
      T[C.neckX] = 0.15;
      T[C.headY] = 0.5;
      T[C.shLZ] = 1.3;
      T[C.shRZ] = -1.3;
      T[C.shLX] = -0.4;
      T[C.shRX] = -0.2;
      T[C.elL] = -0.5;
      T[C.elR] = -0.8;
      T[C.thLZ] = 0.35;
      T[C.thRZ] = -0.25;
      T[C.knL] = 0.3;
      T[C.knR] = 0.6;
      rate = 9;
    } else if (st === 'getup') {
      this.getup(T, a);
      rate = 12;
    } else if (st === 'roll') {
      this.roll(T, a);
      rate = 40;
    } else if (st === 'swim') {
      this.swim(T, a, dt);
    } else if (st === 'entering' || st === 'exiting') {
      T[C.hipsY] = -0.12;
      T[C.spineX] = 0.35;
      T[C.shRX] = -1.1;
      T[C.elR] = -0.4;
      T[C.thLX] = -0.5;
      T[C.knL] = 0.8;
      T[C.thRX] = -0.1;
      T[C.knR] = 0.3;
    } else if (a.chute) {
      this.hang(T);
      rate = 8;
    } else if (!a.grounded) {
      this.air(T, a);
      rate = 10;
    } else if (a.dancing) {
      this.dance(T);
    } else if (a.handsUp) {
      this.idle(T);
      T[C.shLX] = -0.3;
      T[C.shLZ] = 2.5;
      T[C.shRX] = -0.3;
      T[C.shRZ] = -2.5;
      T[C.elL] = -1.2;
      T[C.elR] = -1.2;
      T[C.spineX] = 0.15;
    } else if (st === 'cower') {
      T[C.hipsY] = -0.35;
      T[C.spineX] = 0.6;
      T[C.neckX] = 0.3;
      T[C.thLX] = -1.2;
      T[C.knL] = 2.0;
      T[C.ftL] = -0.6;
      T[C.thRX] = -1.2;
      T[C.knR] = 2.0;
      T[C.ftR] = -0.6;
      T[C.shLX] = -1.9;
      T[C.shRX] = -1.9;
      T[C.elL] = -2.2;
      T[C.elR] = -2.2;
    } else if (s > 0.4) {
      this.gait(T, a, dt);
    } else {
      this.idle(T);
    }

    // overlays
    if (a.landing > 0 && a.grounded) {
      const k = a.landing;
      T[C.hipsY] -= 0.2 * k;
      T[C.thLX] -= 0.7 * k;
      T[C.thRX] -= 0.7 * k;
      T[C.knL] += 1.2 * k;
      T[C.knR] += 1.2 * k;
      T[C.ftL] -= 0.5 * k;
      T[C.ftR] -= 0.5 * k;
      T[C.spineX] += 0.35 * k;
      T[C.shLZ] += 0.5 * k;
      T[C.shRZ] -= 0.5 * k;
    }
    if (a.petting && a.petting > 0 && a.grounded && s < 0.6 && st === 'foot') {
      // down on one knee, stroking with her right hand
      const p = a.petting;
      const k = Math.min(1, (1 - p) / 0.17, p / 0.2);
      const stroke = Math.sin(this.t * 6.5) * k;
      T[C.hipsY] = -0.4 * k;
      T[C.thLX] = -1.45 * k;
      T[C.knL] = 2.0 * k;
      T[C.ftL] = -0.5 * k;
      T[C.thRX] = -0.3 * k;
      T[C.knR] = 2.1 * k;
      T[C.ftR] = 0.6 * k;
      T[C.spineX] = 0.5 * k;
      T[C.neckX] = 0.25 * k;
      T[C.shRX] = -0.95 * k + stroke * 0.18;
      T[C.shRZ] = -0.08;
      T[C.elR] = -0.35 * k + stroke * 0.12;
      T[C.shLX] = -0.35 * k;
      T[C.elL] = -0.9 * k;
      rate = 16;
    }
    if (a.shoving > 0) {
      const k = a.shoving;
      const push = Math.sin(Math.min(1, (1 - k) * 2.2) * Math.PI * 0.5);
      T[C.shLX] = -1.45;
      T[C.shRX] = -1.45;
      T[C.shLZ] = 0.15;
      T[C.shRZ] = -0.15;
      T[C.elL] = -1.3 * (1 - push);
      T[C.elR] = -1.3 * (1 - push);
      T[C.chestX] += 0.25 * push;
      rate = 30;
    }
    if (a.punch && a.punch > 0) {
      const k = a.punch;
      const ext = Math.sin(Math.min(1, (1 - k) * 2.5) * Math.PI * 0.5);
      T[C.shRX] = -1.5;
      T[C.shRZ] = -0.05;
      T[C.elR] = -1.6 * (1 - ext);
      T[C.chestY] = -0.5 * ext;
      T[C.shLX] = -1.0;
      T[C.elL] = -1.9;
      rate = 34;
    }
    if (a.aiming || a.firing > 0) {
      T[C.shRX] = -1.52;
      T[C.shRY] = 0;
      T[C.shRZ] = -0.08;
      T[C.elR] = -0.05;
      T[C.chestY] = 0.18;
      T[C.headY] = -0.12;
      if (a.firing > 0) T[C.shRX] -= a.firing * 0.25;
    }

    // blend
    const k = 1 - Math.exp(-rate * dt);
    const cur = this.cur;
    for (let i = 0; i < C.count; i++) cur[i]! += (T[i]! - cur[i]!) * k;
    this.apply(dt, a, worldPos, facing);
  }

  private gait(T: Float32Array, a: AnimInput, dt: number): void {
    const s = a.speed;
    const run = Math.min(1, Math.max(0, (s - 2.5) / 4));
    const sprint = a.sprinting && s > 8 ? 1 : 0;
    const stride = 1.1 + run * 1.3 + sprint * 0.5;
    this.phase += (dt * s * Math.PI) / stride;
    const p = this.phase;
    const sp = Math.sin(p);
    const cp = Math.cos(p);
    const At = 0.35 + run * 0.45 + sprint * 0.15;
    T[C.thLX] = -sp * At - run * 0.15;
    T[C.thRX] = sp * At - run * 0.15;
    const swingL = Math.max(0, cp);
    const swingR = Math.max(0, -cp);
    const Ak = 0.5 + run * 1.2 + sprint * 0.3;
    T[C.knL] = 0.08 + swingL ** 1.4 * Ak;
    T[C.knR] = 0.08 + swingR ** 1.4 * Ak;
    T[C.ftL] = -0.2 * swingL + 0.25 * Math.max(0, -sp) * run;
    T[C.ftR] = -0.2 * swingR + 0.25 * Math.max(0, sp) * run;
    const Aa = 0.3 + run * 0.6 + sprint * 0.2;
    T[C.shLX] = sp * Aa;
    T[C.shRX] = -sp * Aa;
    T[C.shLZ] = 0.12 + run * 0.08;
    T[C.shRZ] = -0.12 - run * 0.08;
    T[C.elL] = -0.3 - run * 1.1 - Math.max(0, -sp) * 0.3 * run;
    T[C.elR] = -0.3 - run * 1.1 - Math.max(0, sp) * 0.3 * run;
    T[C.hipsY] = (Math.abs(sp) - 0.6) * (0.03 + run * 0.06) - run * 0.03;
    T[C.hipsYaw] = sp * (0.1 + run * 0.06);
    T[C.chestY] = -sp * (0.14 + run * 0.1);
    T[C.hipsZ] = cp * 0.04 * (1 - run * 0.5);
    T[C.spineX] = 0.05 + run * 0.18 + sprint * 0.12;
    T[C.neckX] = -T[C.spineX] * 0.5;
    T[C.headZ] = -T[C.hipsZ] * 0.6;
  }

  private idle(T: Float32Array): void {
    const t = this.t;
    T[C.chestX] = 0.02 * Math.sin(t * 1.9);
    T[C.hipsZ] = 0.035 * Math.sin(t * 0.55);
    T[C.hipsYaw] = 0.03 * Math.sin(t * 0.37);
    T[C.thLZ] = -0.03 + 0.02 * Math.sin(t * 0.55);
    T[C.thRZ] = 0.05 + 0.02 * Math.sin(t * 0.55);
    T[C.knL] = 0.12;
    T[C.knR] = 0.02;
    T[C.shLX] = 0.04 * Math.sin(t * 0.9);
    T[C.shRX] = -0.04 * Math.sin(t * 0.9 + 0.5);
    T[C.shLZ] = 0.12;
    T[C.shRZ] = -0.12;
    T[C.elL] = -0.2;
    T[C.elR] = -0.25;
    this.lookTimer -= 1 / 60;
    if (this.lookTimer < 0) {
      this.lookTimer = 2 + Math.random() * 4;
      this.lookYaw = (Math.random() - 0.5) * 1.1;
    }
    T[C.headY] = this.lookYaw;
    T[C.headX] = 0.03 * Math.sin(t * 0.7);
  }

  private air(T: Float32Array, a: AnimInput): void {
    const up = a.vy > 0;
    const t = this.t;
    if (up) {
      T[C.thLX] = -1.0;
      T[C.knL] = 1.5;
      T[C.thRX] = -0.25;
      T[C.knR] = 0.7;
      T[C.ftL] = -0.3;
      T[C.shLX] = -0.5;
      T[C.shLZ] = 0.9;
      T[C.shRX] = 0.3;
      T[C.shRZ] = -0.9;
      T[C.elL] = -0.7;
      T[C.elR] = -0.5;
      T[C.spineX] = 0.1;
    } else {
      const fall = Math.min(1, -a.vy / 18);
      T[C.thLX] = -0.5 + 0.2 * Math.sin(t * 7);
      T[C.knL] = 0.6;
      T[C.thRX] = 0.1 - 0.2 * Math.sin(t * 7);
      T[C.knR] = 0.4;
      T[C.shLZ] = 1.0 + fall * 0.9 + 0.15 * Math.sin(t * 9);
      T[C.shRZ] = -1.0 - fall * 0.9 - 0.15 * Math.sin(t * 9 + 1);
      T[C.shLX] = -0.2;
      T[C.shRX] = -0.2;
      T[C.elL] = -0.4;
      T[C.elR] = -0.4;
      T[C.spineX] = -0.05 * fall;
      T[C.neckX] = -0.15 * fall;
    }
  }

  /** Under a canopy: hands up on the toggles, legs swinging a little. */
  private hang(T: Float32Array): void {
    const t = this.t;
    T[C.shLX] = -0.25;
    T[C.shLZ] = 2.55;
    T[C.shRX] = -0.25;
    T[C.shRZ] = -2.55;
    T[C.elL] = -0.55;
    T[C.elR] = -0.55;
    T[C.spineX] = -0.05;
    T[C.neckX] = 0.12;
    T[C.thLX] = -0.25 + 0.18 * Math.sin(t * 2.1);
    T[C.knL] = 0.35;
    T[C.thRX] = -0.1 - 0.18 * Math.sin(t * 2.1);
    T[C.knR] = 0.45;
    T[C.ftL] = 0.3;
    T[C.ftR] = 0.3;
  }

  private dance(T: Float32Array): void {
    const t = this.t * Math.PI * 2 * 2;
    const b = Math.sin(t);
    const h = Math.sin(t * 0.5);
    T[C.hipsY] = -0.04 - 0.04 * Math.abs(b);
    T[C.hipsZ] = 0.12 * h;
    T[C.hipsYaw] = 0.2 * Math.sin(t * 0.25);
    T[C.chestZ] = -0.14 * h;
    T[C.knL] = 0.3 + 0.25 * Math.max(0, b);
    T[C.knR] = 0.3 + 0.25 * Math.max(0, -b);
    T[C.thLX] = -0.15 - 0.15 * Math.max(0, b);
    T[C.thRX] = -0.15 - 0.15 * Math.max(0, -b);
    const up = h > 0;
    T[C.shLX] = up ? -0.4 : -1.2;
    T[C.shLZ] = up ? 2.6 : 0.5;
    T[C.elL] = up ? -0.4 : -1.6;
    T[C.shRX] = up ? -1.2 : -0.4;
    T[C.shRZ] = up ? -0.5 : -2.6;
    T[C.elR] = up ? -1.6 : -0.4;
    T[C.headX] = 0.12 * Math.abs(b);
    T[C.headZ] = 0.1 * h;
  }

  private seated(T: Float32Array, a: AnimInput): void {
    T[C.hipsY] = -0.4;
    T[C.thLX] = -1.45;
    T[C.thRX] = -1.45;
    T[C.thLZ] = 0.06;
    T[C.thRZ] = -0.06;
    T[C.knL] = 1.45;
    T[C.knR] = 1.45;
    T[C.spineX] = a.bike ? 0.35 : -0.05;
    T[C.shLX] = a.bike ? -1.2 : -1.0;
    T[C.shRX] = a.bike ? -1.2 : -1.0;
    T[C.shLZ] = 0.2;
    T[C.shRZ] = -0.2;
    T[C.elL] = a.bike ? -0.3 : -0.6;
    T[C.elR] = a.bike ? -0.3 : -0.6;
  }

  private tumble(T: Float32Array, a: AnimInput, dt: number): void {
    const t = this.t;
    T[C.shLZ] = 1.6 + 0.6 * Math.sin(t * 11);
    T[C.shRZ] = -1.6 - 0.6 * Math.sin(t * 13 + 1);
    T[C.shLX] = -0.5 + 0.8 * Math.sin(t * 9);
    T[C.shRX] = -0.5 + 0.8 * Math.sin(t * 10 + 2);
    T[C.elL] = -0.6 - 0.5 * Math.sin(t * 8);
    T[C.elR] = -0.6 - 0.5 * Math.sin(t * 7 + 1);
    T[C.thLX] = -0.8 + 0.6 * Math.sin(t * 8 + 1);
    T[C.thRX] = -0.3 + 0.6 * Math.sin(t * 9);
    T[C.thLZ] = 0.4;
    T[C.thRZ] = -0.4;
    T[C.knL] = 0.9 + 0.5 * Math.sin(t * 7);
    T[C.knR] = 0.6 + 0.5 * Math.sin(t * 6 + 2);
    T[C.hiddenEyes] = 1;
    void a;
    void dt;
  }

  private getup(T: Float32Array, a: AnimInput): void {
    const k = Math.min(1, a.stateTime / 1.0);
    // from face-down to standing, via a crouch
    const crouch = Math.sin(k * Math.PI);
    T[C.hipsX] = 1.4 * (1 - k) ** 2;
    T[C.hipsY] = -0.75 * (1 - k) - 0.25 * crouch;
    T[C.thLX] = -1.5 * crouch;
    T[C.thRX] = -0.9 * crouch;
    T[C.knL] = 2.2 * crouch;
    T[C.knR] = 1.6 * crouch;
    T[C.spineX] = 0.4 * crouch;
    T[C.shLX] = -1.0 * (1 - k);
    T[C.shRX] = -0.6 * (1 - k);
  }

  private roll(T: Float32Array, a: AnimInput): void {
    const k = Math.min(1, a.stateTime / 0.55);
    T[C.hipsX] = k * Math.PI * 2;
    T[C.hipsY] = -0.45 * Math.sin(k * Math.PI);
    T[C.spineX] = 0.8;
    T[C.neckX] = 0.5;
    T[C.thLX] = -1.9;
    T[C.thRX] = -1.9;
    T[C.knL] = 2.3;
    T[C.knR] = 2.3;
    T[C.shLX] = -1.5;
    T[C.shRX] = -1.5;
    T[C.elL] = -2.0;
    T[C.elR] = -2.0;
  }

  private swim(T: Float32Array, a: AnimInput, dt: number): void {
    this.phase += dt * (2.2 + a.speed * 0.6);
    const p = this.phase;
    T[C.hipsX] = 1.25;
    T[C.hipsY] = -0.55;
    T[C.neckX] = -0.9;
    T[C.shLX] = -1.6 + Math.sin(p) * 1.4;
    T[C.shRX] = -1.6 - Math.sin(p) * 1.4;
    T[C.shLZ] = 0.4;
    T[C.shRZ] = -0.4;
    T[C.elL] = -0.4;
    T[C.elR] = -0.4;
    T[C.thLX] = 0.15 * Math.sin(p * 2.5);
    T[C.thRX] = -0.15 * Math.sin(p * 2.5);
    T[C.knL] = 0.25;
    T[C.knR] = 0.25;
  }

  private apply(dt: number, a: AnimInput, worldPos: Vector3 | undefined, facing: number): void {
    const b = this.c.bones;
    const c = this.cur;
    const R = REST;
    b.hips.position.set(R.hips[0], R.hips[1] + c[C.hipsY]!, R.hips[2]);
    if (a.state === 'tumble') {
      this.tumbleRot.x += dt * 7.5;
      this.tumbleRot.z += dt * 4.1;
      b.hips.rotation.set(this.tumbleRot.x, c[C.hipsYaw]!, this.tumbleRot.z);
    } else {
      this.tumbleRot.set(0, 0, 0);
      b.hips.rotation.set(c[C.hipsX]!, c[C.hipsYaw]!, c[C.hipsZ]!);
    }
    b.spine.rotation.set(c[C.spineX]!, c[C.spineY]!, c[C.spineZ]!);
    b.chest.rotation.set(c[C.chestX]!, c[C.chestY]!, c[C.chestZ]!);
    b.neck.rotation.set(c[C.neckX]!, c[C.neckY]!, 0);
    b.head.rotation.set(c[C.headX]!, c[C.headY]!, c[C.headZ]!);
    b.shoulderL.rotation.set(c[C.shLX]!, c[C.shLY]!, c[C.shLZ]!);
    b.shoulderR.rotation.set(c[C.shRX]!, c[C.shRY]!, c[C.shRZ]!);
    b.elbowL.rotation.set(c[C.elL]!, 0, 0);
    b.elbowR.rotation.set(c[C.elR]!, 0, 0);
    b.thighL.rotation.set(c[C.thLX]!, c[C.thLY]!, c[C.thLZ]!);
    b.thighR.rotation.set(c[C.thRX]!, c[C.thRY]!, c[C.thRZ]!);
    b.kneeL.rotation.set(c[C.knL]!, 0, 0);
    b.kneeR.rotation.set(c[C.knR]!, 0, 0);
    b.footL.rotation.set(c[C.ftL]!, 0, 0);
    b.footR.rotation.set(c[C.ftR]!, 0, 0);

    // blinking
    this.blink -= dt;
    let eyes = 1;
    if (this.blink < 0.12) eyes = 0.1;
    if (this.blink < 0) this.blink = 2 + Math.random() * 3.5;
    if (c[C.hiddenEyes]! > 0.5) eyes = 0.15;
    b.eyes.scale.set(1, eyes, 1);

    // ponytail: sprung, driven by how the head moves
    if (worldPos) {
      if (!this.hasLast) {
        this.lastPos.copy(worldPos);
        this.hasLast = true;
      }
      const vx = (worldPos.x - this.lastPos.x) / dt;
      const vy = (worldPos.y - this.lastPos.y) / dt;
      const vz = (worldPos.z - this.lastPos.z) / dt;
      this.lastPos.copy(worldPos);
      const sinF = Math.sin(facing);
      const cosF = Math.cos(facing);
      const fwd = vx * sinF + vz * cosF;
      const side = vx * cosF - vz * sinF;
      const ay = (vy - this.lastVel.y) / dt;
      this.lastVel.set(vx, vy, vz);
      const bob = c[C.hipsY]! * 6;
      const tx = Math.min(1.3, Math.max(-0.3, fwd * 0.055 + Math.max(-0.5, Math.min(0.5, -ay * 0.004)) + bob * 0.2));
      const tz = Math.max(-0.6, Math.min(0.6, side * 0.05));
      const p = this.pony;
      p.vx += ((tx - p.x) * 90 - p.vx * 9) * dt;
      p.vz += ((tz - p.z) * 90 - p.vz * 9) * dt;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      const q = this.pony1;
      q.vx += ((p.x * 0.6 - q.x) * 70 - q.vx * 7) * dt;
      q.x += q.vx * dt;
    }
    // the ponytail hangs back and down from the crown, minus whatever the head is doing
    const headPitch = c[C.spineX]! + c[C.neckX]! + c[C.headX]! + c[C.hipsX]!;
    b.pony0.rotation.set(0.12 + this.pony.x - headPitch * 0.85, 0, this.pony.z);
    b.pony1.rotation.set(-0.05 + this.pony1.x, 0, this.pony.z * 0.5);
    b.pony2.rotation.set(-0.05 + this.pony1.x * 0.6, 0, 0);
  }
}
