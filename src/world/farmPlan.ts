// Hollin Farm, on the Downs: a patchwork of fields between the runway and
// the far side of the ring road, closed by dry-stone walls with open gates,
// and a yard in the middle with the farmhouse, a stone barn, an open hay
// barn, a stable block and a silo. Sheep, pigs, hens and ducks, horses and
// cows live in the fields (the zoo's animals, world/zooAnimals.ts, through
// the same Pen shape as the zoo's pens), with wheat and a hay meadow at the
// east end. Wind turbines stand along the ridge that closes the Downs.
// world/farm.ts builds it; the terrain paints its ground, the maps draw it.

import type { Pen, Pool } from './zooPlan';

const N = Math.PI;
const S = 0;
const E = Math.PI / 2;
const W = -Math.PI / 2;

/** The whole farm, walls and all (the Downs' own trees keep out of it). */
export const FARM_BOUNDS = { x0: -168, z0: -610, x1: 228, z1: -504 } as const;

/** The yard: dirt and cobbles round the buildings, open to the lane at its far side. */
export const FARM_YARD = { x0: -32, z0: -604, x1: 34, z1: -538 } as const;

/** The lane in from the ring road to the yard's gate, and its width. */
export const FARM_LANE = { x: 2, z0: -622, z1: -600, w: 6 } as const;

/** The duck pond, in the orchard. */
export const FARM_POND: Pool = { x: -46, z: -586, rx: 8, rz: 6, tint: 0x5e9a9a };

/** Fields with animals in them: pens, as the zoo's are. */
export const FARM_PENS: Pen[] = [
  {
    id: 'ewes',
    name: 'Ewe Field',
    latin: '',
    fact: '',
    rect: [-160, -586, -94, -510],
    cut: 5,
    floor: 'grass',
    fence: 'wall',
    props: [
      { kind: 'shelter', x: -150, z: -578, yaw: S, w: 6, d: 3.5 },
      { kind: 'trough', x: -108, z: -520, yaw: E },
      { kind: 'hay', x: -138, z: -534 },
      { kind: 'hay', x: -135.5, z: -535.5 },
    ],
    trees: { kind: 'oak', n: 2 },
    animals: [['sheep', 18]],
  },
  {
    id: 'pigfield',
    name: 'Pig Field',
    latin: '',
    fact: '',
    rect: [-94, -560, -32, -510],
    floor: 'mud',
    fence: 'wall',
    props: [
      { kind: 'ark', x: -82, z: -548, yaw: S },
      { kind: 'ark', x: -66, z: -551, yaw: S },
      { kind: 'ark', x: -50, z: -547, yaw: S },
      { kind: 'trough', x: -62, z: -520, yaw: 0 },
    ],
    animals: [['pig', 12]],
  },
  {
    id: 'orchard',
    name: 'The Orchard',
    latin: '',
    fact: '',
    rect: [-94, -598, -32, -560],
    floor: 'grass',
    fence: 'wall',
    pools: [FARM_POND],
    props: [{ kind: 'coop', x: -84, z: -590, yaw: E }, ...appleTrees()],
    animals: [
      ['chicken', 14],
      ['duck', 8],
    ],
  },
  {
    id: 'paddock',
    name: 'The Paddock',
    latin: '',
    fact: '',
    rect: [-32, -538, 34, -510],
    floor: 'grass',
    fence: 'rail',
    props: [
      { kind: 'trough', x: 24, z: -516, yaw: 0 },
      { kind: 'log', x: -8, z: -524, yaw: E, len: 4 },
      { kind: 'log', x: 12, z: -527, yaw: E, len: 4 },
    ],
    animals: [['horse', 7]],
  },
  {
    id: 'cows',
    name: 'Cow Pasture',
    latin: '',
    fact: '',
    rect: [34, -598, 104, -510],
    floor: 'grass',
    fence: 'wall',
    props: [
      { kind: 'trough', x: 48, z: -520, yaw: E },
      { kind: 'trough', x: 92, z: -588, yaw: 0 },
      { kind: 'hay', x: 72, z: -560 },
      { kind: 'hay', x: 86, z: -540 },
      { kind: 'shelter', x: 96, z: -568, yaw: W, w: 9, d: 5 },
    ],
    trees: { kind: 'oak', n: 3 },
    animals: [['cow', 16]],
  },
];

/** The wheat field (no animals: rows of wheat she can drive through), and the hay meadow. */
export const WHEAT: [number, number][] = [
  [104, -598],
  [152, -598],
  [166, -584],
  [166, -510],
  [104, -510],
];
export const SCARECROW = { x: 136, z: -552 } as const;

export const MEADOW: [number, number][] = [
  [172, -575],
  [172, -510],
  [222, -510],
  [222, -552],
  [202, -575],
];

/** Round bales lying about the meadow: loose things a car can bowl over (world/props.ts). */
export const BALES: { x: number; z: number; yaw: number }[] = [
  [180, -522, 0.2],
  [184, -536, 1.4],
  [179, -552, 0.6],
  [186, -566, 2.2],
  [195, -520, 1.0],
  [199, -533, 0.1],
  [194, -547, 1.8],
  [201, -561, 0.9],
  [210, -524, 2.6],
  [213, -538, 0.4],
  [208, -549, 1.2],
  [216, -517, 2.0],
].map(([x, z, yaw]) => ({ x: x!, z: z!, yaw: yaw! }));

/** The tractor, parked in the meadow with its trailer, and the one in the yard. */
export const TRACTORS: { x: number; z: number; yaw: number; trailer: boolean }[] = [
  { x: 190, z: -528, yaw: S + 0.3, trailer: true },
  { x: 6, z: -588, yaw: W, trailer: false },
];

export type FarmBuildingKind = 'house' | 'barn' | 'hayBarn' | 'stable' | 'silo';

/** w across the front, d deep; the front faces (sin yaw, cos yaw). */
export interface FarmBuilding {
  kind: FarmBuildingKind;
  x: number;
  z: number;
  yaw: number;
  w: number;
  d: number;
}

export const FARM_BUILDINGS: FarmBuilding[] = [
  { kind: 'house', x: -21, z: -588, yaw: E, w: 13, d: 8 },
  { kind: 'barn', x: 22, z: -590, yaw: W, w: 16, d: 9 },
  { kind: 'hayBarn', x: 14, z: -550, yaw: N, w: 16, d: 8 },
  { kind: 'stable', x: -16, z: -546, yaw: N, w: 14, d: 5 },
  { kind: 'silo', x: 28, z: -568, yaw: 0, w: 5.6, d: 5.6 },
];

/**
 * The dry-stone walls: runs from point to point. Gates are gaps (an open
 * five-bar gate swung back beside each): where, and how wide.
 */
export const WALLS: [number, number][][] = [
  // the long wall on the runway side, either side of the paddock's rails
  [
    [-160, -510],
    [-32, -510],
  ],
  [
    [34, -510],
    [166, -510],
  ],
  // the ewes' field
  [
    [-160, -510],
    [-160, -586],
    [-94, -586],
  ],
  [
    [-94, -510],
    [-94, -598],
    [-32, -598],
  ],
  // between the pigs and the orchard
  [
    [-94, -560],
    [-32, -560],
  ],
  // the yard's west side, its far side and its east side
  [
    [-32, -510],
    [-32, -604],
    [34, -604],
    [34, -510],
  ],
  // the cows' far side, the cows and the wheat, the wheat's far side and its east side
  [
    [34, -598],
    [104, -598],
  ],
  [
    [104, -510],
    [104, -598],
    [152, -598],
    [166, -584],
    [166, -510],
  ],
];

export const GATES: { x: number; z: number; w: number }[] = [
  { x: -127, z: -510, w: 6 },
  { x: -63, z: -510, w: 6 },
  { x: 69, z: -510, w: 7 },
  { x: 135, z: -510, w: 7 },
  { x: -94, z: -535, w: 5 },
  { x: -63, z: -560, w: 5 },
  { x: -32, z: -548, w: 5 },
  { x: -32, z: -580, w: 5 },
  { x: 2, z: -604, w: 9 },
  { x: 34, z: -556, w: 6 },
  { x: 104, z: -560, w: 6 },
];

/** White post-and-rail round the paddock (its runway side and its side to the yard). */
export const RAILS: [number, number][][] = [
  [
    [-32, -510],
    [34, -510],
  ],
  [
    [-32, -538],
    [34, -538],
  ],
];
export const RAIL_GATES: { x: number; z: number; w: number }[] = [
  { x: 1, z: -510, w: 5 },
  { x: 2, z: -538, w: 5 },
];

/** A hedge round the hay meadow, with gaps on the runway side and to the wheat. */
export const HEDGES: [number, number][][] = [MEADOW.concat([MEADOW[0]!])];
export const HEDGE_GAPS: { x: number; z: number; w: number }[] = [
  { x: 197, z: -510, w: 8 },
  { x: 172, z: -545, w: 7 },
];

/** Wind turbines along the ridge that closes the Downs, facing them. */
export const TURBINES: { x: number; z: number }[] = [
  { x: -220, z: -690 },
  { x: -130, z: -688 },
  { x: -40, z: -690 },
  { x: 50, z: -691 },
  { x: 140, z: -689 },
  { x: 230, z: -688 },
];
export const TURBINE = { tower: 34, rotor: 14 } as const;

/** Apple trees in rows across the orchard, leaving the pond and the hen house room. */
function appleTrees(): { kind: 'apple'; x: number; z: number }[] {
  const out: { kind: 'apple'; x: number; z: number }[] = [];
  for (let x = -86; x <= -40; x += 9) {
    for (let z = -592; z <= -566; z += 8.5) {
      if (Math.hypot((x - FARM_POND.x) / (FARM_POND.rx + 4), (z - FARM_POND.z) / (FARM_POND.rz + 4)) < 1) continue;
      if (Math.hypot(x + 84, z + 590) < 5) continue;
      out.push({ kind: 'apple', x, z });
    }
  }
  return out;
}

const insidePoly = (poly: readonly (readonly [number, number])[], x: number, z: number): boolean => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]!;
    const [xj, zj] = poly[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
};

/** Ground colours: the yard and the lane, the pig field's mud, the wheat's stubble, the cut meadow, the grazing. */
const FIELD_TINT: Record<string, number> = {
  ewes: 0x9cbc6a,
  pigfield: 0x8a7458,
  orchard: 0x84aa5a,
  paddock: 0x96ba64,
  cows: 0x88ae5c,
};

/** The farm's own ground colour at (x, z), if it has one there, and how strongly to paint it. */
export function farmTint(x: number, z: number): [number, number] | null {
  const b = FARM_BOUNDS;
  if (x < b.x0 || x > b.x1 || z < b.z0 - 14 || z > b.z1) return null;
  const y = FARM_YARD;
  if (x > y.x0 && x < y.x1 && z > y.z0 && z < y.z1) return [0xa08a68, 0.8];
  const l = FARM_LANE;
  if (Math.abs(x - l.x) < l.w / 2 + 1 && z > l.z0 - 2 && z < l.z1) return [0xa08a68, 0.8];
  if (insidePoly(WHEAT, x, z)) return [0xc8b070, 0.85];
  if (insidePoly(MEADOW, x, z)) return [0xaac478, 0.6];
  for (const p of FARM_PENS) {
    const [x0, z0, x1, z1] = p.rect;
    if (x > x0 && x < x1 && z > z0 && z < z1) return [FIELD_TINT[p.id] ?? 0x8fb466, p.floor === 'mud' ? 0.8 : 0.45];
  }
  return null;
}

/** The fields, the yard, the wheat and the pond as the maps paint them. */
export function farmAreas(): { pts: [number, number][]; color: string; edge?: string }[] {
  const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
  const rect = (x0: number, z0: number, x1: number, z1: number): [number, number][] => [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ];
  const edge = 'rgba(90, 84, 70, 0.7)';
  const out: { pts: [number, number][]; color: string; edge?: string }[] = [];
  for (const p of FARM_PENS) out.push({ pts: rect(...p.rect), color: hex(FIELD_TINT[p.id] ?? 0x8fb466), edge });
  out.push({ pts: [...WHEAT], color: '#d8bc68', edge });
  out.push({ pts: [...MEADOW], color: '#aac478', edge: 'rgba(60, 90, 50, 0.8)' });
  const y = FARM_YARD;
  out.push({ pts: rect(y.x0, y.z0, y.x1, y.z1), color: '#b8a080', edge });
  const l = FARM_LANE;
  out.push({ pts: rect(l.x - l.w / 2, l.z0, l.x + l.w / 2, l.z1), color: '#b8a080' });
  const q = FARM_POND;
  out.push({ pts: Array.from({ length: 14 }, (_, k) => [q.x + Math.sin((k / 14) * Math.PI * 2) * q.rx, q.z + Math.cos((k / 14) * Math.PI * 2) * q.rz] as [number, number]), color: '#5fa8c8' });
  return out;
}
