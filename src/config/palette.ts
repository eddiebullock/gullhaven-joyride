// Gullhaven palette. The five core colours carry the look; the supporting
// tints are mixed from them so the city stays coherent.

export const CORE = {
  marmalade: 0xf2932e, // sunlight, signs, hero jacket
  seaGlass: 0x5fb8a5, // water, trams, railings
  cream: 0xf6e7c8, // walls, beach
  ink: 0x1c2b45, // night, roads, UI
  postbox: 0xd8412f, // accents only
} as const;

export const PALETTE = {
  ...CORE,

  // Ground
  sand: 0xead2a0,
  wetSand: 0xc9b07f,
  grass: 0x9dbb72,
  grassDark: 0x7fa060,
  cliff: 0x9c8a76,
  cliffDark: 0x766656,
  rock: 0x8c8378,
  asphalt: 0x4f4c4a,
  asphaltLight: 0x5a5a60,
  pavement: 0xd9ccb2,
  kerb: 0xe9dfcb,
  roadLine: 0xf6e7c8,
  roadLineYellow: 0xf2b84a,
  cobble: 0xb8a58a,
  boardwalk: 0xb98a5e,
  concrete: 0xbfb6a6,

  // Buildings: terrace paints, all mixed toward cream so they sit together
  paints: [
    0xf6e7c8, // cream
    0xf3c9a0, // apricot
    0xe8a49a, // coral (postbox tint)
    0xa9d6c9, // sea glass tint
    0xf4d68a, // butter
    0x9ec4d8, // harbour blue
    0xd9b8d6, // lilac
    0xf2b06a, // marmalade tint
    0xc8dba6, // pistachio
    0xffffff, // whitewash
  ],
  roof: 0x5a4a52,
  roofSlate: 0x55596a,
  roofTerracotta: 0xc8674a,
  windowDay: 0x2c3e5c,
  windowNight: 0xffd38a,
  door: 0x1c2b45,
  awningStripes: [0xd8412f, 0x5fb8a5, 0xf2932e, 0x1c2b45],
  warehouse: 0x8fa3b5,
  container: [0xd8412f, 0x5fb8a5, 0xf2932e, 0x1c2b45, 0xf4d68a, 0x6f8fb0],

  // Water and sky
  seaDeep: 0x2f7f86,
  seaShallow: 0x5fb8a5,
  foam: 0xf6f1e4,
  skyDayTop: 0x6db3d6,
  skyDayHorizon: 0xcfe9e6,
  skyGoldenTop: 0x4f86c8,
  skyGoldenHorizon: 0xf6c27a,
  skyDuskTop: 0x2b3a66,
  skyDuskHorizon: 0xe8826a,
  skyNightTop: 0x0c1428,
  skyNightHorizon: 0x1c2b45,
  sunDay: 0xfff1d6,
  sunGolden: 0xffb35c,
  moon: 0xc9d8ff,

  // Characters
  skin: [0xf1c8a8, 0xd9a07a, 0xb07650, 0x8a5a3c, 0xf5d5bf, 0x6e4630],
  hairBlonde: 0xf3d27a,
  hairBlondeShade: 0xd9b25a,
  dungarees: 0x2b3f66,
  boots: 0x5fb8a5,

  // Wardens
  wardenVan: 0xf6e7c8,
  wardenLight: 0xf2932e,

  // FX
  smoke: 0xd8d2c8,
  spark: 0xffc46a,
  foamBlob: 0xfff8ef,
  chip: 0xf5c542,
} as const;

/** Convert a 0xRRGGBB number into a CSS hex string. */
export function css(hex: number): string {
  return '#' + hex.toString(16).padStart(6, '0');
}
