// Challenges: races through checkpoints (one at midnight, one on foot), timed
// smash sprees, getaways from a sudden burst of heat, the big jump, a drift
// session, a minute of big air, a beacon hunt, a golden chip hunt, a speed
// trap, a minute of wrecking cars and holding out against rising heat. Each
// has a glowing start ring somewhere in town;
// she stops inside it, a countdown runs, and the clock starts. Results earn
// bronze, silver or gold, are saved per challenge, and each medal pays once.
//
// Race routes are written as junction names from the road layout, so the
// path, its length, the checkpoints and the medal times all come from the
// real streets rather than hand-placed coordinates.

import {
  BufferAttribute,
  Color,
  CylinderGeometry,
  DoubleSide,
  BufferGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  TorusGeometry,
  Vector3,
} from 'three';
import type { EventBus } from '../core/events';
import type { SaveData } from '../core/save';
import type { WorldLike } from '../core/types';
import { DROP_ZONE, SHIP } from '../world/layout';
import type { Vehicle } from '../vehicles/vehicle';
import {
  followsLine,
  formatResult,
  formatTarget,
  formatTime,
  higherIsBetter,
  isBetter,
  MEDAL_NAMES,
  medalFor,
  MPS_TO_MPH,
  needsAircraft,
  needsPolice,
  needsWheels,
  rewardFor,
  smashPoints,
  type ChallengeKind,
  type Medals,
} from './rules';

type Where = { road: string; i: number } | { landmark: string } | { x: number; z: number; yaw: number; y?: number };

interface Def {
  id: string;
  kind: ChallengeKind;
  name: string;
  blurb: string;
  /** Races and the stunt: junction ids in order; consecutive ones share a road. */
  route?: string[];
  /** Races: metres into the route where the start line sits. */
  lead?: number;
  /** Races: metres short of the last junction where the finish sits. */
  trimEnd?: number;
  /** Races: medal times scale with this (bigger is more forgiving: hills, hairpins). */
  pace?: number;
  /** Smash and getaway starts. */
  at?: Where;
  /** Getaways: the heat she starts with. */
  heat?: number;
  /** Smash, drift and air: seconds on the clock. Stunt: seconds to make the jump. */
  duration?: number;
  /** Races: the clock jumps to the middle of the night when the countdown starts. */
  night?: boolean;
  /** Hunts: the junctions where the beacons stand (any order). */
  beacons?: string[];
  /** A chip hunt: golden chip spots (their ids), some of them in mid-air. */
  chips?: number[];
  /**
   * A climbing hunt: beacons at these spots (x, the height of the floor
   * there, z), each counted only standing on that floor, not from the one
   * below or above.
   */
  points?: [x: number, y: number, z: number][];
  /** A speed trap: where the camera stands (snapped to the nearest road). */
  gate?: { x: number; z: number };
  /** A flying course: rings in the sky, in order, as x, height above the sea, z. */
  rings?: [x: number, y: number, z: number][];
  /** Skydiving: the middle of the target on the ground. */
  target?: { x: number; z: number };
  /** Smash and getaway medal thresholds (races work theirs out). */
  medals?: Medals;
  rewards?: [number, number, number];
}

/**
 * Sideways: metres slid in 45 s. A test driver holding a power slide the
 * whole time scores 340 to 390 m in any car, so gold needs one held for most
 * of the session (DECISIONS 83).
 */
const DRIFT_MEDALS: Medals = [80, 170, 260];
/**
 * Big Air: seconds off the ground in a minute. A test driver shuttling
 * between the two beach ramps flat out scores about 10 s (DECISIONS 83).
 */
const AIR_MEDALS: Medals = [5, 9, 14];
/**
 * Speed Trap, in mph through the camera. Flat out on a 150 m run-up with one
 * burst of boost, a headless test driver reaches: Pip 77, Brannigan 85,
 * patrol car 101, Swift Nine 102, and 15 to 20 more fully tuned. Gold needs a
 * quick car, a long run-up and the boost saved for the end (DECISIONS 92).
 */
const SPEED_MEDALS: Medals = [70, 85, 98];
/** Wrecking Crew: cars set alight in a minute. A pea shooter takes about three seconds a car; a rocket, one shot. */
const WRECK_MEDALS: Medals = [3, 6, 10];
/** Hold Out: seconds free while the heat climbs from 2 to 5; two minutes is the end and the gold. */
const SURVIVE_MEDALS: Medals = [40, 75, 120];

/**
 * Drop Zone: metres from the middle, bronze to gold, the rings painted on the
 * target. A steady glide drifts 10 m/s and a flare 4.5, so gold needs a flare
 * timed onto the middle (DECISIONS 105).
 */
const DROP_MEDALS: Medals = [25, 10, 3];
/** Open grass on the Downs beside the farm, flat and clear of trees, houses, walls and roads for 34 m round. */
export const DROP_TARGET = { x: DROP_ZONE.x, z: DROP_ZONE.z };
/** She must leave the aircraft at least this high above the ground. */
const DROP_MIN = 20;

const DEFS: Def[] = [
  {
    id: 'loop',
    kind: 'race',
    name: 'Round the Loop',
    blurb: 'One lap of the ring road: the seafront, the docks, over the top of the hill and down past the headland.',
    route: ['fw', 'fm1', 'fm2', 'pier', 'fm3', 'fe', 'ds', 'dm', 'dn', 'se', 'sc', 'sw', 'hn', 'hc', 'hs', 'fw'],
    lead: 20,
    rewards: [150, 350, 750],
  },
  {
    id: 'hill',
    kind: 'race',
    name: 'Hill Climb',
    blurb: 'Up Steps Street and round every bend of the Zigzag to the top of Gull Hill.',
    route: ['mb2', 'mc2', 'sw'],
    lead: 12,
    pace: 1.5,
  },
  {
    id: 'lighthouse',
    kind: 'race',
    name: 'Lighthouse Dash',
    blurb: 'Over Gull Hill, round the headland and out along the cliff road to the lighthouse.',
    route: ['mc1', 'hn', 'hc', 'lf', 'lh'],
    lead: 12,
    trimEnd: 6,
    pace: 1.25,
  },
  {
    id: 'harbour',
    kind: 'race',
    name: 'Harbour Run',
    blurb: 'From the docks, down Harbour Road and out to the end of the pier. Brake before the ramp. Or do not.',
    route: ['dm', 'mb3', 'fm3', 'pier', 'pe'],
    lead: 10,
    trimEnd: 26,
    pace: 1.5,
  },
  {
    id: 'midnight',
    kind: 'race',
    name: 'Midnight Run',
    blurb: 'The clock jumps to midnight. Snake through the old town: High Street, Chapel Street, Ropewalk and along the Top Road.',
    route: ['ma3', 'ma2', 'ma1', 'mb1', 'mb2', 'mb3', 'mc3', 'mc2', 'mc1'],
    lead: 10,
    trimEnd: 8,
    pace: 1.35,
    night: true,
  },
  {
    id: 'headland',
    kind: 'race',
    name: 'Headland Charge',
    blurb: 'From the top of the town, down the west side of the Loop: Gull Hill corner, round the headland, down to the Front and along it.',
    route: ['sw', 'hn', 'hc', 'hs', 'fw', 'fm1'],
    // well clear of Hill Climb's finish at the same junction, and the finish
    // short of the Pier Sprint ring
    lead: 30,
    trimEnd: 20,
    pace: 1.3,
  },
  {
    id: 'bridge-run',
    kind: 'race',
    name: 'Bridge Run',
    blurb: 'From the Downs over the High Bridge, down Highwater Hill, along Fourth Avenue under the towers and onto the Waterfront.',
    route: ['ux', 'hb', 'h44', 'hq4', 'hq2'],
    lead: 20,
    trimEnd: 12,
    // calibrated with the race bot in the Swift Nine (35.4 s): gold just under it
    pace: 1.05,
    rewards: [150, 350, 750],
  },
  {
    id: 'skyline',
    kind: 'race',
    name: 'Skyline Sprint',
    blurb: 'The clock jumps to midnight. Zigzag up through downtown under the lit towers, from the Waterfront to Lantern Street. Every corner is square.',
    route: ['hq1', 'h11', 'h12', 'h22', 'h23', 'h33', 'h34', 'h44'],
    lead: 14,
    trimEnd: 10,
    night: true,
    // six square corners in half a kilometre: the race bot took 40.3 s, so gold sits just under that
    pace: 2.05,
  },
  {
    id: 'pier-sprint',
    kind: 'run',
    name: 'Pier Sprint',
    blurb: 'On foot, no wheels. Along the Front and all the way out to the end of the pier. Hold sprint.',
    route: ['fm1', 'fm2', 'pier', 'pe'],
    lead: 6,
    trimEnd: 10,
  },
  {
    id: 'jumpers',
    kind: 'jump',
    name: 'Jumpers Point',
    blurb: 'One run at the big launch off the headland. Land it as far out as you can: you get one jump.',
    route: ['hc', 'lf', 'rmp'],
    lead: 6,
    duration: 40,
    // bot round the corner: about 50 m in a saloon, 58 m in the Swift Nine;
    // a straight, flat-out run-up in the Swift Nine: 71 to 72 m
    medals: [45, 58, 70],
  },
  {
    id: 'market-smash',
    kind: 'smash',
    name: 'Market Mayhem',
    blurb: 'Forty-five seconds loose in the market. Bins, boards and benches score 1, gulls 2, lamp posts 3.',
    at: { road: 'Market Square', i: 17 },
    duration: 45,
    medals: [10, 20, 30],
  },
  {
    id: 'cones',
    kind: 'smash',
    name: 'Cone Carnage',
    blurb: 'The drift yard is lined with cones and the quay is stacked with crates. Forty-five seconds.',
    at: { landmark: 'docks' },
    duration: 45,
    medals: [12, 22, 32],
  },
  {
    id: 'front-smash',
    kind: 'smash',
    name: 'Seafront Smash',
    blurb: 'Benches, bins, sandwich boards and a great many gulls along the front. Forty-five seconds.',
    at: { road: 'The Loop', i: 58 },
    duration: 45,
    medals: [10, 20, 30],
  },
  {
    id: 'drift',
    kind: 'drift',
    name: 'Sideways',
    blurb: 'Forty-five seconds in the drift yard. Every metre you slide sideways counts. Flick the handbrake into a turn, then hold the steering and the throttle.',
    at: { x: 258, z: -14, yaw: -Math.PI / 2 },
    duration: 45,
    medals: [DRIFT_MEDALS[0], DRIFT_MEDALS[1], DRIFT_MEDALS[2]],
  },
  {
    id: 'big-air',
    kind: 'air',
    name: 'Big Air',
    blurb: 'A minute on the beach between the Beach Hop and the Sand Launcher. Every second with all four wheels off the ground counts.',
    at: { landmark: 'beach' },
    duration: 60,
    medals: [AIR_MEDALS[0], AIR_MEDALS[1], AIR_MEDALS[2]],
  },
  {
    id: 'box-hopper',
    kind: 'hunt',
    name: 'Box Hopper',
    blurb:
      'Eight beacons on the Big Biscuit: on top of the container stacks, in the wheelhouse, out on the bridge wing and at the bow. Any order, on foot. Crates are steps, and the stairs at the back of the bridge go all the way up.',
    at: { x: 207.5, y: SHIP.deck, z: 92, yaw: Math.PI / 2 },
    // floors from world/ship.ts: stack tops are the deck plus 2.6 m a tier; a unit test checks each one
    points: [
      [217, 14.8, 89.55],
      [243, 17.4, 89.55],
      [274, 22, 87.5],
      [274, 22, 72],
      [292, 14.8, 86.9],
      [305, 17.4, 89.55],
      [318, 12.2, 86.9],
      [342.5, 9.6, 84],
    ],
    medals: [180, 125, 90],
  },
  {
    id: 'beacons',
    kind: 'hunt',
    name: 'Beacon Hunt',
    blurb: 'Eight beacons light up round the corners of the Old Market. Reach every one, in any order, on foot or on wheels.',
    at: { x: -20, z: 50, yaw: Math.PI / 2 },
    beacons: ['ma1', 'ma2', 'ma3', 'mb3', 'mc3', 'mc2', 'mc1', 'mb1'],
    pace: 1.35,
  },
  {
    id: 'chip-hunt',
    kind: 'hunt',
    name: 'Golden Chip Hunt',
    blurb: 'Eight golden chips glow along the seafront: the pier, the beach, the far end of the quay, and one hanging in the air off the Sand Launcher, so bring wheels. Any order.',
    at: { x: 108, z: 191, yaw: -Math.PI / 2 },
    chips: [0, 2, 3, 1, 4, 5, 15, 12],
    pace: 1.5,
  },
  {
    id: 'speed-trap',
    kind: 'speed',
    name: 'Speed Trap',
    blurb: 'A speed camera on the Front. A minute and three passes to flash it as fast as you can: pick a long run-up and save the boost for the end.',
    at: { x: 140, z: 186, yaw: -Math.PI / 2 },
    gate: { x: 5, z: 192 },
    duration: 60,
    medals: SPEED_MEDALS,
  },
  {
    id: 'wrecking',
    kind: 'wreck',
    name: 'Wrecking Crew',
    blurb: 'One minute. Set as many cars alight as you can: shoot them, ram them, blow them up. Bang Bang Bargains is just down the road.',
    at: { x: 128, z: 46, yaw: Math.PI / 2 },
    duration: 60,
    medals: WRECK_MEDALS,
    rewards: [150, 350, 750],
  },
  {
    id: 'hold-out',
    kind: 'survive',
    name: 'Hold Out',
    blurb: 'Heat 2, and it climbs every 25 seconds up to 5. There is no losing them this time: stay free for two minutes.',
    at: { x: 40, z: -25, yaw: Math.PI / 2 },
    heat: 2,
    duration: 120,
    medals: SURVIVE_MEDALS,
    rewards: [150, 350, 750],
  },
  {
    id: 'leg-it',
    kind: 'getaway',
    name: 'Leg It',
    blurb: 'Heat 2 out of nowhere. Lose the police as fast as you can.',
    at: { road: 'High Street', i: 58 },
    heat: 2,
    medals: [110, 70, 45],
  },
  {
    id: 'most-wanted',
    kind: 'getaway',
    name: 'Most Wanted',
    blurb: 'Heat 4 and every patrol in town on your tail. Shake them off.',
    at: { road: 'Chapel Street', i: 54 },
    heat: 4,
    medals: [170, 115, 75],
    rewards: [150, 350, 750],
  },
  {
    id: 'sky-rings',
    kind: 'sky',
    name: 'Sky Rings',
    blurb: 'Helicopter or plane. Off the runway, round seven rings in the sky over the Downs, and finish with a low pass over the runway.',
    at: { x: -150, z: -482, yaw: Math.PI / 2 },
    rings: [
      [150, 50, -482],
      [235, 62, -580],
      [60, 70, -615],
      [-130, 66, -625],
      [-250, 56, -520],
      [-215, 48, -405],
      [-20, 38, -482],
    ],
  },
  {
    id: 'island-hop',
    kind: 'sky',
    name: 'Island Hop',
    blurb: 'Helicopter or plane, the whole island: down through the Notch, over the market, past the big wheel and the lighthouse, back over the ridge and low along the runway. Mind the walls in the Notch.',
    at: { x: 150, z: -482, yaw: -Math.PI / 2 },
    rings: [
      [-110, 52, -482],
      [-190, 55, -365],
      [0, 48, -385],
      [15, 37, -292],
      [12, 42, -205],
      [20, 40, 85],
      [110, 22, 320],
      [-230, 30, 300],
      [-170, 48, 20],
      [-120, 84, -300],
      [-60, 38, -482],
    ],
    rewards: [150, 350, 750],
  },
  {
    id: 'drop-zone',
    kind: 'drop',
    name: 'Drop Zone',
    blurb: 'Helicopter or plane. Fly out to the target on the Downs, jump out high up, open the parachute and land as near the middle as you can. Gold inside 3 m.',
    at: { x: -60, z: -482, yaw: Math.PI / 2 },
    target: DROP_TARGET,
    duration: 150,
    medals: DROP_MEDALS,
    rewards: [150, 350, 750],
  },
];

/** The flying courses' rings, for the tests that check they clear the ground. */
export function skyCourses(): { id: string; start: { x: number; z: number }; rings: readonly [number, number, number][] }[] {
  return DEFS.filter((d) => d.rings && d.at && 'x' in d.at).map((d) => ({ id: d.id, start: d.at as { x: number; z: number }, rings: d.rings! }));
}

/**
 * Race medal speeds in m/s (bronze, silver, gold), before a route's pace.
 * Calibrated with the route bot in the fastest car (DECISIONS 61): gold sits
 * between a perfect line and a careful one, bronze is in reach of anything.
 */
const RACE_SPEEDS: Medals = [17.5, 22.5, 27.5];
/** Foot race speeds in m/s: bronze at a run (7.2), gold needs sprinting (11.5) nearly all the way. */
const RUN_SPEEDS: Medals = [6.2, 8.6, 10.4];
/**
 * Flying course speeds in m/s along the straight lines between the rings.
 * The helicopter tops out at 30 and the plane cruises at 42, but both lose
 * time getting off the ground and swinging round to line up (DECISIONS 102).
 */
const SKY_SPEEDS: Medals = [15, 20, 25];
/** A ring in the sky is flown through within this many metres of its middle, across or up and down. */
const HOOP_R = 11;
/** How big the rings look. */
const HOOP_SIZE = 10;
/**
 * Drifting: at least this fast, this far off the way the car points (7
 * degrees: cornering on grip stays under 6, a held slide runs at 8 to 12),
 * on two wheels or more.
 */
const DRIFT_SPEED = 6;
const DRIFT_SLIP = 0.12;
const DRIFT_SLIP_MAX = 1.9;
/** Air: hops shorter than this do not count (kerbs, bumps); longer ones are a car on its roof. */
const AIR_MIN = 0.35;
const AIR_MAX = 6;
/** The time of day a midnight race sets (0.5 is noon). */
const NIGHT_TIME = 0.96;
/** A beacon is reached within this many metres. */
const BEACON_R = 4.5;
/** A hunt's golden chip is grabbed within this many metres across, and this many up or down (an airborne one needs a jump). */
const CHIP_R = 3.5;
const CHIP_UP = 2.5;
const CHIP_COLOUR = 0xffc23a;
/** A speed trap ends after this many passes through the camera (or its minute). */
const SPEED_PASSES = 3;
/** Holding out: the heat goes up one level this often, to five. */
const HEAT_EVERY = 25;
/** Streets are longer than a straight line between two points by about this much (the old town is a grid). */
const ROAD_FACTOR = 1.3;
const START_R = 6;
/**
 * Starting by stopping in a ring: a car must all but stop (under 2.5 m/s for
 * 0.8 s); on foot she must stand still (under 0.6 m/s for 1.2 s), so a slow
 * walk across the market does not start a smash or, worse, a police chase.
 */
const STOP_CAR = { speed: 2.5, time: 0.8 };
const STOP_FOOT = { speed: 0.6, time: 1.2 };
/** During the countdown, this far from the start calls it off (on foot, just leaving the ring). */
const CALL_OFF_CAR = 18;
const CALL_OFF_FOOT = START_R + 2;
const CHECK_R = 9.5;
const COUNTDOWN = 3;
/** Seconds a race allows out of a vehicle. */
const OUT_LIMIT = 6;

export interface PathPoint {
  x: number;
  y: number;
  z: number;
  /** Metres from the start line. */
  s: number;
}

export interface Challenge {
  id: string;
  kind: ChallengeKind;
  name: string;
  blurb: string;
  start: { x: number; y: number; z: number; yaw: number };
  /** Races: the line to follow (every 2 m) and the checkpoints; the last is the finish. */
  path: PathPoint[];
  checkpoints: PathPoint[];
  length: number;
  medals: Medals;
  /** Seconds before it counts as failed (smash, drift, air: its duration). */
  limit: number;
  heat: number;
  /** A midnight race. */
  night: boolean;
  /** A chip hunt: its checkpoints are golden chips, grabbed within a sphere (some are in the air). */
  chips: boolean;
  /** A climbing hunt: a beacon counts only from its own floor. */
  climb: boolean;
  rewards: readonly [number, number, number];
}

/** Where a golden chip is, for a chip hunt. */
export interface ChipPoint {
  id: number;
  pos: { x: number; y: number; z: number };
}

interface RoadLike {
  def: { name: string };
  closed: boolean;
  pts: { x: number; y: number; z: number; tx: number; tz: number }[];
  nodes: Map<string, number>;
}

/** Work out every challenge for this world (none without a road network). */
export function resolveChallenges(world: WorldLike, chips: readonly ChipPoint[] = []): Challenge[] {
  const roads = world.roads?.roads as readonly RoadLike[] | undefined;
  if (!roads) return [];
  const out: Challenge[] = [];
  for (const d of DEFS) {
    try {
      const c = d.route ? resolveRoute(d, roads) : resolveSpot(d, roads, world, chips);
      if (c) out.push(c);
    } catch (err) {
      console.warn(`[challenges] ${d.id} skipped`, err);
    }
  }
  return out;
}

/** A race (or the stunt's run-up) along junctions of the road layout. */
function resolveRoute(d: Def, roads: readonly RoadLike[]): Challenge | null {
  const route = d.route ?? [];
  const pts: { x: number; y: number; z: number }[] = [];
  const nodeAt: number[] = [];
  for (let k = 0; k + 1 < route.length; k++) {
    const a = route[k]!;
    const b = route[k + 1]!;
    const road = roads.find((r) => r.nodes.has(a) && r.nodes.has(b));
    if (!road) throw new Error(`no road joins ${a} and ${b}`);
    const n = road.pts.length;
    const ia = road.nodes.get(a)!;
    const ib = road.nodes.get(b)!;
    let steps: number;
    let dir: number;
    if (road.closed) {
      const fwd = (ib - ia + n) % n;
      const back = (ia - ib + n) % n;
      dir = fwd <= back ? 1 : -1;
      steps = Math.min(fwd, back);
    } else {
      dir = ib >= ia ? 1 : -1;
      steps = Math.abs(ib - ia);
    }
    for (let j = pts.length ? 1 : 0; j <= steps; j++) {
      const p = road.pts[(((ia + dir * j) % n) + n) % n]!;
      pts.push({ x: p.x, y: p.y, z: p.z });
    }
    nodeAt.push(pts.length - 1);
  }
  if (pts.length < 4) return null;
  // distances along it
  const s: number[] = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.z - pts[i - 1]!.z));
  const total = s[s.length - 1]!;
  const lead = d.lead ?? 0;
  const end = total - (d.trimEnd ?? 0);
  const path: PathPoint[] = [];
  for (let i = 0; i < pts.length; i++) {
    if (s[i]! < lead || s[i]! > end) continue;
    path.push({ ...pts[i]!, s: s[i]! - lead });
  }
  const length = path[path.length - 1]!.s;
  // checkpoints: every turn onto a new road, filled in so none is too far
  // from the last, never bunched up, and always the finish
  const wanted = nodeAt.map((i) => s[i]! - lead).filter((v) => v > 40 && v < length - 30);
  const marks: number[] = [];
  let last = 0;
  for (const v of [...wanted, length]) {
    while (v - last > 130) {
      last += Math.min(110, (v - last) / 2);
      marks.push(last);
    }
    if (v - last >= 45 || v === length) {
      marks.push(v);
      last = v;
    }
  }
  if (marks.length >= 2 && marks[marks.length - 1]! - marks[marks.length - 2]! < 30) marks.splice(marks.length - 2, 1);
  const at = (v: number): PathPoint => {
    let best = path[0]!;
    for (const p of path) if (Math.abs(p.s - v) < Math.abs(best.s - v)) best = p;
    return best;
  };
  // the stunt has no checkpoints, just a beam over the end of the run-up
  const checkpoints = d.kind === 'jump' ? [path[path.length - 1]!] : marks.map(at);
  const p0 = path[0]!;
  const p1 = path[Math.min(3, path.length - 1)]!;
  const pace = d.pace ?? 1;
  const speeds = d.kind === 'run' ? RUN_SPEEDS : RACE_SPEEDS;
  const medals = d.medals ?? (speeds.map((v) => Math.round((length / v) * pace)) as unknown as Medals);
  return {
    id: d.id,
    kind: d.kind,
    name: d.name,
    blurb: d.blurb,
    start: { x: p0.x, y: p0.y, z: p0.z, yaw: Math.atan2(p1.x - p0.x, p1.z - p0.z) },
    path,
    checkpoints,
    length,
    medals,
    limit: d.duration ?? Math.round(medals[0] * 1.6 + 20),
    heat: 0,
    night: !!d.night,
    chips: false,
    climb: false,
    rewards: d.rewards ?? [100, 250, 500],
  };
}

function resolveSpot(d: Def, roads: readonly RoadLike[], world: WorldLike, chips: readonly ChipPoint[] = []): Challenge | null {
  const at = d.at;
  if (!at || (!d.medals && !d.beacons && !d.chips && !d.rings && !d.points)) return null;
  let start: Challenge['start'];
  if ('road' in at) {
    const road = roads.find((r) => r.def.name === at.road);
    const p = road?.pts[Math.min(at.i, (road?.pts.length ?? 1) - 1)];
    if (!p) throw new Error(`no road ${at.road}`);
    start = { x: p.x, y: p.y, z: p.z, yaw: Math.atan2(p.tx, p.tz) };
  } else if ('x' in at) {
    start = { x: at.x, y: at.y ?? world.heightAt(at.x, at.z), z: at.z, yaw: at.yaw };
  } else {
    const p = world.landmarks[at.landmark];
    if (!p) throw new Error(`no landmark ${at.landmark}`);
    start = { x: p.x, y: p.y, z: p.z, yaw: p.yaw };
  }
  // a hunt's beacons stand on its junctions; medals from the shortest
  // nearest-first tour, as the streets go, at race speeds
  const checkpoints: PathPoint[] = [];
  let length = 0;
  let medals = d.medals;
  if (d.beacons) {
    for (const id of d.beacons) {
      const road = roads.find((r) => r.nodes.has(id));
      const p = road?.pts[road.nodes.get(id)!];
      if (!p) throw new Error(`no junction ${id}`);
      checkpoints.push({ x: p.x, y: p.y, z: p.z, s: 0 });
    }
  }
  if (d.points) {
    for (const [x, y, z] of d.points) checkpoints.push({ x, y, z, s: 0 });
    length = tourLength(start, checkpoints) * ROAD_FACTOR;
  }
  if (d.chips) {
    for (const id of d.chips) {
      const c = chips.find((x) => x.id === id);
      if (c) checkpoints.push({ x: c.pos.x, y: c.pos.y, z: c.pos.z, s: 0 });
    }
    // the world may not have every spot (a test ground has none): not worth a hunt
    if (checkpoints.length < 4) return null;
  }
  // a speed trap's camera stands on the road nearest its spot
  if (d.gate) {
    let best: { x: number; y: number; z: number } | null = null;
    let bd = Infinity;
    for (const r of roads)
      for (const p of r.pts) {
        const dd = (p.x - d.gate.x) ** 2 + (p.z - d.gate.z) ** 2;
        if (dd < bd) {
          bd = dd;
          best = p;
        }
      }
    if (!best || bd > 30 * 30) throw new Error('no road at the speed camera');
    checkpoints.push({ x: best.x, y: best.y, z: best.z, s: 0 });
  }
  if (d.beacons || d.chips) {
    length = tourLength(start, checkpoints) * ROAD_FACTOR;
    medals = RACE_SPEEDS.map((v) => Math.round((length / v) * (d.pace ?? 1))) as unknown as Medals;
  }
  // a flying course: its rings in order, and medals from the straight lines between them
  if (d.rings) {
    let prev = { x: start.x, y: start.y, z: start.z };
    for (const [x, y, z] of d.rings) {
      length += Math.hypot(x - prev.x, y - prev.y, z - prev.z);
      checkpoints.push({ x, y, z, s: length });
      prev = { x, y, z };
    }
    medals = SKY_SPEEDS.map((v) => Math.round(length / v)) as unknown as Medals;
  }
  // skydiving: the target is its one checkpoint, on the ground
  if (d.target) {
    const { x, z } = d.target;
    checkpoints.push({ x, y: world.heightAt(x, z), z, s: 0 });
    length = Math.hypot(x - start.x, z - start.z);
  }
  if (!medals) return null;
  return {
    id: d.id,
    kind: d.kind,
    name: d.name,
    blurb: d.blurb,
    start,
    path: [],
    checkpoints,
    length,
    medals,
    limit: d.kind === 'getaway' ? 240 : d.kind === 'hunt' ? Math.round(medals[0] * 1.6 + 20) : (d.duration ?? 45),
    heat: d.heat ?? 0,
    night: false,
    chips: !!d.chips,
    climb: !!d.points,
    rewards: d.rewards ?? [100, 250, 500],
  };
}

/** Straight-line length of the nearest-first tour from a start through every point. */
export function tourLength(start: { x: number; z: number }, pts: readonly { x: number; z: number }[]): number {
  const left = [...pts];
  let at = start;
  let total = 0;
  while (left.length) {
    let best = 0;
    for (let i = 1; i < left.length; i++) {
      if (Math.hypot(left[i]!.x - at.x, left[i]!.z - at.z) < Math.hypot(left[best]!.x - at.x, left[best]!.z - at.z)) best = i;
    }
    const p = left.splice(best, 1)[0]!;
    total += Math.hypot(p.x - at.x, p.z - at.z);
    at = p;
  }
  return total;
}

// ---- the running game ---------------------------------------------------------

export interface ChallengeHost {
  events: EventBus;
  save: SaveData;
  world: WorldLike;
  /** Ground under a point (props and decks included). */
  groundAt(x: number, z: number, from: number): number | null;
  hero(): {
    pos: Vector3;
    vel: Vector3;
    state: string;
    vehicle: Vehicle | null;
    grounded?: boolean;
    /** Under an open parachute. */
    chute?: boolean;
  };
  heat(): number;
  raiseHeat(level: number): void;
  /** Set the time of day (0.5 is noon): a midnight race. */
  setClock(t: number): void;
  policeOn(): boolean;
  addMoney(n: number): void;
  writeSave(): void;
  restoreProps(x: number, z: number, r: number, clear: { x: number; z: number }): void;
  /** Put her car on the start line, facing the way. */
  placeVehicle(v: Vehicle, x: number, y: number, z: number, yaw: number): void;
  /** Sounds: 'tick' for each count, 'go', 'check' for a checkpoint, 'win', 'fail'. */
  sound(name: 'tick' | 'go' | 'check' | 'win' | 'fail'): void;
  banner(title: string, sub: string, tone: 'gold' | 'silver' | 'bronze' | 'plain' | 'fail', ms?: number): void;
  countdown(text: string): void;
  toast(text: string, tone?: 'info' | 'good' | 'warn'): void;
  /** Where the golden chips are (a chip hunt uses their spots). */
  chipSpots?(): readonly ChipPoint[];
}

export type Phase = 'idle' | 'countdown' | 'running';

/** A challenge start as the maps draw it. */
export interface MapIcon {
  x: number;
  z: number;
  kind: ChallengeKind;
  medal: number;
}

const NO_ICONS: readonly MapIcon[] = Object.freeze([]);

/** What the HUD panel shows while a challenge is on. */
export interface ChallengePanel {
  title: string;
  main: string;
  sub: string;
  /** Medal targets with the one still in reach marked. */
  targets: { name: string; text: string; live: boolean }[];
  warn: string;
}

export interface ChallengeRow {
  id: string;
  kind: ChallengeKind;
  name: string;
  blurb: string;
  best: string;
  medal: number;
  targets: string;
  available: string;
}

const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _up = new Vector3(0, 1, 0);
const _c = new Color();
/** The helicopter or the plane. */
function isAircraft(v: Vehicle | null | undefined): v is Vehicle {
  return !!v && (v.spec.mode === 'heli' || v.spec.mode === 'plane');
}
export const KIND_COLOUR: Record<ChallengeKind, number> = {
  race: 0xffcf3a,
  run: 0xff6fae,
  smash: 0xf2932e,
  getaway: 0x4f8cff,
  jump: 0x5fe0c8,
  drift: 0xb07cff,
  air: 0xc6f25a,
  hunt: 0xf4f8ff,
  speed: 0x2fd4ff,
  wreck: 0xe23c3c,
  // police challenges share the getaway blue
  survive: 0x4f8cff,
  sky: 0xff7ae0,
  drop: 0xff5a1e,
};
const CHECK_COLOUR = 0xffe27a;
const FINISH_COLOUR = 0xffffff;

export class Challenges {
  readonly list: Challenge[];
  readonly markers: InstancedMesh;
  /** A flying course's next two rings, as solid hoops (drawn only while a course runs). */
  readonly hoops: InstancedMesh;
  /** Drop Zone's target, painted on the grass (drawn only while it runs). */
  readonly bullseye: Mesh;
  /** Drop Zone: she is out of the aircraft and on her way down, and has left the ground. */
  private jumped = false;
  private fell = false;
  phase: Phase = 'idle';
  active: Challenge | null = null;
  /** Seconds on the clock (game time). */
  t = 0;
  /** Countdown seconds left. */
  count = 0;
  /** Next checkpoint index. */
  cp = 0;
  /** Smash points, metres drifted or seconds of air. */
  points = 0;
  /** Big air: the hop under way, in seconds. */
  private hop = 0;
  /** Hunt: which beacons she has reached. */
  private got: boolean[] = [];
  /** Drift: seconds since the car last slid (the HUD lights up while it does). */
  private slideT = 9;
  /** Speed trap: passes made, whether she is in the camera's ring now, and the top speed in it (m/s). */
  private passes = 0;
  private inGate = false;
  private passTop = 0;
  /** Speed trap: seconds since the camera last flashed (the panel shows the speed). */
  private flashT = 9;
  private outT = 0;
  /** Seconds stood still in a start ring. */
  private stillT = 0;
  /** Rings she must leave before they can start again (she just finished there, or spawned in one). */
  private disarmed = new Set<string>();
  private lastTick = 0;
  prompt = '';
  /** Race countdown: the game holds her car still. */
  holding = false;
  /** Tests: drive races automatically along the line. */
  bot = false;
  private botIdx = 0;
  private time = 0;
  private dirty = true;
  private icons: MapIcon[] | null = null;

  constructor(private h: ChallengeHost) {
    this.list = resolveChallenges(h.world, h.chipSpots?.() ?? []);
    // every start, then two checkpoint slots: a ring and a beam each
    // start rings and beams, two checkpoints (four pieces), and a hunt's beacons
    this.markers = makeMarkers(this.list.length * 2 + 4 + 16);
    this.hoops = makeHoops();
    const drop = this.list.find((c) => c.kind === 'drop')?.checkpoints[0];
    this.bullseye = makeBullseye(h.world, drop?.x ?? 0, drop?.z ?? 0);
    h.events.on('smash', (e) => {
      if (this.phase === 'running' && this.active?.kind === 'smash' && e.byPlayer) this.points += smashPoints(e.kind);
    });
    h.events.on('stunt:land', (e) => {
      if (this.phase === 'running' && this.active?.kind === 'jump') this.finish(e.distance);
    });
    h.events.on('vehicle:reset', (e) => {
      if (this.phase !== 'running' || e.vehicleId !== this.h.hero().vehicle?.id) return;
      // a car fished out of the sea (or put back by hand) never lands, so
      // there is no stunt:land to finish on: the one run is spent
      if (this.active?.kind === 'jump') this.fail('Back on the road: one run only');
      // put back on its wheels mid-hop: that hop does not count
      this.hop = 0;
    });
    h.events.on('car:alight', (e) => {
      if (this.phase === 'running' && this.active?.kind === 'wreck' && e.byPlayer) {
        this.points++;
        this.h.sound('check');
      }
    });
    h.events.on('player:nicked', () => this.caught('Nicked'));
    h.events.on('player:knockedOut', () => this.caught('Knocked out'));
    this.layout();
  }

  /** Map and minimap icons. */
  mapMarkers(): readonly MapIcon[] {
    if (this.active) return NO_ICONS;
    // the minimap asks thirty times a second: build the list only when a medal changes
    this.icons ??= this.list.map((c) => ({ x: c.start.x, z: c.start.z, kind: c.kind, medal: this.h.save.challenges[c.id]?.medal ?? 0 }));
    return this.icons;
  }

  /** Where the minimap should point: the next checkpoint in a race, the launch in the stunt, the nearest beacon in a hunt. */
  get target(): { x: number; z: number } | null {
    if (this.phase !== 'running' || !this.active) return null;
    if (this.active.kind === 'hunt') return this.nearestBeacon();
    if (this.active.kind === 'speed') return this.active.checkpoints[0] ?? null;
    if (this.active.kind === 'sky') return this.active.checkpoints[this.cp] ?? null;
    if (this.active.kind === 'drop') return this.active.checkpoints[0] ?? null;
    if (!followsLine(this.active.kind)) return null;
    return this.active.checkpoints[this.cp] ?? null;
  }

  rows(): ChallengeRow[] {
    return this.list.map((c) => {
      const rec = this.h.save.challenges[c.id];
      const m = c.medals;
      const f = (v: number) => formatTarget(c.kind, v);
      const unit = c.kind === 'smash' ? ' points' : c.kind === 'air' ? ' of air' : c.kind === 'wreck' ? ' cars' : '';
      const targets = `Gold ${f(m[2])} · Silver ${f(m[1])} · Bronze ${f(m[0])}${unit}`;
      return {
        id: c.id,
        kind: c.kind,
        name: c.name,
        blurb: c.blurb,
        best: rec ? formatResult(c.kind, rec.best) : 'Not tried yet',
        medal: rec?.medal ?? 0,
        targets,
        available: this.blocker(c, false),
      };
    });
  }

  /** Why she cannot start this one right now, or ''. */
  private blocker(c: Challenge, here: boolean): string {
    if (needsPolice(c.kind) && !this.h.policeOn()) return 'Needs the police switched on (Paused, Police)';
    if (!here) return '';
    if (this.h.heat() > 0) return 'Lose the police first';
    const hero = this.h.hero();
    if (needsAircraft(c.kind)) return isAircraft(hero.state === 'driving' ? hero.vehicle : null) && !hero.vehicle!.wrecked ? '' : 'Needs an aircraft: the helicopter or the plane';
    if (c.kind === 'run' && hero.state === 'driving') return 'On foot only: get out first';
    if (needsWheels(c.kind) && (hero.state !== 'driving' || !hero.vehicle || hero.vehicle.wrecked)) return 'Needs wheels: bring any vehicle';
    if (hero.state === 'driving' && hero.vehicle?.craft) return 'Not in a boat or an aircraft';
    return '';
  }

  /**
   * Every physics step while she plays. The clock runs on simulated time, so
   * a stalled frame never costs her time the car did not drive, and slow
   * motion slows the clock with the world.
   */
  step(dt: number): void {
    const hero = this.h.hero();
    const v = hero.state === 'driving' ? hero.vehicle : null;
    const pos = v ? v.phys.pos : hero.pos;
    const speed = v ? v.phys.speed : Math.hypot(hero.vel.x, hero.vel.z);
    if (this.phase === 'idle') this.idle(dt, pos, speed);
    else if (this.phase === 'countdown') this.countdownStep(dt, pos);
    else this.running(dt, pos, v);
  }

  private idle(dt: number, pos: Vector3, speed: number): void {
    this.prompt = '';
    let inside: Challenge | null = null;
    for (const c of this.list) {
      const d = Math.hypot(pos.x - c.start.x, pos.z - c.start.z);
      if (d > START_R + 10) this.disarmed.delete(c.id);
      if (d < START_R && Math.abs(pos.y - c.start.y) < 5 && !this.disarmed.has(c.id)) inside = c;
    }
    if (!inside) {
      this.stillT = 0;
      return;
    }
    const why = this.blocker(inside, true);
    const rec = this.h.save.challenges[inside.id];
    const best = rec ? ` · Best ${formatResult(inside.kind, rec.best)}${rec.medal ? ` (${MEDAL_NAMES[rec.medal]})` : ''}` : '';
    if (why) {
      this.prompt = `<b>${inside.name}</b> · ${why}`;
      this.stillT = 0;
      return;
    }
    const onFoot = this.h.hero().state !== 'driving';
    const rule = onFoot ? STOP_FOOT : STOP_CAR;
    const verb = onFoot ? 'Stand still' : 'Stop';
    this.prompt = `<b>${inside.name}</b> · <span class="keys-only">${verb} here to start</span><span class="touch-only">${verb} to start</span>${best}`;
    this.stillT = speed < rule.speed ? this.stillT + dt : 0;
    if (this.stillT > rule.time) this.begin(inside);
  }

  /** Start the countdown (tests can skip straight to the clock). */
  begin(c: Challenge, skipCountdown = false): void {
    if (this.phase !== 'idle') this.finishQuietly();
    const hero = this.h.hero();
    this.active = c;
    this.phase = 'countdown';
    this.count = COUNTDOWN;
    this.lastTick = COUNTDOWN + 1;
    this.t = 0;
    this.cp = 0;
    this.points = 0;
    this.hop = 0;
    this.slideT = 9;
    this.passes = 0;
    this.inGate = false;
    this.passTop = 0;
    this.flashT = 9;
    this.got = c.checkpoints.map(() => false);
    this.outT = 0;
    this.stillT = 0;
    this.botIdx = 0;
    this.jumped = false;
    this.fell = false;
    this.prompt = '';
    this.dirty = true;
    if (c.night) this.h.setClock(NIGHT_TIME);
    if ((needsWheels(c.kind) || needsAircraft(c.kind)) && hero.vehicle && hero.state === 'driving') {
      this.h.placeVehicle(hero.vehicle, c.start.x, c.start.y, c.start.z, c.start.yaw);
      this.holding = true;
    }
    if (c.kind === 'smash') this.h.restoreProps(c.start.x, c.start.z, 110, hero.pos);
    if (skipCountdown) this.go();
  }

  private countdownStep(dt: number, pos: Vector3): void {
    const c = this.active!;
    this.count -= dt;
    const n = Math.ceil(this.count);
    if (n < this.lastTick && n > 0) {
      this.lastTick = n;
      this.h.countdown(String(n));
      this.h.sound('tick');
    }
    // wandered off, or left the car: call it off
    const hero = this.h.hero();
    const away = Math.hypot(pos.x - c.start.x, pos.z - c.start.z) > (needsWheels(c.kind) || hero.state === 'driving' ? CALL_OFF_CAR : CALL_OFF_FOOT);
    const noCar = (needsWheels(c.kind) || needsAircraft(c.kind)) && hero.state !== 'driving';
    const car = c.kind === 'run' && hero.state === 'driving';
    if (away || noCar || car) {
      this.h.toast('Start called off', 'warn');
      this.disarmed.add(c.id);
      this.finishQuietly();
      return;
    }
    if (this.count <= 0) this.go();
  }

  private go(): void {
    const c = this.active!;
    this.phase = 'running';
    this.holding = false;
    this.count = 0;
    this.t = 0;
    this.h.countdown('GO');
    this.h.sound('go');
    if (c.kind === 'getaway' || c.kind === 'survive') this.h.raiseHeat(c.heat);
    this.dirty = true;
    this.h.events.emit('challenge:start', { id: c.id });
  }

  private running(dt: number, pos: Vector3, vehicle: Vehicle | null): void {
    const c = this.active!;
    this.t += dt;
    if (c.kind === 'drop') return this.dropping(pos, vehicle);
    if (c.kind === 'sky') {
      // through each ring in turn, in the helicopter or the plane
      const ok = isAircraft(vehicle) && !vehicle!.wrecked;
      this.outT = ok ? 0 : this.outT + dt;
      if (this.outT > OUT_LIMIT) return this.fail(vehicle?.wrecked ? 'Your aircraft is wrecked' : 'You left your aircraft');
      const cp = c.checkpoints[this.cp];
      if (ok && cp && Math.hypot(pos.x - cp.x, pos.z - cp.z) < HOOP_R && Math.abs(pos.y - cp.y) < HOOP_R) {
        this.cp++;
        this.dirty = true;
        if (this.cp >= c.checkpoints.length) return this.finish(this.t);
        this.h.sound('check');
      }
      if (this.t > c.limit) return this.fail('Out of time');
      return;
    }
    // a boat or an aircraft counts for nothing: no checkpoints, slides, hops, flashes or beacons
    const craft = !!vehicle?.craft;
    const v = craft ? null : vehicle;
    if (craft && c.kind === 'survive') return this.fail('No boats or aircraft: stay on dry land');
    if (c.kind === 'race' || c.kind === 'run') {
      // checkpoints count on wheels in a race, on foot in a foot race
      const foot = c.kind === 'run';
      const ok = foot ? !v && !craft && this.h.hero().state !== 'entering' : !!v && !v.wrecked;
      this.outT = ok ? 0 : this.outT + dt;
      if (this.outT > OUT_LIMIT) return this.fail(foot ? 'No wheels in a foot race' : 'You left your ride');
      const cp = c.checkpoints[this.cp];
      if (ok && cp && Math.hypot(pos.x - cp.x, pos.z - cp.z) < CHECK_R && Math.abs(pos.y - cp.y) < 7) {
        this.cp++;
        this.dirty = true;
        if (this.cp >= c.checkpoints.length) return this.finish(this.t);
        this.h.sound('check');
      }
      if (this.t > c.limit) return this.fail('Out of time');
    } else if (c.kind === 'jump') {
      // the landing itself finishes it (stunt:land)
      this.outT = v && !v.wrecked ? 0 : this.outT + dt;
      if (this.outT > OUT_LIMIT) return this.fail('You left your ride');
      if (this.t > c.limit) return this.fail('No jump in time');
    } else if (c.kind === 'smash') {
      if (this.t >= c.limit) return this.finish(this.points);
    } else if (c.kind === 'hunt') {
      // any beacon, any order, however she gets there
      c.checkpoints.forEach((b, k) => {
        if (this.got[k] || craft) return;
        const far = c.chips
          ? Math.hypot(pos.x - b.x, pos.z - b.z) > CHIP_R || Math.abs(pos.y - b.y) > CHIP_UP
          : Math.hypot(pos.x - b.x, pos.z - b.z) > BEACON_R ||
            // climbing: from her own floor (her middle is 0.84 m up), not from a crate or a stack below or above
            (c.climb ? pos.y - b.y < -0.3 || pos.y - b.y > 2.4 : Math.abs(pos.y - b.y) > 5);
        if (far) return;
        this.got[k] = true;
        this.cp++;
        this.dirty = true;
        if (this.cp < c.checkpoints.length) this.h.sound('check');
      });
      if (this.cp >= c.checkpoints.length) return this.finish(this.t);
      if (this.t > c.limit) return this.fail('Out of time');
    } else if (c.kind === 'speed') {
      this.outT = v && !v.wrecked ? 0 : this.outT + dt;
      if (this.outT > OUT_LIMIT) return this.fail('You left your ride');
      this.flashT += dt;
      // a pass is the time spent inside the camera's ring, in a vehicle; its top speed counts
      const g = c.checkpoints[0]!;
      const inside = !!v && !v.wrecked && Math.hypot(pos.x - g.x, pos.z - g.z) < CHECK_R && Math.abs(pos.y - g.y) < 7;
      if (inside) {
        this.inGate = true;
        this.passTop = Math.max(this.passTop, v!.phys.speed);
      } else if (this.inGate) this.flash();
      if (this.passes >= SPEED_PASSES) return this.finish(this.points);
      if (this.t >= c.limit) {
        if (this.inGate) this.flash();
        return this.finish(this.points);
      }
    } else if (c.kind === 'wreck') {
      // cars set alight count as they catch (car:alight)
      if (this.t >= c.limit) return this.finish(this.points);
    } else if (c.kind === 'survive') {
      if (!this.h.policeOn()) return this.fail('The police were switched off');
      // the heat climbs on a timer, and comes straight back if she shakes them
      const want = Math.min(5, c.heat + Math.floor(this.t / HEAT_EVERY));
      if (this.h.heat() < want) this.h.raiseHeat(want);
      this.points = this.t;
      if (this.t >= c.limit) return this.finish(c.limit);
    } else if (c.kind === 'drift' || c.kind === 'air') {
      this.outT = v && !v.wrecked ? 0 : this.outT + dt;
      if (this.outT > OUT_LIMIT) return this.fail('You left your ride');
      if (v && !v.wrecked) {
        if (c.kind === 'drift') this.slide(v, dt);
        else this.air(v, dt);
      }
      if (this.t >= c.limit) return this.finish(this.points);
    } else {
      if (!this.h.policeOn()) return this.fail('The police were switched off');
      if (this.h.heat() === 0) return this.finish(this.t);
      if (this.t > c.limit) return this.fail('Out of time');
    }
  }

  /** Drop Zone: fly out, jump high, land under the parachute as near the middle as she can. */
  private dropping(pos: Vector3, vehicle: Vehicle | null): void {
    const c = this.active!;
    const hero = this.h.hero();
    const target = c.checkpoints[0]!;
    this.points = Math.hypot(pos.x - target.x, pos.z - target.z);
    if (this.t > c.limit) return this.fail('Out of time');
    if (hero.state === 'driving') {
      if (vehicle?.wrecked) return this.fail('Your aircraft is wrecked');
      return;
    }
    if (!this.jumped) {
      const ground = this.h.groundAt(pos.x, pos.z, pos.y) ?? this.h.world.heightAt(pos.x, pos.z);
      if (pos.y - ground < DROP_MIN) return this.fail(`Jump out in the air, at least ${DROP_MIN} m up`);
      this.jumped = true;
      this.dirty = true;
    }
    if (hero.state === 'tumble' || hero.state === 'getup') return this.fail('No parachute: press Jump as she falls');
    const sea = this.h.world.seaLevel;
    if (sea !== null && pos.y < sea + 1) return this.fail('Splashdown: in the sea');
    // landed: back on the ground after a real fall, the canopy packed away
    if (!hero.grounded) this.fell = true;
    else if (this.fell && hero.state === 'foot' && !hero.chute) this.finish(Math.round(this.points * 10) / 10);
  }

  /** Speed trap: she came out of the camera's ring, so that pass is done. */
  private flash(): void {
    const mph = Math.round(this.passTop * MPS_TO_MPH);
    this.inGate = false;
    this.passTop = 0;
    this.passes++;
    this.flashT = 0;
    const best = mph > this.points;
    this.points = Math.max(this.points, mph);
    this.dirty = true;
    this.h.sound('check');
    this.h.toast(`Flash! ${mph} mph${best && this.passes > 1 ? ', a new best' : ''}`, best ? 'good' : 'info');
  }

  /**
   * Nicked or knocked out. Holding out and wrecking end with what she got;
   * anything else fails (quietly: the game has its own banner for both).
   */
  private caught(reason: string): void {
    const c = this.active;
    if (this.phase === 'running' && c && (c.kind === 'survive' || c.kind === 'wreck')) {
      this.finish(c.kind === 'survive' ? this.t : this.points, true);
      return;
    }
    this.fail(reason, true);
  }

  /** The closest beacon she still needs. */
  private nearestBeacon(): { x: number; z: number } | null {
    const c = this.active;
    if (!c) return null;
    const hero = this.h.hero();
    const pos = hero.state === 'driving' && hero.vehicle ? hero.vehicle.phys.pos : hero.pos;
    let best: PathPoint | null = null;
    let bd = Infinity;
    c.checkpoints.forEach((b, k) => {
      const d = Math.hypot(pos.x - b.x, pos.z - b.z);
      if (!this.got[k] && d < bd) {
        bd = d;
        best = b;
      }
    });
    return best;
  }

  /** Drift: metres covered while sliding well off the way the car points. */
  private slide(v: Vehicle, dt: number): void {
    const p = v.phys;
    const vx = p.vel.x;
    const vz = p.vel.z;
    const sp = Math.hypot(vx, vz);
    this.slideT += dt;
    if (p.groundedCount < 2 || sp < DRIFT_SPEED) return;
    const f = Math.hypot(p.fwd.x, p.fwd.z) || 1;
    const along = (vx * p.fwd.x + vz * p.fwd.z) / (sp * f);
    const slip = Math.acos(Math.max(-1, Math.min(1, along)));
    // sideways, but not simply reversing
    if (slip < DRIFT_SLIP || slip > DRIFT_SLIP_MAX) return;
    this.points += sp * dt;
    this.slideT = 0;
  }

  /** Big air: whole hops with every wheel off the ground, counted on landing. */
  private air(v: Vehicle, dt: number): void {
    if (v.phys.groundedCount === 0) {
      this.hop += dt;
      return;
    }
    if (this.hop >= AIR_MIN && this.hop <= AIR_MAX) {
      this.points += this.hop;
      this.h.sound('check');
    }
    this.hop = 0;
  }

  /** `quiet`: a toast instead of the banner (the game is already showing NICKED or KNOCKED OUT). */
  private finish(value: number, quiet = false): void {
    const c = this.active!;
    const save = this.h.save;
    const rec = save.challenges[c.id];
    const medal = medalFor(c.kind, value, c.medals);
    const best = isBetter(c.kind, value, rec?.best);
    const pay = rewardFor(rec?.medal ?? 0, medal, c.rewards);
    save.challenges[c.id] = { best: best ? value : rec!.best, medal: Math.max(medal, rec?.medal ?? 0) };
    this.icons = null;
    save.stats.challengesDone++;
    const result = formatResult(c.kind, value);
    const bits = [result];
    if (best && rec) bits.push('New best');
    if (pay > 0) bits.push(`+$${pay}`);
    if (!medal) bits.push(this.nextTarget(c, value));
    const tone = medal === 3 ? 'gold' : medal === 2 ? 'silver' : medal === 1 ? 'bronze' : 'plain';
    if (quiet) this.h.toast(`${c.name}: ${medal ? MEDAL_NAMES[medal] : 'no medal'} · ${bits.join(' · ')}`, medal ? 'good' : 'info');
    else this.h.banner(medal ? MEDAL_NAMES[medal]!.toUpperCase() : 'FINISHED', bits.join(' · '), tone, 4200);
    this.h.sound(medal ? 'win' : 'check');
    if (pay > 0) this.h.addMoney(pay);
    this.h.events.emit('challenge:end', { id: c.id, finished: true, medal, value, best });
    this.disarmed.add(c.id);
    this.reset();
    this.h.writeSave();
  }

  private nextTarget(c: Challenge, value: number): string {
    const need = c.medals[0];
    if (c.kind === 'smash') return `Bronze needs ${need - Math.round(value)} more`;
    if (c.kind === 'air') return `Bronze needs ${need} s of air`;
    if (c.kind === 'wreck') return `Bronze needs ${need} cars`;
    return `Bronze needs ${formatTarget(c.kind, need)}`;
  }

  /** Failed (or given up). Nicked and knocked out already have their own banner. */
  fail(reason: string, quiet = false): void {
    const c = this.active;
    if (!c) return;
    if (quiet) this.h.toast(`${c.name} failed: ${reason.toLowerCase()}`, 'warn');
    else this.h.banner('FAILED', reason, 'fail', 2600);
    this.h.sound('fail');
    this.h.events.emit('challenge:end', { id: c.id, finished: false, medal: 0, value: this.t, best: false });
    this.disarmed.add(c.id);
    this.reset();
  }

  giveUp(): void {
    this.fail('You gave up');
  }

  private finishQuietly(): void {
    this.reset();
  }

  private reset(): void {
    this.phase = 'idle';
    this.active = null;
    this.holding = false;
    this.count = 0;
    this.outT = 0;
    this.stillT = 0;
    this.hop = 0;
    this.passes = 0;
    this.inGate = false;
    this.passTop = 0;
    this.jumped = false;
    this.dirty = true;
  }

  /** Rings round her at the start of a session wait until she leaves them. */
  disarmNear(x: number, z: number): void {
    for (const c of this.list) if (Math.hypot(x - c.start.x, z - c.start.z) < START_R + 10) this.disarmed.add(c.id);
  }

  panel(): ChallengePanel | null {
    const c = this.active;
    if (!c) return null;
    const m = c.medals;
    const lower = !higherIsBetter(c.kind);
    const value = lower && c.kind !== 'drop' ? this.t : this.points;
    const targets = (['Gold', 'Silver', 'Bronze'] as const).map((name, i) => {
      const v = m[2 - i]!;
      const text = formatTarget(c.kind, v);
      return { name, text, live: lower ? value <= v : value >= v };
    });
    // only the best medal still in reach is lit (smash: the next one to
    // reach; the stunt: all of them, it is one jump)
    if (c.kind === 'jump') targets.forEach((t) => (t.live = true));
    else if (lower) {
      const first = targets.findIndex((t) => t.live);
      targets.forEach((t, i) => (t.live = i === first));
    } else {
      const next = [...targets].reverse().find((t) => !t.live);
      targets.forEach((t) => (t.live = t === next));
    }
    let main = '';
    let sub = '';
    let warn = '';
    if (this.phase === 'countdown') {
      const timed = c.kind === 'smash' || c.kind === 'drift' || c.kind === 'air' || c.kind === 'speed' || c.kind === 'wreck' || c.kind === 'survive';
      main = timed ? `${c.limit} s` : c.kind === 'jump' || c.kind === 'drop' ? 'One jump' : formatTime(0);
      sub =
        c.kind === 'race' || c.kind === 'run'
          ? `${c.checkpoints.length} checkpoints · ${Math.round(c.length)} m`
          : c.kind === 'sky'
            ? `${c.checkpoints.length} rings · ${Math.round(c.length)} m`
          : c.kind === 'drop'
            ? `Target ${Math.round(c.length)} m away`
          : c.kind === 'hunt'
            ? `${c.checkpoints.length} ${c.chips ? 'chips' : 'beacons'}, any order`
          : c.kind === 'getaway'
            ? `Heat ${c.heat} incoming`
            : c.kind === 'jump'
              ? 'Hit the launch flat out'
              : c.kind === 'drift'
                ? 'Slide it'
                : c.kind === 'air'
                  ? 'Find the ramps'
                  : c.kind === 'speed'
                    ? 'Flash the camera flat out'
                    : c.kind === 'wreck'
                      ? 'Set cars alight'
                      : c.kind === 'survive'
                        ? `Heat ${c.heat}, and rising`
                        : 'Get ready';
      // how to back out, while there is still time
      sub += needsWheels(c.kind) || needsAircraft(c.kind) ? ' · get out to cancel' : ' · run off to cancel';
    } else if (c.kind === 'hunt') {
      main = formatTime(this.t);
      sub = `${this.cp} of ${c.checkpoints.length} ${c.chips ? 'chips' : 'beacons'}`;
    } else if (c.kind === 'drift') {
      main = `${Math.round(this.points)} m`;
      sub = `${Math.max(0, Math.ceil(c.limit - this.t))} s left`;
      if (this.slideT < 0.25) sub = `Sideways! · ${sub}`;
      if (this.outT > 0) warn = `Get back in a vehicle: ${Math.ceil(OUT_LIMIT - this.outT)}`;
    } else if (c.kind === 'air') {
      main = `${(this.points + (this.hop >= AIR_MIN && this.hop <= AIR_MAX ? this.hop : 0)).toFixed(1)} s`;
      sub = `${Math.max(0, Math.ceil(c.limit - this.t))} s left`;
      if (this.hop >= AIR_MIN) sub = `Airborne! · ${sub}`;
      if (this.outT > 0) warn = `Get back in a vehicle: ${Math.ceil(OUT_LIMIT - this.outT)}`;
    } else if (c.kind === 'jump') {
      main = 'One jump';
      sub = `${Math.max(0, Math.ceil(c.limit - this.t))} s to make it`;
      if (this.outT > 0) warn = `Get back in a vehicle: ${Math.ceil(OUT_LIMIT - this.outT)}`;
    } else if (c.kind === 'drop') {
      const hero = this.h.hero();
      main = `${Math.round(this.points)} m`;
      sub =
        hero.state === 'driving'
          ? `Fly over the target, jump out high · ${Math.max(0, Math.ceil(c.limit - this.t))} s`
          : hero.chute
            ? 'Steer for the middle'
            : 'Open the parachute!';
    } else if (c.kind === 'sky') {
      main = formatTime(this.t);
      sub = `Ring ${Math.min(this.cp + 1, c.checkpoints.length)} of ${c.checkpoints.length}`;
      if (this.outT > 0) warn = `Get back in your aircraft: ${Math.ceil(OUT_LIMIT - this.outT)}`;
    } else if (c.kind === 'race' || c.kind === 'run') {
      main = formatTime(this.t);
      sub = `Checkpoint ${Math.min(this.cp + 1, c.checkpoints.length)} of ${c.checkpoints.length}`;
      if (this.outT > 0)
        warn = c.kind === 'run' ? `On foot only: out of the car: ${Math.ceil(OUT_LIMIT - this.outT)}` : `Get back in a vehicle: ${Math.ceil(OUT_LIMIT - this.outT)}`;
    } else if (c.kind === 'smash') {
      main = `${this.points} pts`;
      sub = `${Math.max(0, Math.ceil(c.limit - this.t))} s left`;
    } else if (c.kind === 'speed') {
      main = this.points > 0 ? `${this.points} mph` : '- mph';
      sub = `Pass ${Math.min(this.passes + 1, SPEED_PASSES)} of ${SPEED_PASSES} · ${Math.max(0, Math.ceil(c.limit - this.t))} s left`;
      if (this.flashT < 1.5) sub = `Flash! · ${sub}`;
      if (this.outT > 0) warn = `Get back in a vehicle: ${Math.ceil(OUT_LIMIT - this.outT)}`;
    } else if (c.kind === 'wreck') {
      main = `${this.points} car${this.points === 1 ? '' : 's'}`;
      sub = `${Math.max(0, Math.ceil(c.limit - this.t))} s left`;
    } else if (c.kind === 'survive') {
      main = formatTime(this.t);
      const next = HEAT_EVERY - (this.t % HEAT_EVERY);
      const level = Math.min(5, c.heat + Math.floor(this.t / HEAT_EVERY));
      sub = level < 5 ? `Heat ${level} · up in ${Math.ceil(next)} s` : `Heat 5 · ${Math.max(0, Math.ceil(c.limit - this.t))} s to go`;
    } else {
      main = formatTime(this.t);
      sub = this.h.heat() > 0 ? 'Lose the police' : 'Clear';
    }
    return { title: c.name, main, sub, targets, warn };
  }

  // ---- 3D markers ---------------------------------------------------------------

  /** Lay the rings and beams out again (state changed). */
  private layout(): void {
    this.dirty = false;
    const mesh = this.markers;
    let i = 0;
    const room = mesh.instanceMatrix.count;
    const put = (x: number, y: number, z: number, r: number, h: number, colour: number, k = 1) => {
      if (i >= room) return;
      _p.set(x, y - 0.4, z);
      _s.set(r, h, r);
      _m.compose(_p, _q.identity(), _s);
      mesh.setMatrixAt(i, _m);
      mesh.setColorAt(i, _c.setHex(colour).multiplyScalar(k));
      i++;
    };
    // only the rings in use are drawn: they go first and the count stops there
    const police = this.h.policeOn();
    for (const c of this.list) {
      if (this.active || (needsPolice(c.kind) && !police)) continue;
      put(c.start.x, c.start.y, c.start.z, START_R, 2.2, KIND_COLOUR[c.kind]);
      put(c.start.x, c.start.y, c.start.z, 1.1, 70, KIND_COLOUR[c.kind], 0.8);
    }
    const c = this.active;
    for (let k = 0; k < 2; k++) {
      const cp = c && followsLine(c.kind) && this.phase !== 'idle' ? c.checkpoints[this.cp + k] : undefined;
      if (!cp) continue;
      const finish = this.cp + k === c!.checkpoints.length - 1;
      const colour = finish ? FINISH_COLOUR : CHECK_COLOUR;
      put(cp.x, cp.y, cp.z, CHECK_R, k === 0 ? 3 : 1.6, colour, k === 0 ? 1 : 0.45);
      if (k === 0) put(cp.x, cp.y, cp.z, 1.3, 60, colour, 0.9);
    }
    // a flying course: the next two rings stand across the way in, with a beam up to the next one
    let hoops = 0;
    if (c?.kind === 'sky' && this.phase !== 'idle') {
      const hoop = (x: number, y: number, z: number, yaw: number, colour: number, k: number) => {
        // the torus stands in the xy plane: turned to face the way in
        _q.setFromAxisAngle(_up, yaw);
        _p.set(x, y, z);
        _s.setScalar(HOOP_SIZE);
        _m.compose(_p, _q, _s);
        this.hoops.setMatrixAt(hoops, _m);
        this.hoops.setColorAt(hoops, _c.setHex(colour).multiplyScalar(k));
        hoops++;
      };
      for (let k = 0; k < 2; k++) {
        const j = this.cp + k;
        const cp = c.checkpoints[j];
        if (!cp) continue;
        const from = j > 0 ? c.checkpoints[j - 1]! : c.start;
        const yaw = Math.atan2(cp.x - from.x, cp.z - from.z);
        const colour = j === c.checkpoints.length - 1 ? FINISH_COLOUR : KIND_COLOUR.sky;
        hoop(cp.x, cp.y, cp.z, yaw, colour, k === 0 ? 1 : 0.45);
        if (k === 0) {
          const g = Math.max(-0.5, this.h.world.heightAt(cp.x, cp.z));
          if (cp.y - HOOP_SIZE > g + 2) put(cp.x, g + 0.4, cp.z, 0.8, cp.y - HOOP_SIZE - g, colour, 0.7);
        }
      }
    }
    // Drop Zone: the target and a beam to find it by
    const dropping = c?.kind === 'drop' && this.phase !== 'idle';
    this.bullseye.visible = dropping;
    if (dropping) {
      const g = c.checkpoints[0]!;
      put(g.x, g.y, g.z, 1.3, 90, KIND_COLOUR.drop, 0.9);
    }
    // a speed trap: the camera
    if (c?.kind === 'speed' && this.phase !== 'idle') {
      const g = c.checkpoints[0]!;
      put(g.x, g.y, g.z, CHECK_R, 3, KIND_COLOUR.speed);
      put(g.x, g.y, g.z, 1.3, 60, KIND_COLOUR.speed, 0.9);
    }
    // a hunt: every beacon still to reach, ring and beam
    if (c?.kind === 'hunt' && this.phase !== 'idle') {
      c.checkpoints.forEach((b, k) => {
        if (this.got[k]) return;
        // chips glow gold and their rings sit at the chip, even in mid-air
        if (c.chips) {
          put(b.x, b.y - 0.8, b.z, 1.6, 1.6, CHIP_COLOUR);
          put(b.x, b.y - 0.8, b.z, 0.6, 60, CHIP_COLOUR, 0.9);
        } else {
          put(b.x, b.y, b.z, BEACON_R, 2.4, KIND_COLOUR.hunt);
          put(b.x, b.y, b.z, 1.2, 60, KIND_COLOUR.hunt, 0.9);
        }
      });
    }
    mesh.count = i;
    mesh.visible = i > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.hoops.count = hoops;
    this.hoops.visible = hoops > 0;
    this.hoops.instanceMatrix.needsUpdate = true;
    if (this.hoops.instanceColor) this.hoops.instanceColor.needsUpdate = true;
  }

  /** Once per rendered frame: move the rings if anything changed, and pulse them. */
  animate(dt: number): void {
    this.time += dt;
    if (this.dirty) this.layout();
    const mat = this.markers.material as MeshBasicMaterial;
    mat.opacity = 0.55 + Math.sin(this.time * 3.2) * 0.12;
  }

  /** Police switched on or off: getaway rings appear or go. */
  refresh(): void {
    this.dirty = true;
  }

  // ---- test driver ----------------------------------------------------------------

  /** Steer along the race line (soak and calibration tests only). */
  drive(v: Vehicle): void {
    const c = this.active;
    const p = v.phys.input;
    if (!c || !needsWheels(c.kind) || !c.path.length || this.phase !== 'running') return;
    const path = c.path;
    const pos = v.phys.pos;
    let best = this.botIdx;
    let bd = Infinity;
    for (let i = this.botIdx; i < Math.min(path.length, this.botIdx + 40); i++) {
      const d = (path[i]!.x - pos.x) ** 2 + (path[i]!.z - pos.z) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    this.botIdx = best;
    const sp = v.phys.speed;
    if (best >= path.length - 3) {
      // off the end of the line (the stunt's launch): straight on, flat out
      p.steer = 0;
      p.throttle = 1;
      p.brake = 0;
      p.handbrake = false;
      p.boost = true;
      return;
    }
    const ahead = Math.min(path.length - 1, best + Math.round((5 + sp * 0.45) / 2));
    const tgt = path[ahead]!;
    const heading = Math.atan2(v.phys.fwd.x, v.phys.fwd.z);
    const want = Math.atan2(tgt.x - pos.x, tgt.z - pos.z);
    const diff = Math.atan2(Math.sin(want - heading), Math.cos(want - heading));
    // the sharpest bend within braking distance sets the speed
    const dir = (i: number) => {
      const a = path[Math.min(path.length - 2, i)]!;
      const b = path[Math.min(path.length - 1, i + 3)]!;
      return Math.atan2(b.x - a.x, b.z - a.z);
    };
    const h0 = dir(best);
    let bend = 0;
    const reach = Math.round((24 + sp * 1.7) / 2);
    for (let j = 3; j <= reach; j += 3) {
      const d = dir(best + j) - h0;
      bend = Math.max(bend, Math.abs(Math.atan2(Math.sin(d), Math.cos(d))));
    }
    const limit = Math.max(9, 42 - bend * 34);
    p.steer = Math.max(-1, Math.min(1, -diff * 2.2));
    p.throttle = sp < limit ? 1 : 0;
    p.brake = sp > limit + 4 ? 1 : 0;
    p.handbrake = false;
    p.boost = sp < limit - 6 && Math.abs(diff) < 0.15;
  }
}

/** The flying course's rings: two glowing hoops, one draw call. */
function makeHoops(): InstancedMesh {
  const geo = new TorusGeometry(1, 0.075, 8, 48);
  const mat = new MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false, fog: false });
  const mesh = new InstancedMesh(geo, mat, 2);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.name = 'challenge-hoops';
  for (let i = 0; i < 2; i++) {
    mesh.setColorAt(i, _c.setHex(0xffffff));
    mesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
  }
  mesh.count = 0;
  mesh.visible = false;
  return mesh;
}

/**
 * Drop Zone's target: gold, cream and bronze bands out to the medal distances
 * (3, 10 and 25 m), with dark rings between, draped over the grass.
 */
function makeBullseye(world: WorldLike, x: number, z: number): Mesh {
  const bands: [number, number, number][] = [
    [0, 2.8, 0xffc23a],
    [2.8, 3.25, 0x2a2d33],
    [3.25, 9.75, 0xf6f1e8],
    [9.75, 10.25, 0x2a2d33],
    [10.25, 24.6, 0xd9894a],
    [24.6, 25.3, 0x2a2d33],
  ];
  const seg = 64;
  const pos: number[] = [];
  const col: number[] = [];
  const vert = (r: number, a: number, colour: Color) => {
    const px = x + Math.cos(a) * r;
    const pz = z + Math.sin(a) * r;
    pos.push(px, world.heightAt(px, pz) + 0.22, pz);
    col.push(colour.r, colour.g, colour.b);
  };
  const colour = new Color();
  for (const [r0, r1, hex] of bands) {
    colour.setHex(hex);
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2;
      const a1 = ((k + 1) / seg) * Math.PI * 2;
      // two triangles, wound to face up
      vert(r0, a0, colour);
      vert(r1, a1, colour);
      vert(r1, a0, colour);
      if (r0 > 0) {
        vert(r0, a0, colour);
        vert(r0, a1, colour);
        vert(r1, a1, colour);
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  geo.computeBoundingSphere();
  const mat = new MeshBasicMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const mesh = new Mesh(geo, mat);
  mesh.name = 'drop-target';
  mesh.visible = false;
  return mesh;
}

/** One draw call for every ring and beam: open cylinders that fade upwards. */
export function makeMarkers(count: number): InstancedMesh {
  const geo = new CylinderGeometry(1, 1, 1, 24, 1, true);
  geo.translate(0, 0.5, 0);
  const pos = geo.getAttribute('position');
  const col = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const top = pos.getY(i) > 0.5;
    col.set([1, 1, 1, top ? 0 : 1], i * 4);
  }
  geo.setAttribute('color', new BufferAttribute(col, 4));
  const mat = new MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
    side: DoubleSide,
    fog: false,
  });
  const mesh = new InstancedMesh(geo, mat, count);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.name = 'challenge-markers';
  // colours exist from the start, so the shader is the same at boot as later
  for (let i = 0; i < count; i++) {
    mesh.setColorAt(i, _c.setHex(0xffffff));
    mesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
  }
  return mesh;
}
