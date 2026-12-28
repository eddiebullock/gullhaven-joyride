// Wildacre Zoo, as data: its walks, its pens and who lives in each, their
// pools, perches and shelters, and the buildings. world/zoo.ts builds it,
// world/zooAnimals.ts keeps the animals in it, and world/terrain.ts tints
// the ground of each pen. Everything named here is made up.
//
// The zoo fills the inside of the Wildacre Ring (layout.ts): the main gate
// faces the Zoo Bridge on the north side, the aquatic pens line the north,
// the walking zoo is two columns of pens between three walks, and the east
// side is the Safari Plains, which the Safari Trail drives straight through.

export type Species =
  | 'meerkat'
  | 'tortoise'
  | 'goat'
  | 'sheep'
  | 'pig'
  | 'rabbit'
  | 'chicken'
  | 'duck'
  | 'llama'
  | 'parrot'
  | 'toucan'
  | 'kangaroo'
  | 'crocodile'
  | 'penguin'
  | 'sealion'
  | 'flamingo'
  | 'pelican'
  | 'lion'
  | 'tiger'
  | 'cheetah'
  | 'gorilla'
  | 'monkey'
  | 'bear'
  | 'wolf'
  | 'polarbear'
  | 'hippo'
  | 'panda'
  | 'elephant'
  | 'giraffe'
  | 'zebra'
  | 'rhino'
  | 'antelope'
  | 'ostrich'
  | 'camel'
  | 'cow'
  | 'horse';

/** What the ground of a pen is painted (world/terrain.ts). */
export type Floor = 'grass' | 'sand' | 'savanna' | 'dirt' | 'snow' | 'bark' | 'mud';

/**
 * How a pen is closed: a tall wire fence on posts, a low wall with glass
 * panels above it (the big cats and the bears), a wooden post and rail
 * fence (the farm), a stone wall, or nothing (inside the aviary dome).
 */
export type Fence = 'wire' | 'glass' | 'rail' | 'wall' | 'none';

export type Side = 'n' | 's' | 'e' | 'w';

/** A pool of water: an ellipse, its surface a little above the ground. */
export interface Pool {
  x: number;
  z: number;
  rx: number;
  rz: number;
  /** Water colour. */
  tint?: number;
  /** Ice floes in it. */
  ice?: boolean;
}

/** A flat top an animal can climb or jump onto: a rock, a platform, a mound. y is above the ground. */
export interface Perch {
  x: number;
  z: number;
  y: number;
  /** Half its size: x and z. */
  hx: number;
  hz: number;
  /** What it looks like. */
  look: 'rock' | 'ice' | 'deck' | 'mound' | 'log';
}

export type TreeKind = 'oak' | 'pine' | 'palm' | 'acacia' | 'bamboo' | 'jungle' | 'birch' | 'dead';

export type PenProp =
  | { kind: 'shelter'; x: number; z: number; yaw: number; w: number; d: number }
  | { kind: 'log'; x: number; z: number; yaw: number; len: number }
  | { kind: 'hay'; x: number; z: number }
  | { kind: 'trough'; x: number; z: number; yaw: number }
  | { kind: 'frame'; x: number; z: number; yaw: number }
  | { kind: 'cave'; x: number; z: number; yaw: number }
  | { kind: 'hutch'; x: number; z: number; yaw: number }
  | { kind: 'coop'; x: number; z: number; yaw: number }
  | { kind: 'feeder'; x: number; z: number }
  | { kind: 'boulder'; x: number; z: number; r: number }
  | { kind: 'ark'; x: number; z: number; yaw: number }
  | { kind: 'apple'; x: number; z: number };

export interface Pen {
  id: string;
  /** The board's heading, its Latin line and its fact. */
  name: string;
  latin: string;
  fact: string;
  /** x0, z0, x1, z1 (x0 < x1, z0 < z1). */
  rect: [number, number, number, number];
  /** Its corners cut off by this much (a softer shape). */
  cut?: number;
  /** Instead of the rectangle, an outline (clockwise, convex). */
  poly?: [number, number][];
  floor: Floor;
  fence: Fence;
  /** Sides with a wall and glass to look through instead of the usual fence. */
  glass?: Side[];
  /** Sides with no fence at all (another pen's fence, or the zoo's own, is there). */
  open?: Side[];
  /** Gaps she can walk through (walk-in pens): the side, where along it (x or z), and how wide. */
  gates?: { side: Side; at: number; w: number }[];
  pools?: Pool[];
  perches?: Perch[];
  trees?: { kind: TreeKind; n: number };
  props?: PenProp[];
  animals: [Species, number][];
  /** The board outside: x, z and the way it faces (none for a farm field). */
  sign?: [number, number, number];
  /** Buildings and such standing in it, which its animals keep out of: x0, z0, x1, z1. */
  blocks?: [number, number, number, number][];
  /** Other pens inside this one: its animals keep out of them (the farm's sty and paddock). */
  inside?: string[];
}

/** The seed the zoo's trees grow from. */
const ZOO_SEED = 0x5a00;

const N = Math.PI;
const S = 0;
const E = Math.PI / 2;
const W = -Math.PI / 2;

/** The plaza inside the main gate, and the car park beside it. */
export const ZOO_PLAZA = { x0: 448, z0: 102, x1: 528, z1: 146 } as const;
export const ZOO_CAR_PARK = { x0: 420, z0: 116, x1: 446, z1: 146 } as const;
/** The main gate: the middle of the arch, on the plaza's north edge. */
export const ZOO_GATE = { x: 478, z: 99, w: 26 } as const;
/** The aviary: a dome over a ring of ground. */
export const AVIARY = { x: 459, z: 296, r: 26, h: 17 } as const;

/** The walks: centre lines and widths (paved, wide enough to drive). */
export const ZOO_WALKS: { pts: [number, number][]; w: number }[] = [
  // North Walk, under the aquatic pens
  { pts: [[418, 149.5], [690, 149.5]], w: 7 },
  // West Walk and East Walk, either side of the middle pens
  { pts: [[507, 146], [507, 420]], w: 7 },
  { pts: [[596, 146], [596, 420]], w: 7 },
  // South Walk
  { pts: [[440, 416.5], [600, 416.5]], w: 7 },
  // across the west column, between the aviary and the kangaroos
  { pts: [[418, 329.5], [507, 329.5]], w: 7 },
  // into the aviary from the West Walk, and out of it to the cross walk
  { pts: [[484, 296], [504, 296]], w: 4 },
  { pts: [[459, 321], [459, 327]], w: 4 },
  // into the farm from the West Walk
  { pts: [[466, 226], [504, 226]], w: 5 },
  // through the kangaroos, from the cross walk to the West Walk
  { pts: [[438, 332], [446, 346], [470, 356], [504, 358]], w: 4 },
  // down from the North Walk to the meerkats' side
  { pts: [[454, 153], [454, 186]], w: 3.5 },
];

export const PENS: Pen[] = [
  // ---- the north side: water ----------------------------------------------------
  {
    id: 'penguins',
    name: 'PENGUIN BEACH',
    latin: 'Spheniscus',
    fact: 'They fly underwater, not in the air.',
    rect: [532, 102, 570, 142],
    cut: 5,
    floor: 'sand',
    fence: 'glass',
    glass: ['s', 'w', 'e'],
    pools: [{ x: 551, z: 116, rx: 14, rz: 9, tint: 0x3f9fc0 }],
    perches: [
      { x: 540, z: 132, y: 0.9, hx: 2.2, hz: 1.8, look: 'rock' },
      { x: 547, z: 135, y: 1.5, hx: 1.6, hz: 1.4, look: 'rock' },
      { x: 561, z: 131, y: 0.7, hx: 2.4, hz: 2, look: 'rock' },
      { x: 551, z: 116, y: 0.5, hx: 2.6, hz: 1.8, look: 'rock' },
    ],
    animals: [['penguin', 24]],
    sign: [551, 145, S],
  },
  {
    id: 'sealions',
    name: 'SEA LION COVE',
    latin: 'Zalophus',
    fact: 'Listen for the barking at feeding time.',
    rect: [574, 102, 632, 128],
    cut: 4,
    floor: 'sand',
    fence: 'glass',
    glass: ['s', 'w', 'e', 'n'],
    pools: [{ x: 603, z: 113, rx: 22, rz: 8, tint: 0x2f8fb0 }],
    perches: [
      { x: 584, z: 120, y: 0.6, hx: 3, hz: 2, look: 'rock' },
      { x: 603, z: 112, y: 0.5, hx: 3.2, hz: 1.8, look: 'rock' },
      { x: 622, z: 121, y: 0.7, hx: 3, hz: 2, look: 'rock' },
    ],
    animals: [['sealion', 5]],
    sign: [578, 145, S],
  },
  {
    id: 'flamingos',
    name: 'FLAMINGO LAGOON',
    latin: 'Phoenicopterus',
    fact: 'Pink from the shrimp they eat.',
    rect: [636, 104, 684, 142],
    cut: 8,
    floor: 'mud',
    fence: 'rail',
    pools: [{ x: 659, z: 121, rx: 19, rz: 12, tint: 0x5aa8a8 }],
    trees: { kind: 'palm', n: 3 },
    animals: [
      ['flamingo', 22],
      ['pelican', 5],
    ],
    sign: [660, 145, S],
  },
  // ---- the east side: elephants and the safari ----------------------------------------
  {
    id: 'elephants',
    name: 'ELEPHANT VALLEY',
    latin: 'Loxodonta africana',
    fact: 'A trunk has about forty thousand muscles.',
    rect: [602, 157, 694, 216],
    cut: 6,
    floor: 'sand',
    fence: 'wall',
    glass: ['w', 'n'],
    open: ['e'],
    pools: [{ x: 628, z: 196, rx: 13, rz: 8, tint: 0x6f9a8a }],
    trees: { kind: 'acacia', n: 4 },
    props: [
      { kind: 'feeder', x: 650, z: 170 },
      { kind: 'boulder', x: 612, z: 168, r: 2.2 },
      { kind: 'log', x: 660, z: 204, yaw: 0.4, len: 7 },
    ],
    animals: [['elephant', 6]],
    sign: [598.5, 176, W],
  },
  {
    id: 'safari',
    name: 'SAFARI PLAINS',
    latin: 'Drive through slowly',
    fact: 'Giraffes, zebras, rhinos, antelope, ostriches and camels.',
    rect: [602, 222, 694, 424],
    poly: [
      [602, 222],
      [692, 222],
      [692, 398],
      [670, 424],
      [602, 424],
    ],
    floor: 'savanna',
    fence: 'wire',
    open: ['e'],
    trees: { kind: 'acacia', n: 12 },
    props: [
      { kind: 'boulder', x: 618, z: 236, r: 3 },
      { kind: 'boulder', x: 676, z: 300, r: 2.4 },
      { kind: 'boulder', x: 612, z: 404, r: 3.4 },
      { kind: 'feeder', x: 606, z: 252 },
      { kind: 'trough', x: 650, z: 320, yaw: 0.6 },
      { kind: 'log', x: 660, z: 400, yaw: 1.2, len: 8 },
    ],
    pools: [{ x: 650, z: 304, rx: 9, rz: 6, tint: 0x7a9a80 }],
    animals: [
      ['giraffe', 8],
      ['zebra', 14],
      ['rhino', 4],
      ['antelope', 12],
      ['ostrich', 6],
      ['camel', 4],
    ],
    sign: [598.5, 300, W],
  },
  // ---- the middle column, between the West and East Walks ----------------------------
  {
    id: 'lions',
    name: 'LION ROCK',
    latin: 'Panthera leo',
    fact: 'Lions sleep for up to twenty hours a day.',
    rect: [513, 157, 591, 217],
    cut: 6,
    floor: 'savanna',
    fence: 'glass',
    glass: ['n', 'w', 'e'],
    perches: [
      { x: 552, z: 186, y: 2.8, hx: 9, hz: 6, look: 'rock' },
      { x: 549, z: 184, y: 5.2, hx: 5, hz: 3.5, look: 'rock' },
      { x: 566, z: 196, y: 1.6, hx: 3.5, hz: 3, look: 'rock' },
    ],
    trees: { kind: 'acacia', n: 3 },
    props: [{ kind: 'log', x: 528, z: 205, yaw: 0.3, len: 6 }],
    animals: [['lion', 7]],
    sign: [552, 154.5, S],
  },
  {
    id: 'tigers',
    name: 'TIGERS',
    latin: 'Panthera tigris',
    fact: 'No two tigers have the same stripes.',
    rect: [513, 221, 550, 264],
    cut: 4,
    floor: 'grass',
    fence: 'glass',
    glass: ['w', 's', 'n'],
    open: ['e'],
    pools: [{ x: 530, z: 252, rx: 8, rz: 6, tint: 0x4f8f8a }],
    perches: [{ x: 538, z: 230, y: 1.3, hx: 3, hz: 2.5, look: 'rock' }],
    trees: { kind: 'jungle', n: 3 },
    props: [{ kind: 'log', x: 525, z: 232, yaw: 1.1, len: 6 }],
    animals: [['tiger', 2]],
    sign: [503, 242, W],
  },
  {
    id: 'cheetahs',
    name: 'CHEETAHS',
    latin: 'Acinonyx jubatus',
    fact: 'The fastest runners on land.',
    rect: [554, 221, 591, 264],
    cut: 4,
    floor: 'savanna',
    fence: 'wire',
    glass: ['e'],
    perches: [{ x: 571, z: 243, y: 1.1, hx: 2.2, hz: 2.2, look: 'mound' }],
    trees: { kind: 'acacia', n: 2 },
    animals: [['cheetah', 3]],
    sign: [600, 232, E],
  },
  {
    id: 'gorillas',
    name: 'GORILLA ISLAND',
    latin: 'Gorilla gorilla',
    fact: 'They build a fresh nest every night.',
    rect: [513, 268, 550, 318],
    cut: 5,
    floor: 'grass',
    fence: 'glass',
    glass: ['w', 'n', 's'],
    open: ['e'],
    perches: [
      { x: 535, z: 290, y: 2.4, hx: 3, hz: 3, look: 'deck' },
      { x: 523, z: 305, y: 1.0, hx: 2.4, hz: 2, look: 'rock' },
    ],
    trees: { kind: 'jungle', n: 5 },
    props: [
      { kind: 'log', x: 540, z: 306, yaw: 0.2, len: 6 },
      { kind: 'frame', x: 535, z: 290, yaw: 0 },
    ],
    animals: [['gorilla', 5]],
    sign: [503, 280, W],
  },
  {
    id: 'monkeys',
    name: 'MONKEY ISLE',
    latin: 'Ateles',
    fact: 'Their tails work like a fifth hand.',
    rect: [554, 268, 591, 318],
    cut: 5,
    floor: 'bark',
    fence: 'wire',
    glass: ['e'],
    perches: [
      { x: 566, z: 282, y: 2.6, hx: 1.6, hz: 1.6, look: 'deck' },
      { x: 578, z: 290, y: 4.2, hx: 1.6, hz: 1.6, look: 'deck' },
      { x: 568, z: 302, y: 5.6, hx: 1.6, hz: 1.6, look: 'deck' },
      { x: 580, z: 308, y: 3.0, hx: 1.6, hz: 1.6, look: 'deck' },
    ],
    trees: { kind: 'jungle', n: 4 },
    props: [
      { kind: 'frame', x: 566, z: 282, yaw: 0 },
      { kind: 'frame', x: 578, z: 290, yaw: 0 },
      { kind: 'frame', x: 568, z: 302, yaw: 0 },
      { kind: 'frame', x: 580, z: 308, yaw: 0 },
    ],
    animals: [['monkey', 12]],
    sign: [600, 280, E],
  },
  {
    id: 'bears',
    name: 'BROWN BEARS',
    latin: 'Ursus arctos',
    fact: 'They can smell food from miles away.',
    rect: [513, 322, 538, 366],
    cut: 4,
    floor: 'dirt',
    fence: 'glass',
    glass: ['w', 'n', 's'],
    open: ['e'],
    pools: [{ x: 525, z: 356, rx: 7, rz: 5, tint: 0x4f7f7a }],
    perches: [{ x: 528, z: 332, y: 1.4, hx: 3, hz: 2.4, look: 'rock' }],
    trees: { kind: 'pine', n: 3 },
    props: [
      { kind: 'cave', x: 520, z: 330, yaw: E },
      { kind: 'log', x: 530, z: 344, yaw: 1.4, len: 6 },
    ],
    animals: [['bear', 2]],
    sign: [503, 344, W],
  },
  {
    id: 'wolves',
    name: 'WOLF WOOD',
    latin: 'Canis lupus',
    fact: 'A howl carries for ten kilometres.',
    rect: [541, 322, 565, 366],
    cut: 3,
    floor: 'bark',
    fence: 'wire',
    open: ['w', 'e'],
    perches: [{ x: 553, z: 340, y: 1.2, hx: 2.4, hz: 2, look: 'rock' }],
    trees: { kind: 'pine', n: 5 },
    props: [{ kind: 'log', x: 550, z: 356, yaw: 0.2, len: 6 }],
    animals: [['wolf', 6]],
    sign: [553, 320, N],
  },
  {
    id: 'polarbears',
    name: 'POLAR BEARS',
    latin: 'Ursus maritimus',
    fact: 'Black skin under the white fur.',
    rect: [568, 322, 591, 366],
    cut: 3,
    floor: 'snow',
    fence: 'glass',
    glass: ['e', 'n', 's'],
    open: ['w'],
    pools: [{ x: 580, z: 352, rx: 8, rz: 8, tint: 0x5fb0c8, ice: true }],
    perches: [
      { x: 578, z: 332, y: 1.8, hx: 3, hz: 2.6, look: 'ice' },
      { x: 586, z: 340, y: 0.9, hx: 2, hz: 2, look: 'ice' },
    ],
    animals: [['polarbear', 2]],
    sign: [600, 344, E],
  },
  {
    id: 'hippos',
    name: 'HIPPO POOL',
    latin: 'Hippopotamus amphibius',
    fact: 'They cannot swim: they bounce along the bottom.',
    rect: [513, 370, 550, 410],
    cut: 4,
    floor: 'mud',
    fence: 'wall',
    glass: ['w', 's'],
    open: ['e'],
    pools: [{ x: 533, z: 386, rx: 14, rz: 10, tint: 0x5f8a6a }],
    trees: { kind: 'palm', n: 2 },
    animals: [['hippo', 3]],
    sign: [503, 392, W],
  },
  {
    id: 'pandas',
    name: 'PANDAS',
    latin: 'Ailuropoda melanoleuca',
    fact: 'Bamboo for breakfast, lunch and tea.',
    rect: [554, 370, 591, 410],
    cut: 4,
    floor: 'grass',
    fence: 'glass',
    glass: ['e', 's'],
    perches: [{ x: 572, z: 384, y: 1.8, hx: 2.4, hz: 2.4, look: 'deck' }],
    trees: { kind: 'bamboo', n: 10 },
    props: [{ kind: 'frame', x: 572, z: 384, yaw: 0 }],
    animals: [['panda', 2]],
    sign: [600, 392, E],
  },
  // ---- the west column ------------------------------------------------------------
  {
    id: 'meerkats',
    name: 'MEERKATS',
    latin: 'Suricata suricatta',
    fact: 'One always stands guard.',
    rect: [420, 157, 450, 184],
    cut: 3,
    floor: 'sand',
    fence: 'glass',
    glass: ['n', 'e', 's', 'w'],
    perches: [
      { x: 433, z: 168, y: 0.9, hx: 2.4, hz: 2.4, look: 'mound' },
      { x: 442, z: 176, y: 0.6, hx: 1.6, hz: 1.4, look: 'rock' },
    ],
    animals: [['meerkat', 12]],
    sign: [435, 154.5, S],
  },
  {
    id: 'tortoises',
    name: 'GIANT TORTOISES',
    latin: 'Aldabrachelys gigantea',
    fact: 'They can live for more than a hundred years.',
    rect: [458, 157, 502, 184],
    cut: 3,
    floor: 'dirt',
    fence: 'rail',
    props: [
      { kind: 'shelter', x: 492, z: 166, yaw: W, w: 6, d: 4 },
      { kind: 'hay', x: 470, z: 176 },
    ],
    animals: [['tortoise', 4]],
    sign: [480, 154.5, S],
  },
  {
    id: 'farm',
    name: 'WILDACRE FARM',
    latin: 'Come in and say hello',
    fact: 'Goats, sheep, rabbits, chickens and ducks.',
    rect: [418, 188, 502, 262],
    cut: 4,
    floor: 'grass',
    fence: 'rail',
    gates: [
      { side: 'e', at: 226, w: 5 },
      { side: 'n', at: 460, w: 4 },
    ],
    pools: [{ x: 486, z: 248, rx: 9, rz: 7, tint: 0x6aa0a0 }],
    perches: [
      { x: 470, z: 200, y: 1.2, hx: 2.2, hz: 2, look: 'rock' },
      { x: 474, z: 204, y: 2.2, hx: 1.4, hz: 1.4, look: 'rock' },
    ],
    props: [
      { kind: 'hay', x: 452, z: 214 },
      { kind: 'hay', x: 455, z: 216 },
      { kind: 'trough', x: 462, z: 240, yaw: 0 },
      { kind: 'coop', x: 452, z: 254, yaw: N },
      { kind: 'hutch', x: 466, z: 256, yaw: N },
    ],
    trees: { kind: 'oak', n: 3 },
    animals: [
      ['goat', 8],
      ['sheep', 6],
      ['rabbit', 8],
      ['chicken', 12],
      ['duck', 8],
    ],
    sign: [503, 219, E],
    inside: ['pigs', 'llamas'],
  },
  {
    id: 'pigs',
    name: 'PIGS',
    latin: 'Sus domesticus',
    fact: 'Cleverer than most dogs. Do not tell Biscuit.',
    rect: [421, 236, 446, 259],
    cut: 2,
    floor: 'mud',
    fence: 'rail',
    props: [{ kind: 'shelter', x: 426, z: 254, yaw: N, w: 6, d: 4 }],
    animals: [['pig', 3]],
    sign: [448, 238, E],
  },
  {
    id: 'llamas',
    name: 'LLAMAS',
    latin: 'Lama glama',
    fact: 'Mind out: they spit when they are cross.',
    rect: [478, 191, 499, 214],
    cut: 2,
    floor: 'dirt',
    fence: 'rail',
    props: [{ kind: 'hay', x: 494, z: 196 }],
    animals: [['llama', 3]],
    sign: [476, 210, W],
  },
  {
    id: 'aviary',
    name: 'THE AVIARY',
    latin: 'Walk-through',
    fact: 'Parrots and toucans fly free inside.',
    rect: [AVIARY.x - AVIARY.r, AVIARY.z - AVIARY.r, AVIARY.x + AVIARY.r, AVIARY.z + AVIARY.r],
    floor: 'bark',
    fence: 'none',
    trees: { kind: 'jungle', n: 5 },
    pools: [{ x: 452, z: 302, rx: 6, rz: 4.5, tint: 0x4f9ab8 }],
    // bird tables on posts
    perches: [
      { x: 446, z: 284, y: 2.6, hx: 0.9, hz: 0.9, look: 'deck' },
      { x: 472, z: 284, y: 3.4, hx: 0.9, hz: 0.9, look: 'deck' },
      { x: 470, z: 309, y: 2.2, hx: 0.9, hz: 0.9, look: 'deck' },
      { x: 440, z: 300, y: 3, hx: 0.9, hz: 0.9, look: 'deck' },
    ],
    animals: [
      ['parrot', 18],
      ['toucan', 6],
    ],
    sign: [492, 300, E],
  },
  {
    id: 'kangaroos',
    name: 'KANGAROO WALK',
    latin: 'Macropus',
    fact: 'Stay on the path: they hop right past you.',
    rect: [418, 336, 502, 376],
    cut: 4,
    floor: 'savanna',
    fence: 'wire',
    gates: [
      { side: 'n', at: 438, w: 4 },
      { side: 'e', at: 358, w: 4 },
    ],
    trees: { kind: 'acacia', n: 4 },
    props: [{ kind: 'shelter', x: 426, z: 368, yaw: E, w: 7, d: 4 }],
    animals: [['kangaroo', 8]],
    sign: [503, 350, E],
  },
  {
    id: 'crocodiles',
    name: 'CROCODILE LAGOON',
    latin: 'Crocodylus niloticus',
    fact: 'Around since the time of the dinosaurs.',
    rect: [456, 381, 502, 410],
    cut: 3,
    floor: 'mud',
    fence: 'glass',
    glass: ['e', 's', 'n'],
    pools: [{ x: 476, z: 396, rx: 14, rz: 8, tint: 0x5a7f5a }],
    trees: { kind: 'palm', n: 2 },
    animals: [['crocodile', 4]],
    sign: [503, 400, E],
  },
];

/** Buildings: the gate and the shops on the plaza, and the houses inside the pens. */
export interface ZooBuilding {
  kind: 'shop' | 'cafe' | 'toilets' | 'kiosk' | 'elephantHouse' | 'reptileHouse' | 'barn' | 'keeper' | 'stands';
  x: number;
  z: number;
  /** The way its front faces. */
  yaw: number;
  w: number;
  d: number;
  label?: string;
}

export const ZOO_BUILDINGS: ZooBuilding[] = [
  { kind: 'shop', x: 458, z: 118, yaw: E, w: 12, d: 16, label: 'TRUNK AND TAIL' },
  { kind: 'cafe', x: 518, z: 118, yaw: W, w: 13, d: 18, label: 'THE WATERING HOLE' },
  { kind: 'toilets', x: 520, z: 140, yaw: W, w: 8, d: 6 },
  { kind: 'kiosk', x: 512, z: 222, yaw: W, w: 4, d: 3.5, label: 'ICE CREAM' },
  { kind: 'kiosk', x: 590, z: 265, yaw: E, w: 4, d: 3.5, label: 'ICE CREAM' },
  { kind: 'kiosk', x: 500, z: 322, yaw: E, w: 4, d: 3.5, label: 'SNACKS' },
  { kind: 'elephantHouse', x: 679, z: 176, yaw: W, w: 18, d: 26, label: 'ELEPHANT HOUSE' },
  { kind: 'reptileHouse', x: 440, z: 392, yaw: E, w: 22, d: 18, label: 'REPTILE HOUSE' },
  { kind: 'barn', x: 432, z: 204, yaw: E, w: 14, d: 18, label: 'WILDACRE FARM' },
  { kind: 'keeper', x: 690, z: 150, yaw: S, w: 6, d: 5 },
  { kind: 'keeper', x: 418, z: 300, yaw: E, w: 5, d: 6 },
  { kind: 'stands', x: 603, z: 135.5, yaw: N, w: 52, d: 10 },
];

/** Every pen by id. */
export const PEN_BY_ID: Record<string, Pen> = Object.fromEntries(PENS.map((p) => [p.id, p]));

/** A pen's outline: its polygon, or its rectangle with the corners cut. Clockwise in x east, z south. */
export function penOutline(p: Pen): [number, number][] {
  if (p.poly) return p.poly;
  const [x0, z0, x1, z1] = p.rect;
  const c = Math.min(p.cut ?? 0, (x1 - x0) / 3, (z1 - z0) / 3);
  if (c <= 0)
    return [
      [x0, z0],
      [x1, z0],
      [x1, z1],
      [x0, z1],
    ];
  return [
    [x0 + c, z0],
    [x1 - c, z0],
    [x1, z0 + c],
    [x1, z1 - c],
    [x1 - c, z1],
    [x0 + c, z1],
    [x0, z1 - c],
    [x0, z0 + c],
  ];
}

/** Is (x, z) inside the polygon? (Even-odd, so any simple outline works.) */
export function insidePoly(poly: readonly (readonly [number, number])[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]!;
    const [xj, zj] = poly[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** How far (x, z) is inside the polygon's edges (negative outside). */
export function polyDepth(poly: readonly (readonly [number, number])[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]!;
    const [xj, zj] = poly[j]!;
    const dx = xi - xj;
    const dz = zi - zj;
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.min(1, Math.max(0, ((x - xj) * dx + (z - zj) * dz) / l2));
    best = Math.min(best, Math.hypot(xj + dx * t - x, zj + dz * t - z));
  }
  return insidePoly(poly, x, z) ? best : -best;
}

const OUTLINES = new Map<string, [number, number][]>();
/** The pen whose ground this is (for the terrain's tint), if any. */
export function penAt(x: number, z: number): Pen | null {
  let found: Pen | null = null;
  for (const p of PENS) {
    const [x0, z0, x1, z1] = p.rect;
    if (x < x0 || x > x1 || z < z0 || z > z1) continue;
    let o = OUTLINES.get(p.id);
    if (!o) OUTLINES.set(p.id, (o = penOutline(p)));
    // the innermost wins (the farm's sty over the farm)
    if (insidePoly(o, x, z) && (!found || (p.rect[2] - p.rect[0]) * (p.rect[3] - p.rect[1]) < (found.rect[2] - found.rect[0]) * (found.rect[3] - found.rect[1])))
      found = p;
  }
  return found;
}

/** Ground colours for the pens' floors (terrain tint). */
export const FLOOR_TINT: Record<Floor, number> = {
  grass: 0x8fb466,
  sand: 0xe6cf98,
  savanna: 0xcdb46a,
  dirt: 0xa68460,
  snow: 0xe4ebee,
  bark: 0x8a6a48,
  mud: 0x8a7458,
};

/** Is (x, z) too close to a pen's pools, perches or props to stand a tree on? */
export function penClutter(p: Pen, x: number, z: number, margin: number): boolean {
  for (const q of p.pools ?? []) if (((x - q.x) / (q.rx + margin)) ** 2 + ((z - q.z) / (q.rz + margin)) ** 2 < 1) return true;
  for (const q of p.perches ?? []) if (Math.abs(x - q.x) < q.hx + margin && Math.abs(z - q.z) < q.hz + margin) return true;
  for (const q of p.props ?? []) if (Math.hypot(x - q.x, z - q.z) < margin + 3) return true;
  for (const b of ZOO_BUILDINGS) if (Math.abs(x - b.x) < Math.max(b.w, b.d) / 2 + margin && Math.abs(z - b.z) < Math.max(b.w, b.d) / 2 + margin) return true;
  return false;
}

/** A small seeded generator (mulberry32), so a pen's trees are the same for the zoo and its animals. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    let t = (s = (s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TREES = new Map<string, [number, number][]>();
/** Where a pen's trees stand (world/zoo.ts plants them, the animals walk round them). */
export function penTrees(p: Pen): [number, number][] {
  const known = TREES.get(p.id);
  if (known) return known;
  const spots: [number, number][] = [];
  if (p.trees) {
    let h = 2166136261;
    for (let i = 0; i < p.id.length; i++) h = Math.imul(h ^ p.id.charCodeAt(i), 16777619);
    const next = seeded((ZOO_SEED ^ (h >>> 0)) >>> 0);
    const range = (a: number, b: number) => a + (b - a) * next();
    const [x0, z0, x1, z1] = p.rect;
    const outline = penOutline(p);
    for (let k = 0; k < 60 && spots.length < p.trees.n; k++) {
      const tx = range(x0 + 3, x1 - 3);
      const tz = range(z0 + 3, z1 - 3);
      if (!insidePoly(outline, tx, tz)) continue;
      if (penClutter(p, tx, tz, 3.5)) continue;
      if (p.id === 'aviary' && Math.hypot(tx - AVIARY.x, tz - AVIARY.z) > AVIARY.r - 5) continue;
      spots.push([tx, tz]);
    }
  }
  TREES.set(p.id, spots);
  return spots;
}

/** The pens and their pools as the maps paint them: each pen in its floor colour, the water blue. */
export function zooAreas(): { pts: [number, number][]; color: string; edge?: string }[] {
  const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
  const out: { pts: [number, number][]; color: string; edge?: string }[] = [];
  const ring = (x: number, z: number, rx: number, rz: number): [number, number][] =>
    Array.from({ length: 14 }, (_, k) => [x + Math.sin((k / 14) * Math.PI * 2) * rx, z + Math.cos((k / 14) * Math.PI * 2) * rz] as [number, number]);
  // the walks first, pale, under everything
  for (const w of ZOO_WALKS) {
    for (let i = 1; i < w.pts.length; i++) {
      const [ax, az] = w.pts[i - 1]!;
      const [bx, bz] = w.pts[i]!;
      const l = Math.hypot(bx - ax, bz - az) || 1;
      const nx = (-(bz - az) / l) * (w.w / 2);
      const nz = ((bx - ax) / l) * (w.w / 2);
      out.push({
        pts: [
          [ax + nx, az + nz],
          [bx + nx, bz + nz],
          [bx - nx, bz - nz],
          [ax - nx, az - nz],
        ],
        color: '#e8dcc0',
      });
    }
  }
  const sorted = [...PENS].sort((a, b) => (b.rect[2] - b.rect[0]) * (b.rect[3] - b.rect[1]) - (a.rect[2] - a.rect[0]) * (a.rect[3] - a.rect[1]));
  for (const p of sorted) {
    out.push({ pts: p.id === 'aviary' ? ring(AVIARY.x, AVIARY.z, AVIARY.r, AVIARY.r) : penOutline(p), color: hex(FLOOR_TINT[p.floor]), edge: 'rgba(40, 52, 48, 0.6)' });
    for (const q of p.pools ?? []) out.push({ pts: ring(q.x, q.z, q.rx, q.rz), color: '#5fa8c8' });
  }
  return out;
}
