// Gullhaven, as data. Everything procedural (building lots, props, colours)
// grows from this file and SEED, so the city is identical on every load.
// To extend the city: add nodes and roads, a landmark, or a district rule.
//
// Coordinates are metres; x runs east, z runs south (north is -z).
// Sea on the west, south and east. A ridge closes the town to the north,
// with one road through it (the Notch) up to the Downs and the airfield,
// and a second ridge closes the Downs. Across the strait to the east is
// Highwater: an island with a downtown of towers on its waterfront and Camp
// Kittiwake, the army base, on the heights behind, joined to the Downs by the
// High Bridge. South of Highwater, across a channel, and east of the docks is
// the zoo island: Wildacre Zoo inside a ring road, joined to the docks by the
// Harbour Bridge and to Highwater's waterfront by the Zoo Bridge.

export const SEED = 0x6a11;

export const MAP = {
  /** The heightfield's rectangle: the town, the ridge and the Downs behind it, and Highwater. */
  grid: { minX: -360, maxX: 760, minZ: -760, maxZ: 480 },
  cell: 4,
  /** Where the player may roam. */
  bounds: { minX: -330, maxX: 735, minZ: -705, maxZ: 468 },
  /** The old island's east edge: its houses are laid out as before Highwater was added. */
  townEast: 330,
  /** And its south edge, likewise (the map grew south for the zoo island). */
  townSouth: 350,
  /** Downtown Highwater, on the island's waterfront. */
  cityLevel: 5,
  townLevel: 3.2,
  dockLevel: 2.6,
  headLevel: 14,
  stepsRise: 22,
  /** The Downs, high behind the ridge, and the airfield on them. */
  downsLevel: 31,
  /** The zoo island, flat and a little above the waterfront's quay. */
  zooLevel: 4.6,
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

/** Highwater, the island across the strait, in the same order (land inside). */
export const HIGHWATER_COAST: [number, number, CoastType][] = [
  [396, -720, 'cliff'],
  [540, -730, 'cliff'],
  [690, -716, 'cliff'],
  [712, -600, 'cliff'],
  [706, -470, 'cliff'],
  [714, -340, 'cliff'],
  [708, -200, 'beach'],
  [706, -30, 'quay'],
  [560, -10, 'quay'],
  [420, -12, 'quay'],
  [392, -60, 'cliff'],
  [388, -200, 'cliff'],
  [396, -330, 'cliff'],
  [386, -470, 'cliff'],
  [394, -600, 'cliff'],
];

/** The zoo island, south of Highwater and east of the docks, in the same order (land inside). */
export const ZOO_COAST: [number, number, CoastType][] = [
  [404, 66, 'quay'],
  [520, 60, 'quay'],
  [600, 62, 'beach'],
  [688, 74, 'cliff'],
  [722, 112, 'cliff'],
  [728, 220, 'cliff'],
  [726, 330, 'cliff'],
  [720, 440, 'beach'],
  [660, 458, 'beach'],
  [540, 456, 'cliff'],
  [440, 462, 'cliff'],
  [390, 420, 'cliff'],
  [384, 300, 'quay'],
  [384, 130, 'cliff'],
];

/** Every coastline: the old island, Highwater, then the zoo island. */
export const COASTS: readonly (readonly [number, number, CoastType][])[] = [COAST, HIGHWATER_COAST, ZOO_COAST];

/** Highwater starts east of here (the strait is between). */
export const HIGHWATER_X = 340;
/** On Highwater, north of here is the heights (Camp Kittiwake), south of it downtown. */
export const HEIGHTS_Z = -430;
/** East of HIGHWATER_X and south of here is the zoo island (the channel is between). */
export const ZOO_Z = 30;

export type DistrictId = 'front' | 'steps' | 'market' | 'docks' | 'head' | 'downs' | 'city' | 'camp' | 'zoo';

export const DISTRICTS: Record<DistrictId, { name: string; blurb: string }> = {
  front: { name: 'The Front', blurb: 'Promenade, beach huts and the pier' },
  steps: { name: 'The Steps', blurb: 'Painted terraces on a very steep hill' },
  market: { name: 'Old Market', blurb: 'Tight lanes, awnings and fruit crates' },
  docks: { name: 'The Docks', blurb: 'Containers, cranes and a drift yard' },
  head: { name: 'Lighthouse Head', blurb: 'Cliff road to the lighthouse' },
  downs: { name: 'The Downs', blurb: 'Big skies, the ring road and the airfield' },
  city: { name: 'Highwater', blurb: 'Towers, avenues and the waterfront' },
  camp: { name: 'Camp Kittiwake', blurb: 'The army base on the Highwater heights' },
  zoo: { name: 'Wildacre Zoo', blurb: 'Two hundred and fifty animals on their own island' },
};

export function districtAt(x: number, z: number): DistrictId {
  if (x > HIGHWATER_X) return z > ZOO_Z ? 'zoo' : z < HEIGHTS_Z ? 'camp' : 'city';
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
  // where the High Bridge leaves the ring road for Highwater
  ux: [250, -470],
  // Highwater: the waterfront, then four streets north, crossed by four avenues
  hq1: [430, -48],
  hq2: [510, -48],
  hq3: [590, -48],
  hq4: [670, -48],
  h11: [430, -120],
  h12: [510, -120],
  h13: [590, -120],
  h14: [670, -120],
  h21: [430, -195],
  h22: [510, -195],
  h23: [590, -195],
  h24: [670, -195],
  h31: [430, -265],
  h32: [510, -265],
  h33: [590, -265],
  h34: [670, -265],
  h41: [430, -335],
  h42: [510, -335],
  h43: [590, -335],
  h44: [670, -335],
  // the top of the hill, where the High Bridge lands; and the camp gate
  hb: [420, -505],
  cg: [474, -560],
  // the zoo island: where the Harbour Bridge and the Zoo Bridge meet the ring
  // road, the zoo's main gate, and the two ends of the safari trail
  zw: [404, 156],
  zn: [510, 88],
  zg: [478, 88],
  zs1: [706, 236],
  zs2: [706, 380],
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
  /** Where it crosses water it is a bridge: on its own deck, the land under it left alone. */
  bridge?: boolean;
  /** No houses along it (Highwater's towers and the camp are laid out by their own code). */
  lots?: false;
  /** A bridge's rise in the middle above the straight line between its ends (default 2.2 m). */
  arch?: number;
  /** What holds a bridge up: H pylons and cables (default), a steel arch over the deck, or truss sides. */
  style?: 'cable' | 'arch' | 'truss';
  /**
   * Added after the town was laid out: the town's houses are placed as if it
   * were not there, so not one of them moves (a unit test checks that none
   * stands on it).
   */
  afterTown?: true;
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
      'uj', [90, -387], [165, -391], 'ue', 'ux', [238, -560], [160, -614], 'un', [-140, -614], [-238, -560],
      [-250, -470], 'uw', [-165, -391], [-90, -387], 'uj',
    ],
  },
  { name: 'Airfield Way', kind: 'yard', width: 12, traffic: false, outskirts: true, path: ['uj', 'ua'] },
  // ---- Highwater (laid out after everything above, so nothing above moves) ----
  {
    name: 'The High Bridge',
    kind: 'main',
    width: 12,
    traffic: true,
    outskirts: true,
    bridge: true,
    lots: false,
    path: ['ux', [300, -482], [345, -492], [385, -500], 'hb'],
  },
  {
    name: 'Highwater Hill',
    kind: 'main',
    width: 12,
    traffic: true,
    outskirts: true,
    lots: false,
    path: ['hb', [450, -482], [510, -455], [580, -420], [640, -372], 'h44'],
  },
  { name: 'Camp Road', kind: 'street', width: 10, traffic: false, outskirts: true, lots: false, path: ['hb', [448, -532], 'cg'] },
  { name: 'The Waterfront', kind: 'main', width: 12, traffic: true, outskirts: true, lots: false, path: ['hq1', 'hq2', 'hq3', 'hq4'] },
  { name: 'Tide Street', kind: 'street', width: 10, traffic: true, outskirts: true, lots: false, path: ['h11', 'h12', 'h13', 'h14'] },
  { name: 'Kelp Street', kind: 'street', width: 10, traffic: true, outskirts: true, lots: false, path: ['h21', 'h22', 'h23', 'h24'] },
  { name: 'Anchor Street', kind: 'street', width: 10, traffic: true, outskirts: true, lots: false, path: ['h31', 'h32', 'h33', 'h34'] },
  { name: 'Lantern Street', kind: 'street', width: 10, traffic: true, outskirts: true, lots: false, path: ['h41', 'h42', 'h43', 'h44'] },
  { name: 'First Avenue', kind: 'main', width: 12, traffic: true, outskirts: true, lots: false, path: ['hq1', 'h11', 'h21', 'h31', 'h41'] },
  { name: 'Second Avenue', kind: 'main', width: 12, traffic: true, outskirts: true, lots: false, path: ['hq2', 'h12', 'h22', 'h32', 'h42'] },
  { name: 'Third Avenue', kind: 'main', width: 12, traffic: true, outskirts: true, lots: false, path: ['hq3', 'h13', 'h23', 'h33', 'h43'] },
  { name: 'Fourth Avenue', kind: 'main', width: 12, traffic: true, outskirts: true, lots: false, path: ['hq4', 'h14', 'h24', 'h34', 'h44'] },
  // ---- The zoo island (after everything above, so nothing above moves) ----
  {
    name: 'The Harbour Bridge',
    kind: 'main',
    width: 12,
    traffic: true,
    outskirts: true,
    bridge: true,
    lots: false,
    afterTown: true,
    arch: 5.5,
    style: 'arch',
    path: ['ds', [190, 141.2], [250, 145.4], [320, 150.2], [380, 154.3], 'zw'],
  },
  {
    name: 'The Zoo Bridge',
    kind: 'main',
    width: 12,
    traffic: true,
    outskirts: true,
    bridge: true,
    lots: false,
    afterTown: true,
    arch: 3,
    style: 'truss',
    path: ['hq2', [510, -24], [510, 0], [510, 40], [510, 70], 'zn'],
  },
  {
    name: 'Wildacre Ring',
    kind: 'main',
    width: 11,
    traffic: true,
    outskirts: true,
    lots: false,
    afterTown: true,
    path: [
      'zw', [404, 250], [404, 330], [406, 380], [414, 408], [432, 426], [458, 436], [540, 437], [620, 437], [674, 435],
      [696, 422], [705, 400], 'zs2', [706, 300], 'zs1', [705, 170], [703, 130], [694, 104], [676, 91], [610, 88], [560, 88],
      'zn', 'zg', [446, 90], [424, 98], [410, 114], [405, 134], 'zw',
    ],
  },
  {
    name: 'Safari Trail',
    kind: 'lane',
    width: 8,
    traffic: false,
    outskirts: true,
    lots: false,
    afterTown: true,
    path: ['zs1', [688, 240], [662, 252], [636, 276], [622, 312], [634, 342], [664, 352], [688, 366], 'zs2'],
  },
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
  { name: 'Camp Kittiwake', x0: 474, z0: -690, x1: 690, z1: -520, height: MAP.downsLevel, surface: 'concrete', reserve: true },
];

/**
 * The Big Biscuit, the container ship moored along the docks' south quay
 * (world/ship.ts), bow east. Its stern ramp comes down on the west quay.
 */
export const SHIP = {
  /** The transom, where the forecastle starts, where the bow narrows, and the stem at deck height. */
  stern: 204,
  fore: 328,
  bow: 334,
  tip: 351,
  z0: 70,
  z1: 98,
  deck: 7,
  foreDeck: 9.6,
  /** The stern ramp: its foot on the quay, and its width. */
  ramp: { x: 184, z0: 72, z1: 80 },
  /** The bridge deck on top of the superstructure, and the wheelhouse on it. */
  bridge: { x0: 268, x1: 280, y: 22 },
  wheelhouse: { x0: 269, x1: 279, z0: 79, z1: 96 },
  /** The helicopter pad on the forecastle. */
  pad: { x: 337.5, z: 84 },
} as const;

/** Gull Park: one downtown block left green, with a fountain in the middle. */
export const GULL_PARK = { x0: 600, z0: -256, x1: 660, z1: -204 } as const;

/** Camp Kittiwake: the fence round the flat ground, the gate on its west side. */
export const CAMP = {
  x0: 478,
  z0: -686,
  x1: 686,
  z1: -524,
  gate: { x: 478, z: -560 },
  helipad: { x: 640, z: -560, yaw: Math.PI },
  parade: { x: 560, z: -600 },
} as const;

/**
 * Drop Zone's target on the Downs (challenges/challenges.ts): open grass west
 * of Hollin Farm, 148 m from the start ring on the runway, kept clear of trees.
 * (It was in the middle of the Downs, where the farm's wheat now grows.)
 */
export const DROP_ZONE = { x: -196, z: -540, clear: 34 } as const;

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

/** Where the Harbour Bridge crosses the quay: a gap in the container stacks and crates there. */
export const HARBOUR_BRIDGE_QUAY = { z: 141, clear: 9 } as const;

/** The helicopter's pad: a gap in the container stacks on the quay. */
export const HELIPAD = { x: 186, z: 188, yaw: Math.PI, clear: 9 };

/** Every helicopter's home: the quay, and the airfield. */
export const HELIPADS: readonly { x: number; z: number; yaw: number }[] = [HELIPAD, AIRFIELD.helipad, CAMP.helipad];

/** Where the speedboats wait: off the beach either side of the pier, and in the harbour by the quay. */
export const MOORINGS: readonly { x: number; z: number; yaw: number }[] = [
  { x: 64, z: 262, yaw: 0 },
  { x: -40, z: 262, yaw: 0 },
  // (moved down the quay from z 150, out from under the Harbour Bridge)
  { x: 205, z: 176, yaw: 0 },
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
  highwater: { x: 550, z: -158, yaw: 0 },
  waterfront: { x: 550, z: -36, yaw: Math.PI / 2 },
  highBridge: { x: 240, z: -468, yaw: Math.PI / 2 },
  camp: { x: 560, z: -580, yaw: Math.PI / 2 },
  harbourBridge: { x: 196, z: 141, yaw: Math.PI / 2 },
  zooBridge: { x: 510, z: -30, yaw: 0 },
  zoo: { x: 478, z: 78, yaw: 0 },
  zooPlaza: { x: 478, z: 124, yaw: 0 },
  safari: { x: 700, z: 236, yaw: -Math.PI / 2 },
} as const;

export type LandmarkId = keyof typeof LANDMARKS;

/** Where the giant launch ramp sits (lip faces west, over the sea). */
export const LAUNCH_RAMP = { x: -274, z: 92, yaw: -Math.PI / 2, length: 20, height: 6.5, width: 12 };
