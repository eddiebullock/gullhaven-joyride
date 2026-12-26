// Gullhaven, as data. Everything procedural (building lots, props, colours)
// grows from this file and SEED, so the city is identical on every load.
// To extend the city: add nodes and roads, a landmark, or a district rule.
//
// Coordinates are metres; x runs east, z runs south (north is -z).
// Sea on the west, south and east. A ridge closes the town to the north,
// with one road through it (the Notch) up to the Downs and the airfield,
// and a second ridge closes the Downs.

export const SEED = 0x6a11;

export const MAP = {
  /** The heightfield's rectangle: the town, the ridge and the Downs behind it. */
  grid: { minX: -360, maxX: 360, minZ: -760, maxZ: 360 },
  cell: 4,
  /** Where the player may roam. */
  bounds: { minX: -330, maxX: 330, minZ: -705, maxZ: 350 },
  townLevel: 3.2,
  dockLevel: 2.6,
  headLevel: 14,
  stepsRise: 22,
  /** The Downs, high behind the ridge, and the airfield on them. */
  downsLevel: 31,
} as const;

export type CoastType = 'beach' | 'cliff' | 'quay' | 'none';

/**
 * Coastline polygon (land inside), clockwise from the north-west. Each point
 * starts a segment of the given type running to the next point.
 */
export const COAST: [number, number, CoastType][] = [
  [-290, -736, 'cliff'],
  [290, -736, 'cliff'],
  [306, -660, 'cliff'],
  [294, -520, 'cliff'],
  [302, -400, 'cliff'],
  [288, -250, 'cliff'],
  [286, -60, 'cliff'],
  [290, 20, 'quay'],
  [288, 66, 'quay'],
  [196, 66, 'quay'],
  [196, 236, 'beach'],
  [150, 238, 'beach'],
  [90, 234, 'beach'],
  [40, 236, 'beach'],
  [-20, 238, 'beach'],
  [-90, 234, 'beach'],
  [-138, 240, 'cliff'],
  [-170, 252, 'cliff'],
  [-220, 266, 'cliff'],
  [-252, 272, 'cliff'],
  [-278, 252, 'cliff'],
  [-288, 200, 'cliff'],
  [-284, 120, 'cliff'],
  [-290, 40, 'cliff'],
  [-284, -60, 'cliff'],
  [-290, -160, 'cliff'],
  [-292, -280, 'cliff'],
  [-304, -420, 'cliff'],
  [-296, -560, 'cliff'],
  [-306, -680, 'cliff'],
];

export type DistrictId = 'front' | 'steps' | 'market' | 'docks' | 'head' | 'downs';

export const DISTRICTS: Record<DistrictId, { name: string; blurb: string }> = {
  front: { name: 'The Front', blurb: 'Promenade, beach huts and the pier' },
  steps: { name: 'The Steps', blurb: 'Painted terraces on a very steep hill' },
  market: { name: 'Old Market', blurb: 'Tight lanes, awnings and fruit crates' },
  docks: { name: 'The Docks', blurb: 'Containers, cranes and a drift yard' },
  head: { name: 'Lighthouse Head', blurb: 'Cliff road to the lighthouse' },
  downs: { name: 'The Downs', blurb: 'Big skies, the ring road and the airfield' },
};

export function districtAt(x: number, z: number): DistrictId {
  if (z < -300) return 'downs';
  if (x < -150 || (x < -120 && z > 120)) return 'head';
  if (x > 135 && z > -80) return 'docks';
  if (z > 150) return 'front';
  if (z < -30) return 'steps';
  return 'market';
}

// ---- Roads ----------------------------------------------------------------

export const NODES: Record<string, [number, number]> = {
  // The Front (esplanade, part of the loop)
  fw: [-135, 192],
  fm1: [-60, 192],
  fm2: [20, 192],
  pier: [40, 192],
  fm3: [95, 190],
  fe: [165, 184],
  // Docks
  ds: [172, 140],
  dm: [168, 40],
  dn: [160, -55],
  // Steps (top of the loop)
  se: [112, -122],
  sc: [10, -178],
  sw: [-95, -168],
  // Lighthouse Head
  hn: [-182, -98],
  hc: [-200, 18],
  hs: [-168, 118],
  lf: [-236, 92],
  lh: [-238, 226],
  rmp: [-262, 92],
  // Old Market grid
  ma1: [-60, 120],
  ma2: [20, 120],
  ma3: [95, 120],
  mb1: [-60, 50],
  mb2: [20, 50],
  mb3: [95, 50],
  mc1: [-60, -25],
  mc2: [20, -25],
  mc3: [95, -25],
  // Pier end
  pe: [40, 322],
  // Docks yard entrance
  dy: [205, 20],
  // The Downs: the ring road round the airfield, and the apron
  uj: [10, -386],
  ue: [228, -402],
  un: [10, -624],
  uw: [-228, -402],
  ua: [10, -404],
};

export type RoadKind = 'main' | 'street' | 'lane' | 'plaza' | 'pier' | 'yard';

export interface RoadDef {
  name: string;
  kind: RoadKind;
  width: number;
  traffic: boolean;
  /** Node ids (junctions) and [x, z] shape points in between. */
  path: (string | [number, number])[];
  /** Pier roads are decks over water and do not shape the terrain. */
  deckHeight?: number;
  /** Out of town (the Downs): its houses come from their own dice, after the town's. */
  outskirts?: boolean;
}

export const ROADS: RoadDef[] = [
  {
    name: 'The Loop',
    kind: 'main',
    width: 12,
    traffic: true,
    path: [
      'fw', 'fm1', 'fm2', 'pier', 'fm3', 'fe', [171, 166], 'ds', 'dm', 'dn', [150, -92], 'se', [66, -160], 'sc',
      [-45, -184], 'sw', [-142, -142], 'hn', [-203, -42], 'hc', [-196, 70], 'hs', [-152, 160], 'fw',
    ],
  },
  { name: 'Chapel Street', kind: 'street', width: 9, traffic: true, path: ['fm1', 'ma1', 'mb1', 'mc1'] },
  { name: 'Market Row', kind: 'street', width: 9, traffic: true, path: ['fm2', 'ma2'] },
  { name: 'Market Square', kind: 'plaza', width: 20, traffic: false, path: ['ma2', 'mb2'] },
  { name: 'Steps Street', kind: 'street', width: 9, traffic: true, path: ['mb2', 'mc2', [18, -80], [14, -130], 'sc'] },
  { name: 'Harbour Road', kind: 'street', width: 9, traffic: true, path: ['fm3', 'ma3', 'mb3', 'mc3'] },
  { name: 'High Street', kind: 'street', width: 9, traffic: true, path: ['ma1', 'ma2', 'ma3', [140, 128], 'ds'] },
  { name: 'Ropewalk', kind: 'street', width: 9, traffic: true, path: ['mb1', 'mb2', 'mb3', 'dm'] },
  { name: 'Top Road', kind: 'street', width: 9, traffic: true, path: ['mc1', 'mc2', 'mc3'] },
  { name: 'Westgate', kind: 'street', width: 9, traffic: true, path: ['mb1', [-112, 66], 'hs'] },
  { name: 'Gull Hill', kind: 'street', width: 8, traffic: true, path: ['mc1', [-102, -58], [-150, -76], 'hn'] },
  { name: 'Coal Lane', kind: 'street', width: 8, traffic: true, path: ['mc3', [132, -70], 'se'] },
  {
    name: 'Zigzag',
    kind: 'lane',
    width: 7,
    traffic: true,
    path: ['mc2', [62, -52], [78, -80], [-20, -108], [-72, -132], 'sw'],
  },
  { name: 'Lighthouse Road', kind: 'lane', width: 8, traffic: false, path: ['hc', [-230, 58], 'lf', [-228, 160], [-234, 204], 'lh'] },
  { name: 'Jumpers Point', kind: 'lane', width: 10, traffic: false, path: ['lf', 'rmp'] },
  { name: 'Yard Gate', kind: 'street', width: 10, traffic: false, path: ['dm', 'dy'] },
  { name: 'The Pier', kind: 'pier', width: 12, traffic: false, path: ['pier', [40, 212], [40, 260], 'pe'], deckHeight: 4.2 },
  { name: 'The Notch', kind: 'main', width: 11, traffic: true, outskirts: true, path: ['sc', [17, -232], [15, -290], [9, -345], 'uj'] },
  {
    name: 'Downs Ring',
    kind: 'main',
    width: 11,
    traffic: true,
    outskirts: true,
    path: [
      'uj', [90, -387], [165, -391], 'ue', [250, -470], [238, -560], [160, -614], 'un', [-140, -614], [-238, -560],
      [-250, -470], 'uw', [-165, -391], [-90, -387], 'uj',
    ],
  },
  { name: 'Airfield Way', kind: 'yard', width: 12, traffic: false, outskirts: true, path: ['uj', 'ua'] },
];

// ---- Zones -----------------------------------------------------------------

/** Flat areas shaped into the terrain (drift yard, car parks, lighthouse green). */
export interface FlatZone {
  name: string;
  /** Axis-aligned rectangle min/max. */
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  height: number | 'auto';
  surface: 'concrete' | 'cobble' | 'grass' | 'tarmac';
  /** Keep buildings and props out. */
  reserve: boolean;
}

export const ZONES: FlatZone[] = [
  { name: 'Drift Yard', x0: 196, z0: -46, x1: 278, z1: 58, height: MAP.dockLevel, surface: 'concrete', reserve: true },
  { name: 'Quay', x0: 176, z0: 58, x1: 196, z1: 230, height: MAP.dockLevel, surface: 'concrete', reserve: false },
  { name: 'Lighthouse Green', x0: -272, z0: 214, x1: -224, z1: 262, height: 'auto', surface: 'grass', reserve: true },
  { name: 'Jumpers Point', x0: -284, z0: 80, x1: -250, z1: 104, height: 'auto', surface: 'tarmac', reserve: true },
  { name: 'Airfield', x0: -214, z0: -506, x1: 214, z1: -404, height: MAP.downsLevel, surface: 'tarmac', reserve: true },
];

/** The airfield on the Downs: a runway running east and west, the apron, hangars and tower to the south of it. */
export const AIRFIELD = {
  runway: { x0: -196, x1: 196, z: -482, width: 26 },
  apron: { x0: -96, x1: 96, z0: -462, z1: -408 },
  /** Two hangars either side of the road in from the ring road. */
  hangars: [-54, 54] as readonly number[],
  /** The hangars' open fronts face the runway. */
  hangarZ: -426,
  tower: { x: 132, z: -432 },
  windsock: { x: -120, z: -456 },
  /** Where the plane waits: the west end of the runway, pointing east. */
  plane: { x: -180, z: -482, yaw: Math.PI / 2 },
  /** A second helipad, on the apron. */
  helipad: { x: -132, z: -432, yaw: Math.PI / 2 },
} as const;

// ---- Landmarks and named places -----------------------------------------------

/** The helicopter's pad: a gap in the container stacks on the quay. */
export const HELIPAD = { x: 186, z: 188, yaw: Math.PI, clear: 9 };

/** Every helicopter's home: the quay, and the airfield. */
export const HELIPADS: readonly { x: number; z: number; yaw: number }[] = [HELIPAD, AIRFIELD.helipad];

/** Where the speedboats wait: off the beach either side of the pier, and in the harbour by the quay. */
export const MOORINGS: readonly { x: number; z: number; yaw: number }[] = [
  { x: 64, z: 262, yaw: 0 },
  { x: -40, z: 262, yaw: 0 },
  { x: 203, z: 150, yaw: 0 },
];

export const LANDMARKS = {
  spawn: { x: 30, z: 184, yaw: Math.PI / 2 },
  pier: { x: 40, z: 250, yaw: Math.PI },
  pierEnd: { x: 40, z: 312, yaw: 0 },
  bigWheel: { x: 58, z: 282, yaw: 0 },
  front: { x: -40, z: 196, yaw: -Math.PI / 2 },
  beach: { x: -20, z: 222, yaw: -Math.PI / 2 },
  market: { x: 20, z: 85, yaw: 0 },
  steps: { x: 16, z: -110, yaw: Math.PI },
  stepsTop: { x: 10, z: -175, yaw: 0 },
  docks: { x: 236, z: 6, yaw: Math.PI / 2 },
  crane: { x: 232, z: 60, yaw: 0 },
  lighthouse: { x: -255, z: 244, yaw: 0 },
  headland: { x: -200, z: 20, yaw: 0 },
  launch: { x: -250, z: 92, yaw: -Math.PI / 2 },
  notch: { x: 15, z: -290, yaw: Math.PI },
  downs: { x: 0, z: -560, yaw: Math.PI / 2 },
  airfield: { x: 10, z: -398, yaw: Math.PI },
  runway: { x: -170, z: -470, yaw: Math.PI / 2 },
} as const;

export type LandmarkId = keyof typeof LANDMARKS;

/** Where the giant launch ramp sits (lip faces west, over the sea). */
export const LAUNCH_RAMP = { x: -274, z: 92, yaw: -Math.PI / 2, length: 20, height: 6.5, width: 12 };
