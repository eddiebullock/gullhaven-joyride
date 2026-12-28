// The zoo's animals as shapes: every species is a little skeleton of bones
// (body, neck, head, legs, tail, ears, wings, trunk) with boxes, balls and
// cones hung on them, plus how it moves and how it spends its day. They are
// drawn by world/zooAnimals.ts as three instanced meshes (one per kind of
// shape), so two hundred animals cost three draw calls.
//
// Every animal faces +z, +y up, its feet at y 0. Bones are placed in their
// parent's frame. A neck grows along its +y and leans forward with a
// positive pitch; a head, a tail and a body run along z; legs hang down -y.

import type { Species } from './zooPlan';

export type V3 = [number, number, number];
export const BOX = 0;
export const BALL = 1;
export const CONE = 2;
export type Prim = 0 | 1 | 2;

export const BONE_NAMES = [
  'root',
  'body',
  'neck',
  'head',
  'jaw',
  'tail',
  'tail2',
  'fl',
  'fr',
  'bl',
  'br',
  'earL',
  'earR',
  'wingL',
  'wingR',
  'trunk1',
  'trunk2',
  'trunk3',
] as const;
export type BoneName = (typeof BONE_NAMES)[number];
export const BONE: Record<BoneName, number> = Object.fromEntries(BONE_NAMES.map((b, i) => [b, i])) as Record<BoneName, number>;
export const PARENT: number[] = [-1, 0, 1, 2, 3, 1, 5, 1, 1, 1, 1, 3, 3, 1, 1, 3, 15, 16];

/** A colour from the animal's own coat, or a fixed one. */
export type Tone = 'coat' | 'belly' | 'dark' | 'mark' | number;

export interface PartDef {
  bone: number;
  prim: Prim;
  at: V3;
  size: V3;
  rot?: V3;
  tone: Tone;
  /** Left out far away. */
  detail?: boolean;
  /** Only on animals wearing this coat (a lion's mane). */
  coat?: number;
}

export interface Coat {
  coat: number;
  belly: number;
  dark: number;
  mark: number;
}

/** How the bones move, from the pose channels (zooAnimals.ts). */
export interface Motion {
  /** Leg swing at a walk (radians), and metres per stride. */
  swing: number;
  stride: number;
  gait: 'trot' | 'hop' | 'biped' | 'crawl';
  /** Body drop when lying, its pitch when sitting and when standing up on its hind legs. */
  lieDrop: number;
  sitPitch: number;
  standPitch: number;
  /** Neck pitch at rest and the extra when grazing; head pitch likewise. */
  neckRest: number;
  neckGraze: number;
  headRest: number;
  headGraze: number;
  /** Tail: raised (+) or drooping (-), swish size and speed. */
  tailUp: number;
  tailSwish: number;
  tailRate: number;
  /** Body bob and side roll at a walk. */
  bob: number;
  waddle: number;
  /** Ear flap (elephants), wing beat, trunk swing, jaw open. */
  earFlap: number;
  wingFlap: number;
  trunk: number;
  jaw: number;
  /** When swimming, the body's middle sits this far under the water, pitched this much. */
  swimDrop: number;
  swimPitch: number;
  /** Leans forward this much on the move (gorillas, kangaroos), and when grazing. */
  lean: number;
  grazeLean: number;
  /** How it lies down: legs folded under, front paws out, on its side, or flat on its belly. */
  lie: 'fold' | 'sphinx' | 'side' | 'belly';
}

export type Act = 'idle' | 'walk' | 'graze' | 'lie' | 'sit' | 'stand' | 'swim' | 'perch' | 'fly' | 'special' | 'run';

/** How it spends its day. */
export interface Life {
  walk: number;
  run: number;
  /** What it does next: activity, weight, shortest and longest time. */
  acts: [Act, number, number, number][];
  /** Into the water: never, sometimes, or it lives there (ducks, hippos). */
  water: 'no' | 'wade' | 'swim';
  /** Climbs or jumps onto its pen's perches. */
  perches?: boolean;
  flies?: boolean;
  /** Keeps this far inside its fence. */
  margin: number;
  /** Backs off from her (or a car) closer than this. */
  shy: number;
  /** Stays near the others (a herd). */
  herd?: number;
  /** Its own turn: stands sentry, roars, beats its chest, sprints, howls, yawns, trumpets, barks, flaps, pecks. */
  special?: 'sentry' | 'roar' | 'chest' | 'sprint' | 'howl' | 'yawn' | 'trumpet' | 'bark' | 'flap' | 'peck';
  /** How fast it turns (radians a second). */
  turn: number;
  /** How high it can jump up (onto a perch), and how fast it swims. */
  jump?: number;
  swimSpeed?: number;
  /** What it does once up on a perch. */
  perchPose?: 'lie' | 'sit' | 'stand' | 'idle';
  /** Comes over to say hello to her (the farm). */
  curious?: boolean;
}

export interface SpeciesDef {
  id: Species;
  /** For toasts and boards: 'elephant'. */
  label: string;
  bones: Partial<Record<BoneName, V3>>;
  parts: PartDef[];
  coats: Coat[];
  /** The body bone's height above the feet. */
  bodyY: number;
  motion: Motion;
  life: Life;
  size: [number, number];
  /** A share of them young, at this size. */
  young?: [number, number];
  /** Cars bump into it rather than through it: half sizes of its box. */
  solid?: V3;
}

const DEFAULT_MOTION: Motion = {
  swing: 0.45,
  stride: 1.4,
  gait: 'trot',
  lieDrop: 0.3,
  sitPitch: 0.5,
  standPitch: 0,
  neckRest: 0.4,
  neckGraze: 1.3,
  headRest: 0,
  headGraze: 0.6,
  tailUp: -0.9,
  tailSwish: 0.3,
  tailRate: 1.6,
  bob: 0.02,
  waddle: 0,
  earFlap: 0,
  wingFlap: 0,
  trunk: 0,
  jaw: 0,
  swimDrop: 0.2,
  swimPitch: 0,
  lean: 0,
  grazeLean: 0,
  lie: 'fold',
};

/** Collects parts. */
class Rig {
  parts: PartDef[] = [];
  add(bone: BoneName, prim: Prim, at: V3, size: V3, tone: Tone, rot?: V3, detail?: boolean): this {
    this.parts.push({ bone: BONE[bone], prim, at, size, tone, rot, detail });
    return this;
  }
  box(bone: BoneName, at: V3, size: V3, tone: Tone, rot?: V3, detail?: boolean): this {
    return this.add(bone, BOX, at, size, tone, rot, detail);
  }
  ball(bone: BoneName, at: V3, size: V3, tone: Tone, rot?: V3, detail?: boolean): this {
    return this.add(bone, BALL, at, size, tone, rot, detail);
  }
  cone(bone: BoneName, at: V3, size: V3, tone: Tone, rot?: V3, detail?: boolean): this {
    return this.add(bone, CONE, at, size, tone, rot, detail);
  }
  /** A pair either side of x 0. */
  pair(fn: (s: number, side: 'L' | 'R', rig: this) => void): this {
    fn(-1, 'L', this);
    fn(1, 'R', this);
    return this;
  }
}

interface QuadOpts {
  /** Body middle above the ground, its ball's size, and box instead of ball. */
  hip: number;
  body: V3;
  boxBody?: boolean;
  /** Leg tops: across, front and back z, height on the body; leg thickness. */
  legX: number;
  frontZ: number;
  backZ: number;
  legTop: number;
  legW: number;
  /** Hooves or paws, darker than the leg. */
  foot?: Tone;
  neck: { at: V3; len: number; w: number; d: number };
  head: { at: V3; size: V3; box?: boolean };
  muzzle?: { at: V3; size: V3; tone?: Tone };
  ears?: { kind: 'round' | 'point' | 'flop'; at: V3; s: number };
  eyes?: { at: V3; s: number };
  tail?: { at: V3; len: number; w: number; tuft?: Tone; bushy?: boolean };
  /** A lower jaw that opens (a roar, a howl): its hinge in the head and its size. */
  jaw?: { at: V3; size: V3; tone?: Tone };
}

/** A four-legged animal: body, neck, head, four legs, ears, eyes and a tail. */
function quad(o: QuadOpts): { bones: Partial<Record<BoneName, V3>>; rig: Rig } {
  const legLen = o.hip + o.legTop;
  const bones: Partial<Record<BoneName, V3>> = {
    body: [0, o.hip, 0],
    neck: o.neck.at,
    head: [0, o.neck.len, 0],
    fl: [-o.legX, o.legTop, o.frontZ],
    fr: [o.legX, o.legTop, o.frontZ],
    bl: [-o.legX, o.legTop, o.backZ],
    br: [o.legX, o.legTop, o.backZ],
  };
  const r = new Rig();
  if (o.boxBody) r.box('body', [0, 0, 0], o.body, 'coat');
  else r.ball('body', [0, 0, 0], o.body, 'coat');
  r.box('neck', [0, o.neck.len / 2, 0], [o.neck.w, o.neck.len + o.neck.d * 0.4, o.neck.d], 'coat');
  if (o.head.box) r.box('head', o.head.at, o.head.size, 'coat');
  else r.ball('head', o.head.at, o.head.size, 'coat');
  if (o.muzzle) r.box('head', o.muzzle.at, o.muzzle.size, o.muzzle.tone ?? 'belly');
  for (const leg of ['fl', 'fr', 'bl', 'br'] as const) {
    r.box(leg, [0, -legLen / 2, 0], [o.legW, legLen + o.legW * 0.3, o.legW], 'coat');
    if (o.foot !== undefined) r.box(leg, [0, -legLen + 0.04, 0.02], [o.legW * 1.12, 0.1, o.legW * 1.25], o.foot, undefined, true);
  }
  if (o.ears) {
    const e = o.ears;
    r.pair((s) => {
      if (e.kind === 'round') r.ball('head', [e.at[0] * s, e.at[1], e.at[2]], [e.s, e.s, e.s * 0.5], 'coat', undefined, true);
      else if (e.kind === 'point') r.cone('head', [e.at[0] * s, e.at[1], e.at[2]], [e.s * 0.7, e.s * 1.3, e.s * 0.35], 'coat', [0, 0, -0.25 * s], true);
      else r.box('head', [e.at[0] * s, e.at[1], e.at[2]], [e.s * 0.25, e.s * 1.1, e.s * 0.7], 'coat', [0, 0, 0.9 * s], true);
    });
  }
  if (o.eyes) {
    const e = o.eyes;
    r.pair((s, _side, r) => r.box('head', [e.at[0] * s, e.at[1], e.at[2]], [e.s, e.s, e.s], 0x15120f, undefined, true));
  }
  if (o.jaw) {
    bones.jaw = o.jaw.at;
    r.box('jaw', [0, -o.jaw.size[1] / 2, o.jaw.size[2] / 2], o.jaw.size, o.jaw.tone ?? 'belly');
  }
  if (o.tail) {
    const t = o.tail;
    bones.tail = t.at;
    if (t.bushy) r.ball('tail', [0, 0, -t.len / 2], [t.w * 2.2, t.w * 2.2, t.len], 'coat');
    else r.box('tail', [0, 0, -t.len / 2], [t.w, t.w, t.len], 'coat');
    if (t.tuft !== undefined) r.ball('tail', [0, 0, -t.len], [t.w * 2.6, t.w * 2.6, t.w * 4], t.tuft, undefined, true);
  }
  return { bones, rig: r };
}

const motion = (m: Partial<Motion>): Motion => ({ ...DEFAULT_MOTION, ...m });

// ---- the species ----------------------------------------------------------------------

function elephant(): SpeciesDef {
  const { bones, rig } = quad({
    hip: 2.05,
    body: [1.75, 1.85, 3.1],
    legX: 0.52,
    frontZ: 0.95,
    backZ: -0.95,
    legTop: -0.35,
    legW: 0.56,
    foot: 0xd8d0c0,
    neck: { at: [0, 0.35, 1.35], len: 0.35, w: 1.0, d: 0.9 },
    head: { at: [0, 0.1, 0.35], size: [1.05, 1.15, 1.0] },
    eyes: { at: [0.42, 0.22, 0.6], s: 0.08 },
    tail: { at: [0, 0.45, -1.5], len: 1.0, w: 0.08, tuft: 'dark' },
  });
  bones.earL = [-0.45, 0.25, 0.25];
  bones.earR = [0.45, 0.25, 0.25];
  bones.trunk1 = [0, -0.15, 0.78];
  bones.trunk2 = [0, -0.85, 0];
  bones.trunk3 = [0, -0.75, 0];
  rig
    .box('earL', [-0.08, -0.38, -0.42], [0.1, 1.3, 0.95], 'coat')
    .box('earR', [0.08, -0.38, -0.42], [0.1, 1.3, 0.95], 'coat')
    .box('trunk1', [0, -0.42, 0], [0.36, 0.9, 0.36], 'coat')
    .box('trunk2', [0, -0.38, 0], [0.28, 0.82, 0.28], 'coat')
    .box('trunk3', [0, -0.3, 0], [0.2, 0.64, 0.2], 'coat')
    .pair((s) => rig.cone('head', [0.3 * s, -0.42, 0.7], [0.12, 0.8, 0.12], 0xf2ead2, [2.25, 0, 0.15 * s]))
    .ball('body', [0, -0.45, 0.2], [1.5, 1.0, 2.4], 'belly', undefined, true);
  return {
    id: 'elephant',
    label: 'elephant',
    bones,
    parts: rig.parts,
    coats: [{ coat: 0x8f8a84, belly: 0x7f7a74, dark: 0x3a3634, mark: 0xb09a94 }],
    bodyY: 2.05,
    motion: motion({ swing: 0.32, stride: 2.6, lieDrop: 1.1, neckRest: 0.2, neckGraze: 0.3, headGraze: 0.3, tailUp: -1.35, tailSwish: 0.4, earFlap: 0.55, trunk: 0.5, swimDrop: 0.4, bob: 0.04 }),
    life: {
      walk: 1.1,
      run: 2.6,
      acts: [
        ['walk', 4, 6, 14],
        ['idle', 3, 4, 10],
        ['graze', 3, 5, 12],
        ['swim', 1.5, 10, 22],
        ['special', 0.6, 3, 4],
      ],
      water: 'wade',
      margin: 3,
      shy: 5,
      herd: 14,
      special: 'trumpet',
      turn: 0.8,
    },
    size: [0.92, 1.05],
    young: [0.2, 0.52],
  };
}

function giraffe(): SpeciesDef {
  const { bones, rig } = quad({
    hip: 2.35,
    body: [0.95, 1.05, 2.0],
    legX: 0.3,
    frontZ: 0.65,
    backZ: -0.68,
    legTop: -0.3,
    legW: 0.17,
    foot: 0x3a2a20,
    neck: { at: [0, 0.35, 0.75], len: 2.3, w: 0.32, d: 0.42 },
    head: { at: [0, 0.08, 0.22], size: [0.3, 0.32, 0.62], box: true },
    muzzle: { at: [0, -0.02, 0.55], size: [0.24, 0.24, 0.24] },
    ears: { kind: 'point', at: [0.17, 0.2, 0.02], s: 0.18 },
    eyes: { at: [0.16, 0.12, 0.25], s: 0.05 },
    tail: { at: [0, 0.25, -1.0], len: 0.9, w: 0.06, tuft: 'dark' },
  });
  // ossicones, a dark mane down the neck, and patches all over
  rig
    .pair((s) => rig.box('head', [0.07 * s, 0.28, 0.0], [0.07, 0.24, 0.07], 'dark', undefined, true))
    .box('neck', [0, 1.15, -0.22], [0.08, 2.2, 0.06], 'dark', undefined, true);
  const spots: [BoneName, V3][] = [
    ['body', [0.48, 0.15, 0.4]],
    ['body', [0.48, -0.1, -0.3]],
    ['body', [-0.48, 0.12, 0.1]],
    ['body', [-0.48, -0.15, -0.55]],
    ['body', [0.4, 0.35, -0.75]],
    ['body', [-0.4, 0.36, 0.7]],
    ['body', [0, 0.53, 0.2]],
    ['body', [0, 0.53, -0.45]],
    ['neck', [0.17, 0.5, 0.05]],
    ['neck', [-0.17, 0.9, 0]],
    ['neck', [0.17, 1.4, 0]],
    ['neck', [-0.17, 1.85, 0.02]],
  ];
  for (const [b, at] of spots) {
    const side = b === 'body' && Math.abs(at[0]) > 0.3;
    rig.box(b, at, side ? [0.04, 0.3, 0.34] : b === 'neck' ? [0.02, 0.26, 0.26] : [0.32, 0.03, 0.32], 'mark', undefined, true);
  }
  return {
    id: 'giraffe',
    label: 'giraffe',
    bones,
    parts: rig.parts,
    coats: [{ coat: 0xe6c278, belly: 0xf0dcb0, dark: 0x4a3020, mark: 0x9a5a28 }],
    bodyY: 2.35,
    motion: motion({ swing: 0.38, stride: 2.4, lieDrop: 1.4, neckRest: 0.35, neckGraze: 1.0, headRest: 0.1, headGraze: 0.5, tailUp: -1.25, tailSwish: 0.5, bob: 0.03 }),
    life: {
      walk: 1.0,
      run: 4.5,
      acts: [
        ['walk', 5, 6, 16],
        ['idle', 3, 4, 10],
        ['graze', 3, 5, 12],
        ['run', 0.4, 3, 5],
      ],
      water: 'no',
      margin: 2.5,
      shy: 7,
      herd: 18,
      turn: 0.9,
    },
    size: [0.92, 1.06],
    young: [0.17, 0.6],
    solid: [0.5, 1.4, 1.1],
  };
}

function zebra(): SpeciesDef {
  const { bones, rig } = quad({
    hip: 1.08,
    body: [0.62, 0.72, 1.45],
    legX: 0.18,
    frontZ: 0.48,
    backZ: -0.5,
    legTop: -0.2,
    legW: 0.12,
    foot: 0x1e1e22,
    neck: { at: [0, 0.15, 0.6], len: 0.7, w: 0.24, d: 0.42 },
    head: { at: [0, 0.02, 0.28], size: [0.24, 0.28, 0.62], box: true },
    muzzle: { at: [0, -0.05, 0.58], size: [0.2, 0.2, 0.18], tone: 'dark' },
    ears: { kind: 'point', at: [0.08, 0.22, 0.0], s: 0.16 },
    eyes: { at: [0.13, 0.08, 0.2], s: 0.04 },
    tail: { at: [0, 0.2, -0.72], len: 0.6, w: 0.05, tuft: 'dark' },
  });
  rig.box('neck', [0, 0.36, -0.2], [0.07, 0.8, 0.12], 'dark', undefined, true);
  // stripes: bands round the body and the neck, rings on the legs
  for (const z of [0.45, 0.22, 0, -0.22, -0.45]) rig.box('body', [0, 0.04, z], [0.66, 0.66, 0.08], 'dark', undefined, true);
  rig.box('body', [0, 0.05, -0.62], [0.5, 0.54, 0.06], 'dark', undefined, true);
  for (const y of [0.15, 0.36, 0.56]) rig.box('neck', [0, y, 0.02], [0.27, 0.07, 0.45], 'dark', [0.3, 0, 0], true);
  for (const leg of ['fl', 'fr', 'bl', 'br'] as const) for (const y of [-0.3, -0.55]) rig.box(leg, [0, y, 0], [0.14, 0.05, 0.14], 'dark', undefined, true);
  return {
    id: 'zebra',
    label: 'zebra',
    bones,
    parts: rig.parts,
    coats: [{ coat: 0xf2efe6, belly: 0xf2efe6, dark: 0x1c1c20, mark: 0x1c1c20 }],
    bodyY: 1.08,
    motion: motion({ swing: 0.5, stride: 1.5, lieDrop: 0.6, neckRest: 0.6, neckGraze: 1.2, headRest: 0.5, headGraze: 0.4, tailSwish: 0.6 }),
    life: {
      walk: 1.3,
      run: 6,
      acts: [
        ['graze', 6, 5, 14],
        ['walk', 4, 5, 12],
        ['idle', 2, 3, 8],
        ['run', 0.6, 3, 6],
        ['lie', 0.6, 10, 20],
      ],
      water: 'no',
      margin: 2,
      shy: 7,
      herd: 12,
      turn: 1.6,
    },
    size: [0.94, 1.05],
    young: [0.1, 0.62],
    solid: [0.35, 0.6, 0.8],
  };
}

function rhino(): SpeciesDef {
  const { bones, rig } = quad({
    hip: 1.15,
    body: [1.3, 1.35, 2.6],
    legX: 0.4,
    frontZ: 0.78,
    backZ: -0.82,
    legTop: -0.4,
    legW: 0.42,
    foot: 0x5a5852,
    neck: { at: [0, 0.0, 1.15], len: 0.25, w: 0.8, d: 0.8 },
    head: { at: [0, -0.15, 0.55], size: [0.62, 0.62, 1.05], box: true },
    ears: { kind: 'point', at: [0.22, 0.28, 0.05], s: 0.2 },
    eyes: { at: [0.32, 0.0, 0.45], s: 0.05 },
    tail: { at: [0, 0.3, -1.3], len: 0.5, w: 0.06, tuft: 'dark' },
  });
  rig
    .cone('head', [0, 0.12, 1.0], [0.2, 0.7, 0.24], 0xb8b0a0, [-0.35, 0, 0])
    .cone('head', [0, 0.18, 0.7], [0.14, 0.35, 0.16], 0xb8b0a0, [-0.2, 0, 0])
    .box('head', [0, -0.25, 0.95], [0.5, 0.22, 0.3], 'coat')
    .ball('body', [0, 0.2, -0.1], [1.2, 1.2, 2.0], 'belly', undefined, true)
    .box('body', [0, 0.1, 0.55], [1.34, 0.08, 0.5], 'dark', undefined, true);
  return {
    id: 'rhino',
    label: 'rhino',
    bones,
    parts: rig.parts,
    coats: [{ coat: 0x8f8c84, belly: 0x98958c, dark: 0x6a6760, mark: 0x6a6760 }],
    bodyY: 1.15,
    motion: motion({ swing: 0.35, stride: 1.8, lieDrop: 0.55, neckRest: 0.3, neckGraze: 0.5, headRest: 0.25, headGraze: 0.4, tailSwish: 0.5 }),
    life: {
      walk: 0.9,
      run: 4,
      acts: [
        ['graze', 6, 6, 16],
        ['walk', 3, 5, 12],
        ['idle', 2, 4, 10],
        ['lie', 1.2, 12, 26],
      ],
      water: 'no',
      margin: 3,
      shy: 5,
      turn: 0.8,
    },
    size: [0.94, 1.05],
    solid: [0.7, 0.9, 1.5],
  };
}

function antelope(): SpeciesDef {
  const { bones, rig } = quad({
    hip: 0.88,
    body: [0.42, 0.5, 0.95],
    legX: 0.12,
    frontZ: 0.32,
    backZ: -0.32,
    legTop: -0.15,
    legW: 0.075,
    foot: 0x2a2018,
    neck: { at: [0, 0.12, 0.4], len: 0.45, w: 0.14, d: 0.22 },
    head: { at: [0, 0.03, 0.14], size: [0.15, 0.18, 0.34], box: true },
    muzzle: { at: [0, -0.04, 0.32], size: [0.11, 0.1, 0.1], tone: 'dark' },
    ears: { kind: 'point', at: [0.08, 0.12, -0.02], s: 0.12 },
    eyes: { at: [0.08, 0.05, 0.12], s: 0.03 },
    tail: { at: [0, 0.15, -0.47], len: 0.2, w: 0.05 },
  });
  rig
    .pair((s) => rig.cone('head', [0.05 * s, 0.26, -0.06], [0.04, 0.42, 0.04], 0x3a3028, [-0.45, 0, -0.12 * s]))
    .ball('body', [0, -0.12, 0], [0.36, 0.3, 0.8], 'belly', undefined, true)
    .pair((s) => rig.box('body', [0.21 * s, 0.0, 0], [0.02, 0.06, 0.7], 'dark', undefined, true));
  return {
    id: 'antelope',
    label: 'antelope',
    bones,
    parts: rig.parts,
    coats: [
      { coat: 0xb8743a, belly: 0xf2ead8, dark: 0x3a2818, mark: 0xf2ead8 },
      { coat: 0xc88448, belly: 0xf2ead8, dark: 0x4a3020, mark: 0xf2ead8 },
    ],
    bodyY: 0.88,
    motion: motion({ swing: 0.55, stride: 1.1, lieDrop: 0.45, neckRest: 0.35, neckGraze: 1.4, headRest: 0.4, headGraze: 0.4, tailUp: -0.4, tailSwish: 0.4, tailRate: 3 }),
    life: {
      walk: 1.3,
      run: 7,
      acts: [
        ['graze', 6, 4, 12],
        ['walk', 3, 4, 10],
        ['idle', 2, 2, 6],
        ['run', 1, 2, 5],
        ['lie', 0.5, 8, 18],
      ],
      water: 'no',
      margin: 2,
      shy: 9,
      herd: 10,
      turn: 2.2,
    },
    size: [0.92, 1.08],
  };
}

function camel(): SpeciesDef {
  const { bones, rig } = quad({
    hip: 1.6,
    body: [0.75, 0.8, 1.55],
    legX: 0.22,
    frontZ: 0.5,
    backZ: -0.52,
    legTop: -0.2,
    legW: 0.15,
    foot: 0x8a7050,
    neck: { at: [0, 0.05, 0.7], len: 0.95, w: 0.22, d: 0.3 },
    head: { at: [0, 0.0, 0.22], size: [0.22, 0.26, 0.55], box: true },
    muzzle: { at: [0, -0.04, 0.48], size: [0.18, 0.18, 0.16] },
    ears: { kind: 'round', at: [0.09, 0.15, -0.02], s: 0.08 },
    eyes: { at: [0.12, 0.07, 0.15], s: 0.035 },
    tail: { at: [0, 0.15, -0.76], len: 0.45, w: 0.05, tuft: 'dark' },
  });
  rig.ball('body', [0, 0.55, -0.05], [0.6, 0.6, 0.72], 'coat').ball('body', [0, 0.82, -0.05], [0.36, 0.3, 0.42], 'coat', undefined, true);
  return {
    id: 'camel',
    label: 'camel',
    bones,
    parts: rig.parts,
    coats: [{ coat: 0xc8a070, belly: 0xd8b888, dark: 0x6a5038, mark: 0x8a6a48 }],
    bodyY: 1.6,
    motion: motion({ swing: 0.4, stride: 2, gait: 'trot', lieDrop: 1.0, neckRest: 1.15, neckGraze: 0.7, headRest: -0.7, headGraze: 0.5, tailSwish: 0.5 }),
    life: {
      walk: 1.0,
      run: 3.5,
      acts: [
        ['walk', 4, 6, 14],
        ['idle', 3, 4, 10],
        ['graze', 2, 5, 10],
        ['lie', 2, 14, 30],
      ],
      water: 'no',
      margin: 2.5,
      shy: 5,
      herd: 12,
      turn: 0.9,
    },
    size: [0.95, 1.05],
    solid: [0.45, 0.9, 0.9],
  };
}

function bigCat(kind: 'lion' | 'tiger' | 'cheetah'): SpeciesDef {
  const cheetah = kind === 'cheetah';
  const { bones, rig } = quad({
    hip: cheetah ? 0.78 : 0.82,
    body: cheetah ? [0.4, 0.46, 1.25] : [0.58, 0.62, 1.5],
    legX: cheetah ? 0.12 : 0.18,
    frontZ: cheetah ? 0.42 : 0.5,
    backZ: cheetah ? -0.44 : -0.52,
    legTop: -0.12,
    legW: cheetah ? 0.1 : 0.17,
    foot: 'coat',
    neck: { at: [0, 0.08, 0.6], len: 0.22, w: 0.4, d: 0.4 },
    head: { at: [0, 0.05, 0.18], size: cheetah ? [0.3, 0.3, 0.34] : [0.46, 0.44, 0.46] },
    muzzle: { at: [0, -0.06, cheetah ? 0.3 : 0.38], size: cheetah ? [0.16, 0.12, 0.14] : [0.26, 0.2, 0.2] },
    ears: { kind: 'round', at: [cheetah ? 0.11 : 0.17, cheetah ? 0.15 : 0.2, 0.0], s: cheetah ? 0.08 : 0.11 },
    eyes: { at: [cheetah ? 0.08 : 0.12, 0.08, cheetah ? 0.15 : 0.21], s: 0.04 },
    tail: { at: [0, 0.15, -0.74], len: cheetah ? 0.8 : 0.85, w: 0.06, tuft: kind === 'lion' ? 'dark' : undefined },
    jaw: { at: [0, -0.12, cheetah ? 0.18 : 0.24], size: cheetah ? [0.13, 0.05, 0.16] : [0.22, 0.07, 0.24] },
  });
  if (kind === 'lion') {
    // the males' manes
    rig.parts.push({ bone: BONE.head, prim: BALL, at: [0, 0.02, -0.06], size: [0.78, 0.8, 0.5], tone: 'mark', coat: 0 });
    rig.parts.push({ bone: BONE.neck, prim: BALL, at: [0, 0.08, -0.02], size: [0.62, 0.66, 0.62], tone: 'mark', coat: 0 });
  }
  rig.box('head', [0, -0.12, cheetah ? 0.3 : 0.38], [cheetah ? 0.04 : 0.06, 0.03, 0.06], 0x2a2020, undefined, true);
  if (kind === 'tiger') {
    for (const z of [0.5, 0.25, 0, -0.25, -0.5]) rig.pair((s) => rig.box('body', [0.27 * s, 0.12, z], [0.06, 0.3, 0.07], 'dark', [0, 0, 0.3 * s], true));
    for (const z of [-0.25, -0.5, -0.75]) rig.box('tail', [0, 0, z], [0.075, 0.075, 0.06], 'dark', undefined, true);
    rig.ball('head', [0, -0.08, 0.2], [0.36, 0.22, 0.3], 'belly', undefined, true);
  }
  if (cheetah) {
    const dots: V3[] = [
      [0.2, 0.1, 0.35],
      [0.2, -0.05, 0.05],
      [0.2, 0.12, -0.3],
      [-0.2, 0.05, 0.25],
      [-0.2, 0.12, -0.1],
      [-0.2, -0.04, -0.4],
      [0, 0.23, 0.1],
      [0, 0.23, -0.3],
    ];
    for (const d of dots) rig.box('body', d, [0.06, 0.06, 0.06], 'dark', undefined, true);
    rig.pair((s) => rig.box('head', [0.06 * s, -0.02, 0.24], [0.02, 0.12, 0.02], 'dark', undefined, true));
  }
  rig.ball('body', [0, -0.18, 0.05], cheetah ? [0.34, 0.24, 1.0] : [0.5, 0.3, 1.2], 'belly', undefined, true);
  return {
    id: kind,
    label: kind,
    bones,
    parts: rig.parts,
    coats:
      kind === 'lion'
        ? [
            { coat: 0xd8a860, belly: 0xeccf98, dark: 0x6a4020, mark: 0x8a5a2a },
            { coat: 0xd8ac68, belly: 0xeed49e, dark: 0x6a4020, mark: 0xd8ac68 },
            { coat: 0xcfa25e, belly: 0xeccf98, dark: 0x6a4020, mark: 0xcfa25e },
          ]
        : kind === 'tiger'
          ? [{ coat: 0xe07a2a, belly: 0xf6eee0, dark: 0x1c1816, mark: 0xf6eee0 }]
          : [{ coat: 0xe2b868, belly: 0xf2e2c0, dark: 0x1c1816, mark: 0x1c1816 }],
    bodyY: cheetah ? 0.78 : 0.82,
    motion: motion({ swing: cheetah ? 0.6 : 0.5, stride: cheetah ? 1.5 : 1.3, lieDrop: cheetah ? 0.5 : 0.52, neckRest: 0.9, neckGraze: 0.7, headRest: -0.8, headGraze: 0.6, tailUp: -0.6, tailSwish: 0.35, tailRate: 1.1, jaw: 0.6, swimDrop: 0.35, lie: 'sphinx' }),
    life: {
      walk: cheetah ? 1.3 : 1.1,
      run: cheetah ? 14 : 5,
      acts:
        kind === 'lion'
          ? [
              ['lie', 8, 14, 40],
              ['perch', 4, 14, 40],
              ['walk', 2, 5, 10],
              ['sit', 2, 6, 14],
              ['special', 0.5, 3, 4],
            ]
          : kind === 'tiger'
            ? [
                ['walk', 5, 8, 18],
                ['lie', 4, 10, 30],
                ['swim', 1, 8, 16],
                ['sit', 1.5, 5, 10],
                ['perch', 1, 8, 18],
                ['special', 0.3, 3, 4],
              ]
            : [
                ['walk', 4, 5, 12],
                ['lie', 4, 10, 26],
                ['sit', 2, 5, 10],
                ['perch', 1.5, 6, 14],
                ['special', 1.2, 3, 4],
              ],
      water: kind === 'tiger' ? 'swim' : 'no',
      perches: true,
      margin: 2,
      shy: 4,
      special: kind === 'cheetah' ? 'sprint' : 'roar',
      turn: 1.8,
    },
    size: [0.92, 1.06],
    young: kind === 'lion' ? [0.34, 0.45] : undefined,
  };
}

function lion(): SpeciesDef {
  const d = bigCat('lion');
  return d;
}

function gorilla(): SpeciesDef {
  const bones: Partial<Record<BoneName, V3>> = {
    body: [0, 0.95, 0],
    neck: [0, 0.42, 0.1],
    head: [0, 0.12, 0],
    fl: [-0.42, 0.28, 0.18],
    fr: [0.42, 0.28, 0.18],
    bl: [-0.22, -0.35, -0.05],
    br: [0.22, -0.35, -0.05],
  };
  const r = new Rig()
    .ball('body', [0, 0, 0], [0.92, 1.0, 0.78], 'coat')
    .ball('body', [0, 0.05, 0.22], [0.6, 0.7, 0.4], 'belly', undefined, true)
    .box('body', [0, 0.2, -0.32], [0.62, 0.32, 0.12], 'mark', undefined, true)
    .ball('head', [0, 0.18, 0.08], [0.42, 0.46, 0.4], 'coat')
    .box('head', [0, 0.22, 0.25], [0.36, 0.08, 0.1], 'dark', undefined, true)
    .box('head', [0, 0.06, 0.26], [0.26, 0.2, 0.12], 'belly')
    .pair((s, _side, r) => r.box('head', [0.09 * s, 0.15, 0.28], [0.04, 0.04, 0.04], 0x15120f, undefined, true));
  for (const arm of ['fl', 'fr'] as const) {
    r.box(arm, [0, -0.5, 0], [0.26, 1.05, 0.28], 'coat');
    r.box(arm, [0, -1.02, 0.06], [0.24, 0.12, 0.3], 'dark', undefined, true);
  }
  for (const leg of ['bl', 'br'] as const) {
    r.box(leg, [0, -0.28, 0], [0.3, 0.6, 0.32], 'coat');
    r.box(leg, [0, -0.58, 0.1], [0.26, 0.08, 0.38], 'dark', undefined, true);
  }
  return {
    id: 'gorilla',
    label: 'gorilla',
    bones,
    parts: r.parts,
    coats: [
      { coat: 0x2a2a2e, belly: 0x3e3836, dark: 0x1a1818, mark: 0x8a8a8e },
      { coat: 0x2a2a2e, belly: 0x3e3836, dark: 0x1a1818, mark: 0x2a2a2e },
    ],
    bodyY: 0.95,
    motion: motion({ swing: 0.5, stride: 1.1, gait: 'trot', lieDrop: 0.5, sitPitch: 0.2, standPitch: 0.45, neckRest: 0, neckGraze: 0.4, headRest: 0, headGraze: 0.4, tailUp: 0, tailSwish: 0, bob: 0.04, lean: 0.35, grazeLean: 0.3, lie: 'side' }),
    life: {
      walk: 0.9,
      run: 3,
      acts: [
        ['sit', 6, 8, 24],
        ['walk', 3, 5, 12],
        ['lie', 2, 12, 30],
        ['perch', 1.5, 10, 20],
        ['special', 0.6, 3, 4],
      ],
      water: 'no',
      perches: true,
      margin: 2,
      shy: 4,
      special: 'chest',
      turn: 1.2,
    },
    size: [0.85, 1.1],
    young: [0.2, 0.5],
  };
}

function monkey(): SpeciesDef {
  const bones: Partial<Record<BoneName, V3>> = {
    body: [0, 0.48, 0],
    neck: [0, 0.18, 0.05],
    head: [0, 0.06, 0],
    fl: [-0.14, 0.12, 0.06],
    fr: [0.14, 0.12, 0.06],
    bl: [-0.1, -0.14, -0.02],
    br: [0.1, -0.14, -0.02],
    tail: [0, -0.14, -0.1],
    tail2: [0, 0, -0.45],
  };
  const r = new Rig()
    .ball('body', [0, 0, 0], [0.24, 0.36, 0.22], 'coat')
    .ball('head', [0, 0.08, 0.02], [0.18, 0.18, 0.17], 'coat')
    .box('head', [0, 0.05, 0.09], [0.11, 0.1, 0.04], 'belly')
    .pair((s, _side, r) => r.ball('head', [0.1 * s, 0.1, 0], [0.06, 0.07, 0.03], 'belly', undefined, true))
    .box('tail', [0, 0, -0.22], [0.035, 0.035, 0.46], 'coat')
    .box('tail2', [0, 0.1, -0.12], [0.03, 0.22, 0.03], 'coat', [0.4, 0, 0]);
  for (const arm of ['fl', 'fr'] as const) r.box(arm, [0, -0.25, 0], [0.05, 0.52, 0.05], 'coat');
  for (const leg of ['bl', 'br'] as const) r.box(leg, [0, -0.17, 0.02], [0.06, 0.36, 0.06], 'coat');
  return {
    id: 'monkey',
    label: 'monkey',
    bones,
    parts: r.parts,
    coats: [
      { coat: 0x5a3e2a, belly: 0xd8b890, dark: 0x2a1e16, mark: 0x2a1e16 },
      { coat: 0x2a2420, belly: 0xc8a882, dark: 0x1a1612, mark: 0x1a1612 },
      { coat: 0x8a5a36, belly: 0xe2c8a0, dark: 0x3a2618, mark: 0x3a2618 },
    ],
    bodyY: 0.48,
    motion: motion({ swing: 0.7, stride: 0.6, lieDrop: 0.3, sitPitch: 0.25, standPitch: 0.5, neckRest: 0, neckGraze: 0.5, headRest: 0, headGraze: 0.3, tailUp: 0.4, tailSwish: 0.5, tailRate: 1.3, bob: 0.03, lean: 0.55, grazeLean: 0.4, lie: 'side' }),
    life: {
      walk: 1.4,
      run: 3.5,
      acts: [
        ['perch', 7, 4, 14],
        ['sit', 3, 4, 10],
        ['walk', 3, 3, 8],
        ['run', 1, 2, 4],
      ],
      water: 'no',
      perches: true,
      margin: 1.5,
      shy: 2,
      turn: 3,
    },
    size: [0.9, 1.1],
  };
}

function bear(polar: boolean): SpeciesDef {
  const { bones, rig } = quad({
    hip: 0.9,
    body: polar ? [0.8, 0.82, 1.7] : [0.82, 0.86, 1.55],
    legX: 0.25,
    frontZ: 0.55,
    backZ: -0.55,
    legTop: -0.2,
    legW: 0.28,
    foot: 'dark',
    neck: { at: [0, 0.12, 0.7], len: polar ? 0.3 : 0.18, w: 0.48, d: 0.48 },
    head: { at: [0, 0.02, 0.2], size: polar ? [0.42, 0.4, 0.55] : [0.46, 0.44, 0.48] },
    muzzle: { at: [0, -0.06, polar ? 0.38 : 0.34], size: [0.22, 0.2, 0.2], tone: polar ? 'coat' : 'belly' },
    ears: { kind: 'round', at: [0.17, 0.2, 0.0], s: 0.11 },
    eyes: { at: [0.13, 0.08, 0.22], s: 0.04 },
    tail: { at: [0, 0.15, -0.8], len: 0.14, w: 0.12 },
    jaw: { at: [0, -0.14, polar ? 0.3 : 0.26], size: [0.18, 0.06, 0.18], tone: polar ? 'coat' : 'belly' },
  });
  rig.box('head', [0, -0.03, polar ? 0.48 : 0.44], [0.08, 0.06, 0.05], 0x15120f, undefined, true);
  if (!polar) rig.ball('body', [0, 0.35, 0.35], [0.6, 0.4, 0.6], 'coat', undefined, true);
  return {
    id: polar ? 'polarbear' : 'bear',
    label: polar ? 'polar bear' : 'brown bear',
    bones,
    parts: rig.parts,
    coats: polar ? [{ coat: 0xf2eee0, belly: 0xe8e2d0, dark: 0x2a2624, mark: 0xe8e2d0 }] : [{ coat: 0x6a4a30, belly: 0x8a6a48, dark: 0x2a1e16, mark: 0x5a3e28 }],
    bodyY: 0.9,
    motion: motion({ swing: 0.42, stride: 1.4, lieDrop: 0.5, sitPitch: 0.9, standPitch: 1.25, neckRest: 0.6, neckGraze: 0.6, headRest: -0.5, headGraze: 0.5, tailUp: 0, tailSwish: 0.1, jaw: 0.5, swimDrop: 0.25, bob: 0.04, lie: 'sphinx' }),
    life: {
      walk: 1.0,
      run: 4,
      acts: polar
        ? [
            ['walk', 4, 6, 14],
            ['swim', 4, 10, 24],
            ['lie', 3, 12, 30],
            ['perch', 2, 10, 20],
            ['stand', 0.6, 3, 5],
          ]
        : [
            ['walk', 4, 6, 14],
            ['lie', 3, 12, 30],
            ['sit', 2, 6, 14],
            ['stand', 1, 3, 6],
            ['swim', 1, 8, 16],
            ['perch', 1, 8, 16],
            ['special', 0.4, 3, 4],
          ],
      water: 'swim',
      perches: true,
      margin: 2,
      shy: 4,
      special: 'roar',
      turn: 1.2,
    },
    size: [0.92, 1.06],
  };
}

function wolf(): SpeciesDef {
  const { bones, rig } = quad({
    hip: 0.62,
    body: [0.36, 0.42, 1.0],
    legX: 0.11,
    frontZ: 0.34,
    backZ: -0.36,
    legTop: -0.1,
    legW: 0.09,
    foot: 'dark',
    neck: { at: [0, 0.08, 0.42], len: 0.22, w: 0.26, d: 0.3 },
    head: { at: [0, 0.03, 0.1], size: [0.24, 0.24, 0.26] },
    muzzle: { at: [0, -0.04, 0.24], size: [0.11, 0.1, 0.2], tone: 'belly' },
    ears: { kind: 'point', at: [0.08, 0.15, -0.02], s: 0.1 },
    eyes: { at: [0.07, 0.05, 0.12], s: 0.03 },
    tail: { at: [0, 0.1, -0.5], len: 0.5, w: 0.07, bushy: true },
    jaw: { at: [0, -0.08, 0.18], size: [0.09, 0.04, 0.16] },
  });
  rig.box('head', [0, -0.02, 0.35], [0.04, 0.04, 0.03], 0x15120f, undefined, true).ball('body', [0, -0.1, 0.15], [0.3, 0.3, 0.6], 'belly', undefined, true);
  return {
    id: 'wolf',
    label: 'wolf',
    bones,
    parts: rig.parts,
    coats: [
      { coat: 0x8a8580, belly: 0xd8d2c8, dark: 0x3a3634, mark: 0x5a5652 },
      { coat: 0x6a645e, belly: 0xc8c2b8, dark: 0x2a2624, mark: 0x4a4642 },
      { coat: 0xb8b2a8, belly: 0xeae6de, dark: 0x4a4642, mark: 0x8a8580 },
    ],
    bodyY: 0.62,
    motion: motion({ swing: 0.55, stride: 1.2, lieDrop: 0.38, neckRest: 0.7, neckGraze: 0.9, headRest: -0.6, headGraze: 0.5, tailUp: -0.6, tailSwish: 0.25, jaw: 0.4, lie: 'sphinx' }),
    life: {
      walk: 1.4,
      run: 6,
      acts: [
        ['walk', 6, 6, 14],
        ['lie', 3, 10, 24],
        ['sit', 2, 5, 10],
        ['run', 1, 3, 5],
        ['perch', 1, 6, 12],
        ['special', 0.4, 4, 5],
      ],
      water: 'no',
      perches: true,
      margin: 1.5,
      shy: 5,
      herd: 8,
      special: 'howl',
      turn: 2,
    },
    size: [0.92, 1.08],
  };
}

function hippo(): SpeciesDef {
  const { bones, rig } = quad({
    hip: 0.85,
    body: [1.25, 1.15, 2.4],
    legX: 0.42,
    frontZ: 0.72,
    backZ: -0.75,
    legTop: -0.35,
    legW: 0.38,
    foot: 'dark',
    neck: { at: [0, 0.1, 1.05], len: 0.2, w: 0.9, d: 0.8 },
    head: { at: [0, 0.0, 0.45], size: [0.85, 0.6, 0.85], box: true },
    ears: { kind: 'round', at: [0.25, 0.34, -0.15], s: 0.09 },
    eyes: { at: [0.22, 0.32, 0.05], s: 0.07 },
    tail: { at: [0, 0.2, -1.2], len: 0.3, w: 0.08 },
  });
  bones.jaw = [0, -0.2, 0.0];
  rig
    .box('head', [0, 0.06, 0.62], [0.9, 0.42, 0.48], 'coat')
    .pair((s) => rig.box('head', [0.18 * s, 0.3, 0.8], [0.08, 0.05, 0.08], 'dark', undefined, true))
    .box('jaw', [0, -0.1, 0.62], [0.82, 0.2, 0.9], 'belly')
    .pair((s) => rig.cone('jaw', [0.28 * s, 0.08, 0.95], [0.07, 0.2, 0.07], 0xf0e8d8, undefined, true))
    .ball('body', [0, -0.25, 0], [1.1, 0.8, 2.1], 'belly', undefined, true);
  return {
    id: 'hippo',
    label: 'hippo',
    bones,
    parts: rig.parts,
    coats: [{ coat: 0x7a6a70, belly: 0xb08a88, dark: 0x4a3e42, mark: 0x5a4a50 }],
    bodyY: 0.85,
    motion: motion({ swing: 0.35, stride: 1.2, lieDrop: 0.45, neckRest: 0.2, neckGraze: 0.5, headRest: 0, headGraze: 0.4, tailUp: -0.5, tailSwish: 0.6, tailRate: 3, jaw: 1.0, swimDrop: 0.5 }),
    life: {
      walk: 0.8,
      run: 3,
      acts: [
        ['swim', 9, 14, 40],
        ['graze', 2, 6, 14],
        ['walk', 1, 5, 10],
        ['lie', 1.5, 10, 20],
        ['special', 0.8, 3, 4],
      ],
      water: 'swim',
      margin: 2,
      shy: 4,
      special: 'yawn',
      turn: 0.9,
    },
    size: [0.94, 1.05],
    young: [0.34, 0.5],
  };
}

function panda(): SpeciesDef {
  const { bones, rig } = quad({
    hip: 0.6,
    body: [0.6, 0.62, 0.95],
    legX: 0.2,
    frontZ: 0.33,
    backZ: -0.33,
    legTop: -0.12,
    legW: 0.2,
    foot: 'dark',
    neck: { at: [0, 0.1, 0.42], len: 0.15, w: 0.4, d: 0.4 },
    head: { at: [0, 0.05, 0.15], size: [0.42, 0.4, 0.4] },
    muzzle: { at: [0, -0.06, 0.24], size: [0.16, 0.13, 0.12], tone: 'coat' },
    ears: { kind: 'round', at: [0.16, 0.18, -0.02], s: 0.11 },
    tail: { at: [0, 0.1, -0.48], len: 0.08, w: 0.08 },
  });
  // black legs, ears, shoulders and eye patches on white
  for (const p of rig.parts) {
    if (p.bone === BONE.fl || p.bone === BONE.fr || p.bone === BONE.bl || p.bone === BONE.br) p.tone = 'dark';
    if (p.bone === BONE.head && p.prim === BALL && p.size[0] < 0.2) p.tone = 'dark';
  }
  rig
    .box('body', [0, 0.05, 0.2], [0.64, 0.4, 0.22], 'dark')
    .pair((s) => rig.ball('head', [0.1 * s, 0.07, 0.17], [0.11, 0.09, 0.08], 'dark', undefined, true))
    .box('head', [0, -0.03, 0.31], [0.06, 0.04, 0.04], 'dark', undefined, true);
  return {
    id: 'panda',
    label: 'panda',
    bones,
    parts: rig.parts,
    coats: [{ coat: 0xf2efe8, belly: 0xf2efe8, dark: 0x1e1c1c, mark: 0x1e1c1c }],
    bodyY: 0.6,
    motion: motion({ swing: 0.4, stride: 0.9, lieDrop: 0.32, sitPitch: 1.0, standPitch: 1.2, neckRest: 0.3, neckGraze: 0.5, headRest: -0.2, headGraze: 0.5, tailUp: -0.3, tailSwish: 0, bob: 0.03, lie: 'side' }),
    life: {
      walk: 0.7,
      run: 2,
      acts: [
        ['sit', 7, 10, 30],
        ['walk', 2, 5, 12],
        ['lie', 3, 14, 30],
        ['perch', 1.5, 10, 20],
      ],
      water: 'no',
      perches: true,
      margin: 1.5,
      shy: 3,
      turn: 1,
    },
    size: [0.92, 1.05],
  };
}

function kangaroo(): SpeciesDef {
  const bones: Partial<Record<BoneName, V3>> = {
    body: [0, 0.78, 0],
    neck: [0, 0.32, 0.06],
    head: [0, 0.14, 0],
    fl: [-0.12, 0.18, 0.16],
    fr: [0.12, 0.18, 0.16],
    bl: [-0.15, -0.3, -0.02],
    br: [0.15, -0.3, -0.02],
    tail: [0, -0.36, -0.12],
  };
  const r = new Rig()
    .ball('body', [0, 0, 0], [0.42, 0.78, 0.44], 'coat')
    .ball('body', [0, -0.1, 0.12], [0.3, 0.5, 0.24], 'belly', undefined, true)
    .box('neck', [0, 0.1, 0], [0.16, 0.26, 0.18], 'coat')
    .box('head', [0, 0.05, 0.1], [0.16, 0.16, 0.3], 'coat')
    .box('head', [0, 0.02, 0.26], [0.1, 0.1, 0.08], 'dark', undefined, true)
    .pair((s, _side, r) => r.cone('head', [0.06 * s, 0.2, -0.02], [0.07, 0.2, 0.04], 'coat', [0, 0, -0.2 * s], true))
    .pair((s, _side, r) => r.box('head', [0.07 * s, 0.08, 0.14], [0.03, 0.03, 0.03], 0x15120f, undefined, true))
    .box('tail', [0, -0.18, -0.45], [0.14, 0.12, 0.95], 'coat', [0.3, 0, 0]);
  for (const arm of ['fl', 'fr'] as const) r.box(arm, [0, -0.13, 0.03], [0.06, 0.28, 0.06], 'coat');
  for (const leg of ['bl', 'br'] as const) {
    r.ball(leg, [0, -0.08, 0.02], [0.16, 0.32, 0.26], 'coat');
    r.box(leg, [0, -0.36, 0.0], [0.08, 0.34, 0.08], 'coat');
    r.box(leg, [0, -0.47, 0.14], [0.08, 0.06, 0.36], 'dark');
  }
  return {
    id: 'kangaroo',
    label: 'kangaroo',
    bones,
    parts: r.parts,
    coats: [
      { coat: 0xb87a4a, belly: 0xe2c8a0, dark: 0x3a2818, mark: 0x3a2818 },
      { coat: 0x9a8070, belly: 0xd8c8b8, dark: 0x3a3028, mark: 0x3a3028 },
    ],
    bodyY: 0.78,
    motion: motion({ swing: 0.9, stride: 2.0, gait: 'hop', lieDrop: 0.5, sitPitch: 0, standPitch: 0, neckRest: 0, neckGraze: 0.6, headRest: 0, headGraze: 0.5, tailUp: -0.5, tailSwish: 0.1, lean: 0.65, grazeLean: 0.9, lie: 'side' }),
    life: {
      walk: 2.2,
      run: 6,
      acts: [
        ['graze', 5, 5, 14],
        ['idle', 3, 3, 8],
        ['walk', 4, 3, 8],
        ['lie', 2, 12, 26],
        ['run', 1, 2, 4],
      ],
      water: 'no',
      margin: 1.5,
      shy: 3,
      herd: 12,
      turn: 2.2,
    },
    size: [0.9, 1.12],
    young: [0.15, 0.55],
  };
}

function meerkat(): SpeciesDef {
  const bones: Partial<Record<BoneName, V3>> = {
    body: [0, 0.14, 0],
    neck: [0, 0.06, 0.1],
    head: [0, 0.04, 0],
    fl: [-0.03, -0.02, 0.07],
    fr: [0.03, -0.02, 0.07],
    bl: [-0.035, -0.03, -0.07],
    br: [0.035, -0.03, -0.07],
    tail: [0, 0.0, -0.11],
  };
  const r = new Rig()
    .ball('body', [0, 0, 0], [0.09, 0.1, 0.24], 'coat')
    .box('neck', [0, 0.02, 0], [0.06, 0.07, 0.06], 'coat')
    .ball('head', [0, 0.02, 0.03], [0.07, 0.07, 0.09], 'coat')
    .pair((s, _side, r) => r.box('head', [0.022 * s, 0.03, 0.05], [0.02, 0.018, 0.02], 'dark', undefined, true))
    .box('tail', [0, 0, -0.1], [0.02, 0.02, 0.2], 'coat')
    .box('tail', [0, 0, -0.2], [0.022, 0.022, 0.05], 'dark', undefined, true);
  for (const leg of ['fl', 'fr', 'bl', 'br'] as const) r.box(leg, [0, -0.05, 0], [0.025, 0.11, 0.025], 'coat');
  return {
    id: 'meerkat',
    label: 'meerkat',
    bones,
    parts: r.parts,
    coats: [{ coat: 0xc8a878, belly: 0xe2cfa8, dark: 0x3a2a1e, mark: 0x3a2a1e }],
    bodyY: 0.14,
    motion: motion({ swing: 0.8, stride: 0.3, lieDrop: 0.09, sitPitch: 0.3, standPitch: 1.45, neckRest: 0.2, neckGraze: 1.0, headRest: -0.2, headGraze: 0.5, tailUp: -0.3, tailSwish: 0.2, tailRate: 2.5 }),
    life: {
      walk: 0.9,
      run: 2.5,
      acts: [
        ['stand', 5, 3, 10],
        ['walk', 4, 2, 6],
        ['graze', 3, 2, 6],
        ['perch', 3, 4, 12],
        ['run', 1.5, 1, 3],
        ['lie', 1, 6, 14],
      ],
      water: 'no',
      perches: true,
      margin: 1,
      shy: 1.5,
      herd: 4,
      turn: 4,
    },
    size: [0.9, 1.1],
  };
}

function tortoise(): SpeciesDef {
  const bones: Partial<Record<BoneName, V3>> = {
    body: [0, 0.42, 0],
    neck: [0, -0.05, 0.42],
    head: [0, 0.22, 0],
    fl: [-0.3, -0.12, 0.28],
    fr: [0.3, -0.12, 0.28],
    bl: [-0.3, -0.12, -0.3],
    br: [0.3, -0.12, -0.3],
  };
  const r = new Rig()
    .ball('body', [0, 0.02, 0], [0.82, 0.62, 1.0], 'coat')
    .box('body', [0, -0.18, 0], [0.78, 0.1, 0.92], 'belly')
    .box('neck', [0, 0.1, 0.05], [0.13, 0.26, 0.13], 'belly', [0.5, 0, 0])
    .box('head', [0, 0.02, 0.08], [0.13, 0.12, 0.18], 'belly')
    .pair((s, _side, r) => r.box('head', [0.06 * s, 0.04, 0.12], [0.02, 0.02, 0.02], 0x15120f, undefined, true));
  for (const [x, z] of [[0.18, 0.2], [-0.18, 0.2], [0.18, -0.2], [-0.18, -0.2], [0, 0]] as const) r.box('body', [x, 0.3, z], [0.2, 0.04, 0.2], 'mark', undefined, true);
  for (const leg of ['fl', 'fr', 'bl', 'br'] as const) r.box(leg, [0, -0.1, 0], [0.15, 0.24, 0.15], 'belly');
  return {
    id: 'tortoise',
    label: 'giant tortoise',
    bones,
    parts: r.parts,
    coats: [{ coat: 0x6a5a40, belly: 0x8a8070, dark: 0x3a3028, mark: 0x8a7a58 }],
    bodyY: 0.42,
    motion: motion({ swing: 0.3, stride: 0.35, lieDrop: 0.12, neckRest: 0.9, neckGraze: 0.5, headRest: -0.9, headGraze: 0.4, tailUp: 0, tailSwish: 0, bob: 0.01 }),
    life: {
      walk: 0.12,
      run: 0.2,
      acts: [
        ['walk', 4, 15, 40],
        ['graze', 4, 10, 30],
        ['lie', 3, 20, 50],
      ],
      water: 'no',
      margin: 1.2,
      shy: 0,
      turn: 0.25,
    },
    size: [0.85, 1.1],
  };
}

function goat(): SpeciesDef {
  const { bones, rig } = quad({
    hip: 0.68,
    body: [0.34, 0.4, 0.75],
    legX: 0.1,
    frontZ: 0.26,
    backZ: -0.27,
    legTop: -0.12,
    legW: 0.07,
    foot: 0x2a2420,
    neck: { at: [0, 0.1, 0.32], len: 0.3, w: 0.14, d: 0.2 },
    head: { at: [0, 0.02, 0.12], size: [0.15, 0.17, 0.3], box: true },
    ears: { kind: 'flop', at: [0.1, 0.06, 0.0], s: 0.1 },
    eyes: { at: [0.08, 0.05, 0.1], s: 0.025 },
    tail: { at: [0, 0.15, -0.37], len: 0.1, w: 0.05 },
  });
  rig
    .pair((s) => rig.cone('head', [0.05 * s, 0.14, -0.04], [0.035, 0.18, 0.04], 0x6a6058, [-0.7, 0, 0], true))
    .box('head', [0, -0.12, 0.18], [0.04, 0.1, 0.04], 'dark', undefined, true);
  return {
    id: 'goat',
    label: 'goat',
    bones,
    parts: rig.parts,
    coats: [
      { coat: 0xf2efe6, belly: 0xe8e2d6, dark: 0xd8d2c8, mark: 0xd8d2c8 },
      { coat: 0x8a5a36, belly: 0xe2c8a0, dark: 0x3a2618, mark: 0x3a2618 },
      { coat: 0x2a2624, belly: 0x5a5450, dark: 0x1a1816, mark: 0xf2efe6 },
      { coat: 0xc8a070, belly: 0xf2e2c0, dark: 0x5a4030, mark: 0x5a4030 },
    ],
    bodyY: 0.68,
    motion: motion({ swing: 0.55, stride: 0.8, lieDrop: 0.36, neckRest: 0.5, neckGraze: 1.2, headRest: 0.3, headGraze: 0.4, tailUp: 0.6, tailSwish: 0.4, tailRate: 4 }),
    life: {
      walk: 1.1,
      run: 3,
      acts: [
        ['graze', 5, 4, 10],
        ['walk', 4, 3, 8],
        ['perch', 3, 5, 14],
        ['idle', 2, 2, 6],
        ['lie', 1, 8, 18],
      ],
      water: 'no',
      perches: true,
      margin: 1.2,
      shy: 0.8,
      turn: 2.4,
    },
    size: [0.88, 1.08],
  };
}

function sheep(): SpeciesDef {
  const { bones, rig } = quad({
    hip: 0.68,
    body: [0.58, 0.55, 0.9],
    legX: 0.13,
    frontZ: 0.28,
    backZ: -0.28,
    legTop: -0.16,
    legW: 0.07,
    neck: { at: [0, 0.08, 0.38], len: 0.18, w: 0.2, d: 0.22 },
    head: { at: [0, 0.03, 0.12], size: [0.16, 0.18, 0.28], box: true },
    ears: { kind: 'flop', at: [0.1, 0.05, 0.0], s: 0.09 },
    eyes: { at: [0.08, 0.05, 0.1], s: 0.025 },
    tail: { at: [0, 0.05, -0.45], len: 0.12, w: 0.08 },
  });
  for (const p of rig.parts) if (p.bone >= BONE.fl && p.bone <= BONE.br) p.tone = 'dark';
  for (const p of rig.parts) if (p.bone === BONE.head) p.tone = p.tone === 'coat' ? 'dark' : p.tone;
  rig.ball('head', [0, 0.12, 0.0], [0.18, 0.1, 0.16], 'coat', undefined, true).ball('body', [0, 0.18, 0.1], [0.46, 0.3, 0.7], 'coat', undefined, true);
  return {
    id: 'sheep',
    label: 'sheep',
    bones,
    parts: rig.parts,
    coats: [
      { coat: 0xf2ece0, belly: 0xe8e2d6, dark: 0x2a2624, mark: 0x2a2624 },
      { coat: 0xeae2d2, belly: 0xe0d8c8, dark: 0xeae2d2, mark: 0xd8cfc0 },
    ],
    bodyY: 0.68,
    motion: motion({ swing: 0.5, stride: 0.8, lieDrop: 0.36, neckRest: 0.6, neckGraze: 1.2, headRest: 0.2, headGraze: 0.4, tailUp: -0.8, tailSwish: 0.3, tailRate: 3 }),
    life: {
      walk: 0.9,
      run: 3,
      acts: [
        ['graze', 7, 6, 16],
        ['walk', 3, 3, 8],
        ['lie', 2, 10, 24],
        ['idle', 1, 2, 6],
      ],
      water: 'no',
      margin: 1.2,
      shy: 0.8,
      herd: 6,
      turn: 1.8,
    },
    size: [0.9, 1.08],
  };
}

function pig(): SpeciesDef {
  const { bones, rig } = quad({
    hip: 0.48,
    body: [0.48, 0.48, 0.9],
    legX: 0.13,
    frontZ: 0.28,
    backZ: -0.28,
    legTop: -0.15,
    legW: 0.09,
    foot: 'dark',
    neck: { at: [0, 0.02, 0.4], len: 0.06, w: 0.34, d: 0.3 },
    head: { at: [0, 0.0, 0.14], size: [0.3, 0.3, 0.3] },
    muzzle: { at: [0, -0.04, 0.3], size: [0.14, 0.12, 0.08], tone: 'mark' },
    ears: { kind: 'flop', at: [0.11, 0.12, 0.05], s: 0.11 },
    eyes: { at: [0.08, 0.06, 0.12], s: 0.025 },
    tail: { at: [0, 0.1, -0.45], len: 0.12, w: 0.03 },
  });
  return {
    id: 'pig',
    label: 'pig',
    bones,
    parts: rig.parts,
    coats: [
      { coat: 0xf0b0a8, belly: 0xf4c4bc, dark: 0xc8807a, mark: 0xe8988e },
      { coat: 0xf0c8b8, belly: 0xf4d4c8, dark: 0x3a2a24, mark: 0xe8a898 },
      { coat: 0x5a3a2a, belly: 0x6a4a3a, dark: 0x2a1a14, mark: 0x8a6a5a },
    ],
    bodyY: 0.48,
    motion: motion({ swing: 0.45, stride: 0.6, lieDrop: 0.3, neckRest: 0.2, neckGraze: 0.7, headRest: 0, headGraze: 0.4, tailUp: 0.6, tailSwish: 0.6, tailRate: 5 }),
    life: {
      walk: 0.8,
      run: 2.5,
      acts: [
        ['graze', 5, 5, 12],
        ['lie', 4, 12, 30],
        ['walk', 3, 3, 8],
        ['idle', 1, 2, 5],
      ],
      water: 'no',
      margin: 1,
      shy: 0.6,
      turn: 1.8,
    },
    size: [0.9, 1.1],
  };
}

function llama(): SpeciesDef {
  const { bones, rig } = quad({
    hip: 1.0,
    body: [0.48, 0.55, 1.0],
    legX: 0.14,
    frontZ: 0.33,
    backZ: -0.35,
    legTop: -0.15,
    legW: 0.1,
    foot: 'dark',
    neck: { at: [0, 0.12, 0.42], len: 0.8, w: 0.22, d: 0.26 },
    head: { at: [0, 0.03, 0.1], size: [0.18, 0.2, 0.34], box: true },
    muzzle: { at: [0, -0.04, 0.28], size: [0.14, 0.13, 0.1] },
    ears: { kind: 'point', at: [0.06, 0.18, -0.04], s: 0.14 },
    eyes: { at: [0.09, 0.06, 0.08], s: 0.03 },
    tail: { at: [0, 0.15, -0.5], len: 0.18, w: 0.08 },
  });
  return {
    id: 'llama',
    label: 'llama',
    bones,
    parts: rig.parts,
    coats: [
      { coat: 0xf2ece0, belly: 0xe8e0d0, dark: 0x3a3028, mark: 0x8a6a48 },
      { coat: 0x8a5a36, belly: 0xa87a50, dark: 0x2a1a12, mark: 0xf2ece0 },
      { coat: 0xd8c0a0, belly: 0xe8d8c0, dark: 0x5a4030, mark: 0x5a4030 },
    ],
    bodyY: 1.0,
    motion: motion({ swing: 0.45, stride: 1.1, lieDrop: 0.6, neckRest: 0.1, neckGraze: 1.5, headRest: -0.1, headGraze: 0.4, tailUp: -0.2, tailSwish: 0.3 }),
    life: {
      walk: 0.9,
      run: 3,
      acts: [
        ['graze', 5, 5, 12],
        ['walk', 3, 4, 10],
        ['idle', 3, 3, 8],
        ['lie', 1.5, 10, 24],
      ],
      water: 'no',
      margin: 1.2,
      shy: 1.5,
      turn: 1.6,
    },
    size: [0.92, 1.06],
  };
}

function rabbit(): SpeciesDef {
  const bones: Partial<Record<BoneName, V3>> = {
    body: [0, 0.14, 0],
    neck: [0, 0.06, 0.09],
    head: [0, 0.03, 0],
    fl: [-0.04, -0.06, 0.07],
    fr: [0.04, -0.06, 0.07],
    bl: [-0.05, -0.06, -0.06],
    br: [0.05, -0.06, -0.06],
    tail: [0, 0.02, -0.12],
  };
  const r = new Rig()
    .ball('body', [0, 0, 0], [0.17, 0.17, 0.26], 'coat')
    .ball('head', [0, 0.03, 0.05], [0.11, 0.11, 0.12], 'coat')
    .pair((s, _side, r) => r.box('head', [0.025 * s, 0.13, 0.0], [0.03, 0.15, 0.015], 'coat', [-0.2, 0, -0.1 * s]))
    .pair((s, _side, r) => r.box('head', [0.04 * s, 0.05, 0.08], [0.015, 0.015, 0.015], 0x15120f, undefined, true))
    .ball('tail', [0, 0, 0], [0.06, 0.06, 0.06], 'belly');
  for (const leg of ['fl', 'fr'] as const) r.box(leg, [0, -0.03, 0], [0.025, 0.08, 0.03], 'coat');
  for (const leg of ['bl', 'br'] as const) r.box(leg, [0, -0.05, 0.03], [0.035, 0.04, 0.12], 'coat');
  return {
    id: 'rabbit',
    label: 'rabbit',
    bones,
    parts: r.parts,
    coats: [
      { coat: 0xf2efe8, belly: 0xffffff, dark: 0x8a7a70, mark: 0x8a7a70 },
      { coat: 0x8a6a4a, belly: 0xf2e8d8, dark: 0x4a3a2a, mark: 0x4a3a2a },
      { coat: 0x7a7a7a, belly: 0xe8e8e8, dark: 0x3a3a3a, mark: 0x3a3a3a },
      { coat: 0x2a2624, belly: 0xf2efe8, dark: 0x1a1816, mark: 0xf2efe8 },
    ],
    bodyY: 0.14,
    motion: motion({ swing: 0.9, stride: 0.55, gait: 'hop', lieDrop: 0.05, neckRest: 0.2, neckGraze: 0.7, headRest: -0.2, headGraze: 0.4, tailUp: 0.3, tailSwish: 0 }),
    life: {
      walk: 1.1,
      run: 3.5,
      acts: [
        ['graze', 6, 3, 10],
        ['walk', 3, 1, 4],
        ['idle', 2, 2, 6],
        ['lie', 1, 6, 14],
        ['run', 1, 1, 2],
      ],
      water: 'no',
      margin: 0.8,
      shy: 1.2,
      turn: 4,
    },
    size: [0.9, 1.1],
  };
}

/** A bird on two legs: body, neck and head, a beak, wings that fold or beat, a tail. */
function bird(o: {
  id: Species;
  label: string;
  hip: number;
  body: V3;
  legLen: number;
  legW: number;
  legTone: Tone;
  neck: { at: V3; len: number; w: number };
  head: number;
  beak: { size: V3; tone: Tone; at?: V3; rot?: V3; box?: boolean };
  wing: V3;
  tail?: { at: V3; size: V3; tone: Tone };
  coats: Coat[];
  motion: Partial<Motion>;
  life: Life;
  size?: [number, number];
}): SpeciesDef {
  const bones: Partial<Record<BoneName, V3>> = {
    body: [0, o.hip, 0],
    neck: o.neck.at,
    head: [0, o.neck.len, 0],
    fl: [-o.body[0] * 0.22, -o.body[1] * 0.3, 0],
    fr: [o.body[0] * 0.22, -o.body[1] * 0.3, 0],
    wingL: [-o.body[0] * 0.45, o.body[1] * 0.15, 0.02],
    wingR: [o.body[0] * 0.45, o.body[1] * 0.15, 0.02],
  };
  const legLen = o.hip - o.body[1] * 0.3;
  const r = new Rig()
    .ball('body', [0, 0, 0], o.body, 'coat')
    .box('neck', [0, o.neck.len / 2, 0], [o.neck.w, o.neck.len + o.neck.w, o.neck.w], 'coat')
    .ball('head', [0, 0, 0.01], [o.head, o.head, o.head * 1.1], 'coat')
    .pair((s, _side, r) => r.box('head', [o.head * 0.42 * s, o.head * 0.12, o.head * 0.18], [o.head * 0.16, o.head * 0.16, o.head * 0.16], 0x15120f, undefined, true));
  const bk = o.beak;
  if (bk.box) r.box('head', bk.at ?? [0, -o.head * 0.05, o.head * 0.5 + bk.size[2] / 2], bk.size, bk.tone, bk.rot);
  else r.cone('head', bk.at ?? [0, -o.head * 0.05, o.head * 0.5 + bk.size[1] / 2], bk.size, bk.tone, bk.rot ?? [Math.PI / 2, 0, 0]);
  for (const leg of ['fl', 'fr'] as const) {
    r.box(leg, [0, -legLen / 2, 0], [o.legW, legLen, o.legW], o.legTone);
    r.box(leg, [0, -legLen + 0.01, o.legW * 2], [o.legW * 2.5, 0.02, o.legW * 4], o.legTone, undefined, true);
  }
  r.box('wingL', [-o.wing[0] / 2, -o.wing[1] * 0.42, -o.wing[2] * 0.2], o.wing, 'mark');
  r.box('wingR', [o.wing[0] / 2, -o.wing[1] * 0.42, -o.wing[2] * 0.2], o.wing, 'mark');
  if (o.tail) r.box('body', o.tail.at, o.tail.size, o.tail.tone);
  return {
    id: o.id,
    label: o.label,
    bones,
    parts: r.parts,
    coats: o.coats,
    bodyY: o.hip,
    motion: motion({ gait: 'biped', swing: 0.6, stride: o.hip * 0.8, lieDrop: legLen * 0.8, neckRest: 0, neckGraze: 1.2, headRest: 0, headGraze: 0.6, tailUp: 0, tailSwish: 0, ...o.motion }),
    life: o.life,
    size: o.size ?? [0.9, 1.1],
  };
}

function penguin(): SpeciesDef {
  const d = bird({
    id: 'penguin',
    label: 'penguin',
    hip: 0.36,
    body: [0.24, 0.42, 0.22],
    legLen: 0.12,
    legW: 0.04,
    legTone: 0xf2932e,
    neck: { at: [0, 0.18, 0.01], len: 0.04, w: 0.12 },
    head: 0.15,
    beak: { size: [0.04, 0.09, 0.035], tone: 0xf2932e },
    wing: [0.03, 0.26, 0.11],
    coats: [{ coat: 0x1e2228, belly: 0xf6f4ee, dark: 0x1e2228, mark: 0x1e2228 }],
    motion: { swing: 0.5, stride: 0.22, waddle: 0.18, wingFlap: 0.4, neckGraze: 0.6, swimDrop: 0.12, swimPitch: 1.45, lieDrop: 0.24, lie: 'belly' },
    life: {
      walk: 0.45,
      run: 1.2,
      acts: [
        ['swim', 5, 6, 18],
        ['idle', 3, 3, 10],
        ['walk', 3, 3, 8],
        ['perch', 3, 5, 14],
        ['special', 1, 2, 3],
      ],
      water: 'swim',
      perches: true,
      margin: 0.8,
      shy: 1,
      herd: 5,
      special: 'flap',
      turn: 3,
    },
  });
  // the white front and a yellow flash by the eye
  d.parts.push({ bone: BONE.body, prim: BALL, at: [0, -0.02, 0.05], size: [0.2, 0.36, 0.16], tone: 'belly' });
  d.parts.push({ bone: BONE.head, prim: BOX, at: [0.06, 0.03, 0.02], size: [0.03, 0.02, 0.06], tone: 0xf4d68a, detail: true });
  d.parts.push({ bone: BONE.head, prim: BOX, at: [-0.06, 0.03, 0.02], size: [0.03, 0.02, 0.06], tone: 0xf4d68a, detail: true });
  return d;
}

function sealion(): SpeciesDef {
  const bones: Partial<Record<BoneName, V3>> = {
    body: [0, 0.32, 0],
    neck: [0, 0.12, 0.45],
    head: [0, 0.4, 0],
    fl: [-0.24, -0.15, 0.3],
    fr: [0.24, -0.15, 0.3],
    tail: [0, -0.12, -0.62],
  };
  const r = new Rig()
    .ball('body', [0, 0, 0], [0.5, 0.48, 1.3], 'coat')
    .ball('body', [0, -0.05, -0.55], [0.36, 0.32, 0.6], 'coat')
    .box('neck', [0, 0.2, 0], [0.28, 0.48, 0.3], 'coat', [0.15, 0, 0])
    .ball('head', [0, 0.02, 0.08], [0.24, 0.22, 0.3], 'coat')
    .box('head', [0, -0.02, 0.24], [0.11, 0.09, 0.12], 'dark')
    .pair((s, _side, r) => r.box('head', [0.08 * s, 0.05, 0.14], [0.03, 0.03, 0.03], 0x15120f, undefined, true))
    .pair((s, _side, r) => r.box('head', [0.06 * s, -0.04, 0.28], [0.12, 0.005, 0.005], 0xe8e0d0, [0, 0.3 * s, 0], true))
    .box('tail', [0.12, -0.05, -0.12], [0.18, 0.04, 0.3], 'dark', [0, 0.4, 0])
    .box('tail', [-0.12, -0.05, -0.12], [0.18, 0.04, 0.3], 'dark', [0, -0.4, 0]);
  for (const f of ['fl', 'fr'] as const) r.box(f, [0, -0.08, 0.08], [0.1, 0.04, 0.34], 'dark', [0.2, 0, 0]);
  return {
    id: 'sealion',
    label: 'sea lion',
    bones,
    parts: r.parts,
    coats: [
      { coat: 0x5a4030, belly: 0x6a5040, dark: 0x3a2a20, mark: 0x3a2a20 },
      { coat: 0x7a5a40, belly: 0x8a6a50, dark: 0x4a3828, mark: 0x4a3828 },
    ],
    bodyY: 0.32,
    motion: motion({ swing: 0.5, stride: 0.7, gait: 'crawl', lieDrop: 0.12, neckRest: -0.1, neckGraze: 0.8, headRest: 0.2, headGraze: 0.3, tailUp: 0, tailSwish: 0.3, tailRate: 2, jaw: 0, swimDrop: 0.08, swimPitch: 0.15, bob: 0.06 }),
    life: {
      walk: 0.6,
      run: 1.4,
      acts: [
        ['swim', 8, 8, 24],
        ['perch', 4, 8, 20],
        ['idle', 2, 3, 8],
        ['special', 1, 2, 3],
      ],
      water: 'swim',
      perches: true,
      margin: 1,
      shy: 2,
      special: 'bark',
      turn: 2,
    },
    size: [0.9, 1.1],
  };
}

function flamingo(): SpeciesDef {
  const d = bird({
    id: 'flamingo',
    label: 'flamingo',
    hip: 1.0,
    body: [0.22, 0.2, 0.36],
    legLen: 0.9,
    legW: 0.025,
    legTone: 0xe87a8a,
    neck: { at: [0, 0.06, 0.13], len: 0.55, w: 0.045 },
    head: 0.07,
    beak: { size: [0.04, 0.05, 0.12], tone: 0x1e1e22, box: true, at: [0, -0.04, 0.08], rot: [0.6, 0, 0] },
    wing: [0.03, 0.12, 0.26],
    tail: { at: [0, 0.02, -0.2], size: [0.1, 0.04, 0.1], tone: 'dark' },
    coats: [
      { coat: 0xf0889a, belly: 0xf4a4b0, dark: 0x1e1e22, mark: 0xe86a80 },
      { coat: 0xf4a0ac, belly: 0xf6b8c0, dark: 0x1e1e22, mark: 0xf0889a },
    ],
    motion: { swing: 0.45, stride: 0.6, neckRest: -0.15, neckGraze: 2.4, headRest: 0.3, headGraze: 0.8, wingFlap: 1.0, lieDrop: 0.5 },
    life: {
      walk: 0.45,
      run: 1.5,
      acts: [
        ['idle', 6, 6, 20],
        ['graze', 4, 4, 12],
        ['walk', 3, 4, 10],
        ['special', 0.8, 2, 3],
      ],
      water: 'wade',
      margin: 1,
      shy: 3,
      herd: 4,
      special: 'flap',
      turn: 1.6,
    },
  });
  return d;
}

function pelican(): SpeciesDef {
  return bird({
    id: 'pelican',
    label: 'pelican',
    hip: 0.55,
    body: [0.34, 0.32, 0.6],
    legLen: 0.3,
    legW: 0.04,
    legTone: 0xf2932e,
    neck: { at: [0, 0.1, 0.22], len: 0.3, w: 0.08 },
    head: 0.11,
    beak: { size: [0.07, 0.1, 0.42], tone: 0xf2b84a, box: true, at: [0, -0.04, 0.26], rot: [0.25, 0, 0] },
    wing: [0.04, 0.2, 0.42],
    tail: { at: [0, 0.04, -0.32], size: [0.18, 0.05, 0.12], tone: 'coat' },
    coats: [{ coat: 0xf6f2ea, belly: 0xf6f2ea, dark: 0x2a2624, mark: 0xe8e2d8 }],
    motion: { swing: 0.5, stride: 0.4, waddle: 0.1, neckRest: -0.5, headRest: 0.5, neckGraze: 1.4, wingFlap: 0.9, swimDrop: 0.0, lieDrop: 0.25 },
    life: {
      walk: 0.5,
      run: 1.4,
      acts: [
        ['swim', 6, 8, 24],
        ['idle', 3, 4, 12],
        ['walk', 2, 3, 8],
        ['special', 0.8, 2, 3],
      ],
      water: 'swim',
      margin: 1,
      shy: 2.5,
      special: 'flap',
      turn: 1.5,
    },
  });
}

function ostrich(): SpeciesDef {
  const d = bird({
    id: 'ostrich',
    label: 'ostrich',
    hip: 1.25,
    body: [0.62, 0.55, 0.9],
    legLen: 1.05,
    legW: 0.08,
    legTone: 0xc89a8a,
    neck: { at: [0, 0.15, 0.32], len: 0.95, w: 0.08 },
    head: 0.12,
    beak: { size: [0.06, 0.12, 0.05], tone: 0xd8b8a0 },
    wing: [0.06, 0.32, 0.5],
    tail: { at: [0, 0.12, -0.45], size: [0.32, 0.22, 0.2], tone: 'mark' },
    coats: [
      { coat: 0x1e1e20, belly: 0x2a2a2c, dark: 0x1e1e20, mark: 0xf2efe6 },
      { coat: 0x8a7a68, belly: 0x9a8a78, dark: 0x5a4a3a, mark: 0xc8b8a0 },
    ],
    motion: { swing: 0.6, stride: 1.8, neckRest: -0.1, neckGraze: 1.6, headRest: 0.1, headGraze: 0.8, wingFlap: 0.5, lieDrop: 0.8 },
    life: {
      walk: 1.2,
      run: 8,
      acts: [
        ['walk', 4, 4, 10],
        ['graze', 4, 4, 10],
        ['idle', 2, 3, 8],
        ['run', 1, 3, 5],
        ['lie', 0.6, 10, 20],
      ],
      water: 'no',
      margin: 2,
      shy: 6,
      herd: 10,
      turn: 2,
    },
  });
  // fluffy wing feathers, white at the tips
  d.parts.push({ bone: BONE.wingL, prim: BALL, at: [-0.05, -0.05, -0.2], size: [0.1, 0.22, 0.3], tone: 'mark', detail: true });
  d.parts.push({ bone: BONE.wingR, prim: BALL, at: [0.05, -0.05, -0.2], size: [0.1, 0.22, 0.3], tone: 'mark', detail: true });
  // thick thighs
  d.parts.push({ bone: BONE.fl, prim: BALL, at: [0, -0.18, 0], size: [0.16, 0.32, 0.2], tone: 0xc89a8a });
  d.parts.push({ bone: BONE.fr, prim: BALL, at: [0, -0.18, 0], size: [0.16, 0.32, 0.2], tone: 0xc89a8a });
  return d;
}

function chicken(): SpeciesDef {
  const d = bird({
    id: 'chicken',
    label: 'chicken',
    hip: 0.28,
    body: [0.16, 0.17, 0.24],
    legLen: 0.18,
    legW: 0.018,
    legTone: 0xf2b84a,
    neck: { at: [0, 0.07, 0.08], len: 0.07, w: 0.06 },
    head: 0.08,
    beak: { size: [0.025, 0.04, 0.02], tone: 0xf2b84a },
    wing: [0.025, 0.1, 0.16],
    tail: { at: [0, 0.08, -0.12], size: [0.04, 0.12, 0.08], tone: 'dark' },
    coats: [
      { coat: 0xb8643a, belly: 0xc8784a, dark: 0x3a2a20, mark: 0x9a5030 },
      { coat: 0xf2efe6, belly: 0xf6f2ea, dark: 0xe0dcd0, mark: 0xe8e4da },
      { coat: 0x2a2624, belly: 0x3a3634, dark: 0x1a5a3a, mark: 0x2a2624 },
    ],
    motion: { swing: 0.7, stride: 0.15, neckGraze: 1.4, headGraze: 0.6, wingFlap: 0.8, lieDrop: 0.12 },
    life: {
      walk: 0.5,
      run: 2,
      acts: [
        ['graze', 6, 2, 6],
        ['walk', 4, 2, 5],
        ['idle', 2, 1, 4],
        ['special', 0.6, 1, 2],
        ['run', 0.5, 1, 2],
      ],
      water: 'no',
      margin: 0.8,
      shy: 1,
      special: 'flap',
      turn: 4,
    },
  });
  d.parts.push({ bone: BONE.head, prim: BOX, at: [0, 0.06, 0.01], size: [0.012, 0.04, 0.05], tone: 0xd8412f, detail: true });
  d.parts.push({ bone: BONE.head, prim: BOX, at: [0, -0.04, 0.035], size: [0.012, 0.03, 0.015], tone: 0xd8412f, detail: true });
  return d;
}

function duck(): SpeciesDef {
  return bird({
    id: 'duck',
    label: 'duck',
    hip: 0.2,
    body: [0.17, 0.14, 0.28],
    legLen: 0.1,
    legW: 0.02,
    legTone: 0xf2932e,
    neck: { at: [0, 0.05, 0.1], len: 0.07, w: 0.05 },
    head: 0.08,
    beak: { size: [0.045, 0.02, 0.06], tone: 0xf2b84a, box: true },
    wing: [0.025, 0.08, 0.18],
    tail: { at: [0, 0.03, -0.14], size: [0.07, 0.03, 0.06], tone: 'dark' },
    coats: [
      { coat: 0x9a8a78, belly: 0xb8a890, dark: 0x2a2624, mark: 0x7a6a58 },
      { coat: 0xb8b2a8, belly: 0xa89a88, dark: 0x1a1816, mark: 0x8a8278 },
      { coat: 0xf6f4ee, belly: 0xf6f4ee, dark: 0xe8e4da, mark: 0xf0ece4 },
    ],
    motion: { swing: 0.7, stride: 0.15, waddle: 0.15, neckGraze: 1.0, headGraze: 0.6, wingFlap: 0.8, swimDrop: 0.0, lieDrop: 0.08 },
    life: {
      walk: 0.4,
      run: 1.2,
      acts: [
        ['swim', 8, 8, 24],
        ['walk', 2, 3, 6],
        ['idle', 2, 2, 6],
        ['special', 0.6, 1, 2],
      ],
      water: 'swim',
      margin: 0.6,
      shy: 1.5,
      herd: 3,
      special: 'flap',
      turn: 3,
    },
  });
}

function parrot(toucan: boolean): SpeciesDef {
  const d = bird({
    id: toucan ? 'toucan' : 'parrot',
    label: toucan ? 'toucan' : 'parrot',
    hip: 0.2,
    body: [0.11, 0.16, 0.12],
    legLen: 0.06,
    legW: 0.015,
    legTone: 0x3a3634,
    neck: { at: [0, 0.07, 0.02], len: 0.03, w: 0.06 },
    head: 0.08,
    beak: toucan ? { size: [0.05, 0.06, 0.18], tone: 0xf2932e, box: true, at: [0, -0.005, 0.12] } : { size: [0.035, 0.05, 0.04], tone: 0xe8e0d0, rot: [2.2, 0, 0] },
    wing: [0.02, 0.13, 0.16],
    tail: { at: [0, -0.1, -0.12], size: [0.05, 0.02, toucan ? 0.14 : 0.32], tone: 'dark' },
    coats: toucan
      ? [{ coat: 0x1a1a1e, belly: 0xf6f2e0, dark: 0x1a1a1e, mark: 0x1a1a1e }]
      : [
          { coat: 0xd8282a, belly: 0xd8282a, dark: 0x2a5ac8, mark: 0xf2c030 },
          { coat: 0x2a6ad8, belly: 0xf2c030, dark: 0x2a6ad8, mark: 0x2a6ad8 },
          { coat: 0x3aa84a, belly: 0x3aa84a, dark: 0x2a6ad8, mark: 0xd8282a },
          { coat: 0xf2c030, belly: 0xf29a30, dark: 0x3aa84a, mark: 0x2a6ad8 },
        ],
    motion: { swing: 0.5, stride: 0.1, neckGraze: 0.8, wingFlap: 1.1, lieDrop: 0.05 },
    life: {
      walk: 0.3,
      run: 4,
      acts: [
        ['fly', 6, 5, 14],
        ['perch', 5, 4, 14],
        ['idle', 1, 2, 5],
      ],
      water: 'no',
      flies: true,
      perches: true,
      margin: 2,
      shy: 1.2,
      turn: 3,
    },
  });
  if (toucan) d.parts.push({ bone: BONE.head, prim: BOX, at: [0, 0.025, 0.14], size: [0.052, 0.02, 0.1], tone: 0xf4d030, detail: true });
  return d;
}

function crocodile(): SpeciesDef {
  const bones: Partial<Record<BoneName, V3>> = {
    body: [0, 0.24, 0],
    neck: [0, 0.02, 0.78],
    head: [0, 0.0, 0.18],
    jaw: [0, -0.05, 0.0],
    fl: [-0.34, -0.05, 0.55],
    fr: [0.34, -0.05, 0.55],
    bl: [-0.36, -0.05, -0.55],
    br: [0.36, -0.05, -0.55],
    tail: [0, 0.0, -0.8],
    tail2: [0, 0, -0.85],
  };
  const r = new Rig()
    .box('body', [0, 0, 0], [0.62, 0.32, 1.7], 'coat')
    .box('body', [0, 0.17, 0], [0.4, 0.04, 1.6], 'dark', undefined, true)
    .box('neck', [0, 0, 0.08], [0.46, 0.27, 0.34], 'coat')
    .box('head', [0, 0.04, 0.42], [0.36, 0.14, 0.82], 'coat')
    .pair((s, _side, r) => r.box('head', [0.11 * s, 0.13, 0.15], [0.07, 0.06, 0.07], 'mark', undefined, true))
    .box('jaw', [0, -0.03, 0.4], [0.32, 0.08, 0.78], 'belly')
    .box('tail', [0, 0, -0.42], [0.42, 0.24, 0.9], 'coat')
    .box('tail2', [0, -0.02, -0.4], [0.24, 0.16, 0.85], 'coat')
    .box('tail2', [0, 0.1, -0.4], [0.05, 0.06, 0.8], 'dark', undefined, true);
  for (const leg of ['fl', 'fr', 'bl', 'br'] as const) {
    const s = leg === 'fl' || leg === 'bl' ? -1 : 1;
    r.box(leg, [0.12 * s, -0.06, 0], [0.26, 0.1, 0.12], 'coat');
    r.box(leg, [0.24 * s, -0.14, 0.04], [0.1, 0.14, 0.14], 'coat');
  }
  return {
    id: 'crocodile',
    label: 'crocodile',
    bones,
    parts: r.parts,
    coats: [
      { coat: 0x4a5a3a, belly: 0xc8c098, dark: 0x2a3424, mark: 0xd8c050 },
      { coat: 0x5a6040, belly: 0xc8c098, dark: 0x32382a, mark: 0xd8c050 },
    ],
    bodyY: 0.24,
    motion: motion({ swing: 0.5, stride: 0.6, gait: 'crawl', lieDrop: 0.06, neckRest: 0, neckGraze: 0, headRest: 0, headGraze: 0, tailUp: 0, tailSwish: 0.25, tailRate: 0.6, jaw: 0.7, swimDrop: 0.08 }),
    life: {
      walk: 0.35,
      run: 1.5,
      acts: [
        ['lie', 6, 20, 60],
        ['swim', 5, 14, 40],
        ['special', 1.2, 4, 8],
        ['walk', 1, 4, 8],
      ],
      water: 'swim',
      margin: 1.2,
      shy: 1,
      special: 'yawn',
      turn: 0.6,
    },
    size: [0.85, 1.1],
  };
}

function cow(): SpeciesDef {
  const { bones, rig } = quad({
    hip: 0.95,
    body: [0.8, 0.84, 1.75],
    legX: 0.25,
    frontZ: 0.62,
    backZ: -0.64,
    legTop: -0.26,
    legW: 0.15,
    foot: 'dark',
    neck: { at: [0, 0.12, 0.8], len: 0.32, w: 0.38, d: 0.52 },
    head: { at: [0, 0.0, 0.26], size: [0.34, 0.38, 0.56], box: true },
    muzzle: { at: [0, -0.1, 0.52], size: [0.3, 0.22, 0.14], tone: 'belly' },
    ears: { kind: 'flop', at: [0.22, 0.1, 0.02], s: 0.18 },
    eyes: { at: [0.17, 0.08, 0.2], s: 0.04 },
    tail: { at: [0, 0.3, -0.86], len: 0.85, w: 0.05, tuft: 'dark' },
    jaw: { at: [0, -0.14, 0.32], size: [0.24, 0.08, 0.3] },
  });
  // a white blaze down the face (or the same colour, on a plain coat)
  rig.box('head', [0, 0.04, 0.29], [0.16, 0.28, 0.02], 'mark', undefined, true);
  // a bony back and hips
  rig.box('body', [0, 0.36, -0.1], [0.42, 0.14, 1.3], 'coat');
  // black patches on the first coat (the black and white one)
  const patch = (at: V3, size: V3) => rig.parts.push({ bone: BONE.body, prim: BALL, at, size, tone: 'dark', coat: 0 });
  patch([0.02, 0.1, 0.42], [0.84, 0.62, 0.56]);
  patch([-0.03, 0.06, -0.12], [0.86, 0.7, 0.5]);
  patch([0.03, 0.16, -0.55], [0.8, 0.5, 0.42]);
  rig.parts.push({ bone: BONE.head, prim: BOX, at: [0, 0.1, 0.05], size: [0.36, 0.22, 0.4], tone: 'dark', coat: 0 });
  // long horns on the second coat (the shaggy ginger one), a fringe and a shaggy coat
  for (const s of [-1, 1]) rig.parts.push({ bone: BONE.head, prim: CONE, at: [0.28 * s, 0.2, 0.0], size: [0.07, 0.5, 0.07], tone: 0xe8dcc0, rot: [0.3, 0, -1.2 * s], coat: 1 });
  rig.parts.push({ bone: BONE.head, prim: BOX, at: [0, 0.16, 0.2], size: [0.38, 0.14, 0.28], tone: 'coat', coat: 1 });
  rig.parts.push({ bone: BONE.body, prim: BALL, at: [0, -0.06, 0], size: [0.9, 0.88, 1.8], tone: 'coat', coat: 1 });
  return {
    id: 'cow',
    label: 'cow',
    bones,
    parts: rig.parts,
    coats: [
      { coat: 0xf2efe8, belly: 0xf0c8c0, dark: 0x1e1c1c, mark: 0xf2efe8 },
      { coat: 0xb8642e, belly: 0x3a2a24, dark: 0x5a3018, mark: 0xb8642e },
      { coat: 0x8a4a2a, belly: 0xe8c8b8, dark: 0x3a2018, mark: 0xf2ece0 },
    ],
    bodyY: 0.95,
    motion: motion({ swing: 0.4, stride: 1.3, lieDrop: 0.52, neckRest: 0.9, neckGraze: 0.9, headRest: 0.3, headGraze: 0.5, tailUp: -1.4, tailSwish: 0.45, tailRate: 1.4, jaw: 0.4, bob: 0.03 }),
    life: {
      walk: 0.85,
      run: 3.6,
      acts: [
        ['graze', 8, 6, 16],
        ['walk', 3, 4, 10],
        ['lie', 3, 12, 30],
        ['idle', 2, 3, 8],
        ['special', 0.5, 2, 3],
      ],
      water: 'no',
      margin: 1.8,
      shy: 2.5,
      herd: 10,
      special: 'yawn',
      turn: 1.2,
    },
    size: [0.92, 1.06],
    young: [0.17, 0.58],
    solid: [0.4, 0.62, 0.9],
  };
}

function horse(): SpeciesDef {
  const { bones, rig } = quad({
    hip: 1.22,
    body: [0.64, 0.76, 1.62],
    legX: 0.19,
    frontZ: 0.56,
    backZ: -0.56,
    legTop: -0.22,
    legW: 0.12,
    foot: 0x2a2420,
    neck: { at: [0, 0.18, 0.66], len: 0.82, w: 0.26, d: 0.46 },
    head: { at: [0, 0.02, 0.3], size: [0.25, 0.3, 0.7], box: true },
    muzzle: { at: [0, -0.06, 0.64], size: [0.22, 0.22, 0.16], tone: 'dark' },
    ears: { kind: 'point', at: [0.08, 0.24, 0.0], s: 0.15 },
    eyes: { at: [0.14, 0.08, 0.18], s: 0.04 },
    tail: { at: [0, 0.24, -0.8], len: 0.8, w: 0.12, bushy: true },
  });
  for (const p of rig.parts) if (p.bone === BONE.tail) p.tone = 'dark';
  // the mane along the top of the neck, a forelock, and dark lower legs
  rig.box('neck', [0, 0.38, -0.2], [0.08, 0.92, 0.14], 'dark');
  rig.box('head', [0, 0.18, 0.04], [0.1, 0.14, 0.12], 'dark', undefined, true);
  for (const leg of ['fl', 'fr', 'bl', 'br'] as const) rig.box(leg, [0, -0.8, 0], [0.135, 0.4, 0.135], 'dark', undefined, true);
  // a white blaze
  rig.box('head', [0, 0.06, 0.36], [0.08, 0.04, 0.5], 'mark', undefined, true);
  return {
    id: 'horse',
    label: 'horse',
    bones,
    parts: rig.parts,
    coats: [
      { coat: 0x7a4a2a, belly: 0x6a3e22, dark: 0x1e1814, mark: 0x7a4a2a },
      { coat: 0xa85a2a, belly: 0x9a5024, dark: 0x8a4420, mark: 0xf2ece0 },
      { coat: 0xc8c4bc, belly: 0xbab6ae, dark: 0x8a8680, mark: 0xc8c4bc },
      { coat: 0x26221f, belly: 0x221e1b, dark: 0x161412, mark: 0xf2ece0 },
      { coat: 0xd8b880, belly: 0xceae78, dark: 0xf0e6d0, mark: 0xf2ece0 },
    ],
    bodyY: 1.22,
    motion: motion({ swing: 0.5, stride: 1.7, lieDrop: 0.7, standPitch: 0.75, neckRest: 0.45, neckGraze: 1.35, headRest: 0.55, headGraze: 0.4, tailUp: -1.2, tailSwish: 0.5, tailRate: 1.3, bob: 0.03 }),
    life: {
      walk: 1.4,
      run: 7,
      acts: [
        ['graze', 6, 5, 14],
        ['walk', 4, 4, 10],
        ['idle', 2, 3, 8],
        ['run', 1, 4, 8],
        ['stand', 0.25, 2, 3],
        ['lie', 0.5, 10, 20],
        ['special', 0.4, 4, 6],
      ],
      water: 'no',
      margin: 2.2,
      shy: 3.5,
      herd: 12,
      special: 'sprint',
      turn: 1.6,
    },
    size: [0.94, 1.06],
    young: [0.17, 0.62],
    solid: [0.34, 0.7, 0.85],
  };
}

/** Every species, by id. */
export const SPECIES: Record<Species, SpeciesDef> = {
  elephant: elephant(),
  giraffe: giraffe(),
  zebra: zebra(),
  rhino: rhino(),
  antelope: antelope(),
  camel: camel(),
  lion: lion(),
  tiger: bigCat('tiger'),
  cheetah: bigCat('cheetah'),
  gorilla: gorilla(),
  monkey: monkey(),
  bear: bear(false),
  polarbear: bear(true),
  wolf: wolf(),
  hippo: hippo(),
  panda: panda(),
  kangaroo: kangaroo(),
  meerkat: meerkat(),
  tortoise: tortoise(),
  goat: goat(),
  sheep: sheep(),
  pig: pig(),
  llama: llama(),
  rabbit: rabbit(),
  penguin: penguin(),
  sealion: sealion(),
  flamingo: flamingo(),
  pelican: pelican(),
  ostrich: ostrich(),
  chicken: chicken(),
  duck: duck(),
  parrot: parrot(false),
  toucan: parrot(true),
  crocodile: crocodile(),
  cow: cow(),
  horse: horse(),
};

/** Climbing, swimming and what they do up on a perch, by species. */
const EXTRA: Partial<Record<Species, Partial<Life>>> = {
  lion: { jump: 3.2, perchPose: 'lie' },
  tiger: { jump: 3.2, perchPose: 'lie', swimSpeed: 0.9 },
  cheetah: { jump: 3.2, perchPose: 'sit' },
  gorilla: { jump: 2.6, perchPose: 'sit' },
  monkey: { jump: 3.5, perchPose: 'sit' },
  bear: { jump: 2, perchPose: 'lie', swimSpeed: 0.8 },
  polarbear: { jump: 2, perchPose: 'lie', swimSpeed: 1.1 },
  wolf: { jump: 1.6, perchPose: 'lie' },
  panda: { jump: 2.2, perchPose: 'sit' },
  meerkat: { jump: 1, perchPose: 'stand' },
  goat: { jump: 2.4, perchPose: 'idle', curious: true },
  sheep: { curious: true },
  pig: { curious: true },
  llama: { curious: true },
  cow: { curious: true },
  horse: { curious: true },
  penguin: { jump: 1.6, perchPose: 'idle', swimSpeed: 2.2 },
  sealion: { jump: 0.8, perchPose: 'lie', swimSpeed: 2.6 },
  hippo: { swimSpeed: 0.5 },
  crocodile: { swimSpeed: 0.7 },
  duck: { swimSpeed: 0.45 },
  pelican: { swimSpeed: 0.5 },
  elephant: { swimSpeed: 0.8 },
  parrot: { perchPose: 'idle' },
  toucan: { perchPose: 'idle' },
};
for (const [id, extra] of Object.entries(EXTRA)) Object.assign(SPECIES[id as Species].life, extra);
