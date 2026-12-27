// Every handling and gameplay number lives here. Units: metres, seconds,
// kilograms, radians unless a name says degrees.

import { PALETTE } from './palette';

export const SIM = {
  hz: 60,
  /** Longest frame we will simulate in one go; anything longer is dropped (background tabs). */
  maxFrame: 0.1,
  maxStepsPerFrame: 6,
  gravity: 16,
  slowMoScale: 0.3,
} as const;

export type VehicleKind =
  | 'pip'
  | 'brannigan'
  | 'swift'
  | 'loaf'
  | 'wasp'
  | 'drizzle'
  | 'warden'
  | 'police'
  | 'skipjack'
  | 'kestrel'
  | 'puffin';

export interface VehicleSpec {
  kind: VehicleKind;
  name: string;
  /** Wheels (a car), a hull (a boat), a rotor (a helicopter) or wings (a plane); cars when left out. */
  mode?: 'car' | 'boat' | 'heli' | 'plane';
  /** kg */
  mass: number;
  /** Lower body collider half extents (x = half width, y = half height, z = half length). */
  body: [number, number, number];
  /** Body collider centre height above the body origin. */
  bodyY: number;
  /** Cabin collider half extents and centre (x, y, z offset). Zero size means none. */
  cabin: [number, number, number];
  cabinOffset: [number, number, number];
  /** Centre of mass height in body space (low = stable). */
  comY: number;
  /** Multipliers on box inertia: pitch, yaw, roll axes in body space (x, y, z). */
  inertiaScale: [number, number, number];
  wheelRadius: number;
  wheelWidth: number;
  /** Axle positions along z (front, rear). */
  axleFront: number;
  axleRear: number;
  /** Half distance between left and right wheels. */
  halfTrack: number;
  /** Suspension attach height in body space. */
  attachY: number;
  restLength: number;
  springHz: number;
  dampingRatio: number;
  antiRoll: number;
  /** Standing-start acceleration, m/s^2. */
  accel: number;
  topSpeed: number;
  reverseTop: number;
  brakeDecel: number;
  drive: 'front' | 'rear' | 'all';
  steerLowDeg: number;
  steerHighDeg: number;
  steerRateDeg: number;
  gripFront: number;
  gripRear: number;
  slideGripRear: number;
  handbrakeGripRear: number;
  /** Rear lateral speed that tips the car into a slide. */
  slideEnter: number;
  slideExit: number;
  driftYawAssist: number;
  boostAccel: number;
  downforce: number;
  twoWheeler: boolean;
  /** Driver seat in body space (right-hand drive: negative x is the right side). */
  seat: [number, number, number];
  color: number;
  horn: [number, number];
  /** Engine voice: base pitch and timbre. */
  engineHz: number;
  engineGrit: number;
}

const base: Omit<VehicleSpec, 'kind' | 'name'> = {
  mass: 1200,
  body: [0.9, 0.36, 2.1],
  bodyY: 0.05,
  cabin: [0.78, 0.3, 1.1],
  cabinOffset: [0, 0.68, -0.2],
  comY: -0.35,
  inertiaScale: [1.6, 1.0, 1.9],
  wheelRadius: 0.34,
  wheelWidth: 0.26,
  axleFront: 1.35,
  axleRear: -1.3,
  halfTrack: 0.8,
  attachY: -0.05,
  restLength: 0.42,
  springHz: 1.7,
  dampingRatio: 0.45,
  antiRoll: 0.55,
  accel: 8,
  topSpeed: 38,
  reverseTop: 11,
  brakeDecel: 16,
  drive: 'rear',
  steerLowDeg: 36,
  steerHighDeg: 7,
  steerRateDeg: 220,
  gripFront: 1.3,
  gripRear: 1.42,
  slideGripRear: 0.78,
  handbrakeGripRear: 0.32,
  slideEnter: 4.2,
  slideExit: 1.4,
  driftYawAssist: 1.6,
  boostAccel: 9,
  downforce: 0.25,
  twoWheeler: false,
  seat: [-0.35, 0.25, -0.15],
  color: PALETTE.marmalade,
  horn: [392, 494],
  engineHz: 38,
  engineGrit: 0.4,
};

export const VEHICLES: Record<VehicleKind, VehicleSpec> = {
  pip: {
    ...base,
    kind: 'pip',
    name: 'Pip',
    mass: 850,
    body: [0.78, 0.34, 1.7],
    cabin: [0.7, 0.32, 0.95],
    cabinOffset: [0, 0.66, -0.25],
    wheelRadius: 0.3,
    wheelWidth: 0.22,
    axleFront: 1.1,
    axleRear: -1.08,
    halfTrack: 0.68,
    restLength: 0.38,
    springHz: 1.9,
    accel: 7.5,
    topSpeed: 31,
    drive: 'front',
    steerLowDeg: 40,
    steerHighDeg: 9,
    gripFront: 1.32,
    gripRear: 1.45,
    slideGripRear: 0.8,
    seat: [-0.3, 0.22, -0.2],
    color: PALETTE.seaGlass,
    horn: [523, 659],
    engineHz: 52,
    engineGrit: 0.25,
  },
  brannigan: {
    ...base,
    kind: 'brannigan',
    name: 'Brannigan',
    mass: 1700,
    body: [0.98, 0.38, 2.5],
    cabin: [0.84, 0.3, 1.2],
    cabinOffset: [0, 0.7, -0.25],
    wheelRadius: 0.37,
    axleFront: 1.6,
    axleRear: -1.55,
    halfTrack: 0.86,
    restLength: 0.48,
    springHz: 1.25,
    dampingRatio: 0.32,
    antiRoll: 0.45,
    accel: 6.6,
    topSpeed: 37,
    steerLowDeg: 33,
    steerHighDeg: 6,
    steerRateDeg: 170,
    gripFront: 1.22,
    gripRear: 1.3,
    slideGripRear: 0.7,
    slideEnter: 3.6,
    driftYawAssist: 2.0,
    seat: [-0.4, 0.25, -0.2],
    color: PALETTE.postbox,
    horn: [262, 311],
    engineHz: 30,
    engineGrit: 0.7,
  },
  swift: {
    ...base,
    kind: 'swift',
    name: 'Swift Nine',
    mass: 1250,
    body: [0.94, 0.3, 2.15],
    bodyY: 0.0,
    cabin: [0.74, 0.24, 0.95],
    cabinOffset: [0, 0.52, -0.35],
    comY: -0.38,
    wheelRadius: 0.35,
    wheelWidth: 0.3,
    axleFront: 1.38,
    axleRear: -1.32,
    halfTrack: 0.84,
    restLength: 0.36,
    springHz: 2.1,
    dampingRatio: 0.5,
    antiRoll: 0.7,
    accel: 7.8,
    topSpeed: 47,
    steerLowDeg: 35,
    steerHighDeg: 6.5,
    steerRateDeg: 260,
    gripFront: 1.45,
    gripRear: 1.58,
    slideGripRear: 0.85,
    seat: [-0.36, 0.12, -0.3],
    color: PALETTE.ink,
    horn: [440, 554],
    engineHz: 44,
    engineGrit: 0.55,
  },
  loaf: {
    ...base,
    kind: 'loaf',
    name: 'Loaf',
    mass: 1900,
    body: [1.0, 0.5, 2.4],
    bodyY: 0.2,
    cabin: [0.96, 0.55, 1.75],
    cabinOffset: [0, 1.15, -0.45],
    comY: -0.45,
    inertiaScale: [1.8, 1.0, 2.4],
    wheelRadius: 0.38,
    axleFront: 1.6,
    axleRear: -1.5,
    halfTrack: 0.88,
    restLength: 0.45,
    springHz: 1.5,
    antiRoll: 0.9,
    accel: 5.8,
    topSpeed: 30,
    steerLowDeg: 34,
    steerHighDeg: 7,
    steerRateDeg: 180,
    gripFront: 1.25,
    gripRear: 1.38,
    seat: [-0.45, 0.55, 1.2],
    color: PALETTE.cream,
    horn: [330, 392],
    engineHz: 33,
    engineGrit: 0.6,
  },
  wasp: {
    ...base,
    kind: 'wasp',
    name: 'Wasp',
    mass: 260,
    body: [0.3, 0.3, 0.85],
    bodyY: 0.1,
    cabin: [0, 0, 0],
    cabinOffset: [0, 0, 0],
    comY: -0.25,
    inertiaScale: [1.6, 1.0, 6.0],
    wheelRadius: 0.27,
    wheelWidth: 0.14,
    axleFront: 0.62,
    axleRear: -0.58,
    halfTrack: 0.22,
    restLength: 0.34,
    springHz: 2.0,
    antiRoll: 1.6,
    accel: 8.5,
    topSpeed: 27,
    reverseTop: 4,
    steerLowDeg: 42,
    steerHighDeg: 10,
    steerRateDeg: 300,
    gripFront: 1.4,
    gripRear: 1.5,
    slideGripRear: 0.95,
    handbrakeGripRear: 0.45,
    driftYawAssist: 1.0,
    boostAccel: 6,
    twoWheeler: true,
    seat: [0, 0.32, -0.15],
    color: PALETTE.marmalade,
    horn: [740, 880],
    engineHz: 70,
    engineGrit: 0.2,
  },
  drizzle: {
    ...base,
    kind: 'drizzle',
    name: 'Mr Drizzle',
    mass: 2100,
    body: [1.04, 0.55, 2.6],
    bodyY: 0.25,
    cabin: [1.0, 0.7, 1.9],
    cabinOffset: [0, 1.35, -0.4],
    comY: -0.5,
    inertiaScale: [1.8, 1.0, 2.6],
    wheelRadius: 0.38,
    axleFront: 1.75,
    axleRear: -1.6,
    halfTrack: 0.9,
    restLength: 0.45,
    springHz: 1.4,
    antiRoll: 1.0,
    accel: 5.0,
    topSpeed: 26,
    steerLowDeg: 33,
    steerHighDeg: 7,
    steerRateDeg: 170,
    gripFront: 1.2,
    gripRear: 1.32,
    seat: [-0.48, 0.6, 1.35],
    color: 0xf7d9e3,
    horn: [587, 740],
    engineHz: 31,
    engineGrit: 0.5,
  },
  warden: {
    ...base,
    kind: 'warden',
    name: 'Police Van',
    mass: 1800,
    body: [1.0, 0.48, 2.35],
    bodyY: 0.18,
    cabin: [0.94, 0.5, 1.5],
    cabinOffset: [0, 1.05, -0.35],
    comY: -0.5,
    inertiaScale: [1.8, 1.0, 2.4],
    wheelRadius: 0.37,
    axleFront: 1.55,
    axleRear: -1.45,
    halfTrack: 0.88,
    restLength: 0.44,
    springHz: 1.7,
    antiRoll: 1.0,
    accel: 8.2,
    topSpeed: 38,
    steerLowDeg: 36,
    steerHighDeg: 8,
    gripFront: 1.45,
    gripRear: 1.55,
    seat: [-0.45, 0.5, 1.0],
    color: PALETTE.wardenVan,
    horn: [349, 466],
    engineHz: 34,
    engineGrit: 0.5,
  },
  police: {
    ...base,
    kind: 'police',
    name: 'Patrol Car',
    mass: 1550,
    body: [0.96, 0.37, 2.4],
    cabin: [0.82, 0.3, 1.15],
    cabinOffset: [0, 0.68, -0.2],
    wheelRadius: 0.36,
    axleFront: 1.55,
    axleRear: -1.5,
    halfTrack: 0.86,
    restLength: 0.42,
    springHz: 1.8,
    dampingRatio: 0.45,
    antiRoll: 0.7,
    accel: 8.6,
    topSpeed: 44,
    steerLowDeg: 34,
    steerHighDeg: 6.5,
    steerRateDeg: 230,
    gripFront: 1.5,
    gripRear: 1.62,
    seat: [-0.4, 0.22, -0.2],
    color: 0xf4f4f0,
    horn: [415, 523],
    engineHz: 40,
    engineGrit: 0.45,
  },
  // A speedboat: floats, carves and leans into turns (src/vehicles/craft.ts).
  skipjack: {
    ...base,
    kind: 'skipjack',
    name: 'Skipjack',
    mode: 'boat',
    mass: 900,
    body: [1.05, 0.42, 2.7],
    bodyY: 0,
    cabin: [0.8, 0.22, 0.35],
    cabinOffset: [0, 0.55, 0.55],
    comY: -0.3,
    accel: 7.5,
    topSpeed: 27,
    reverseTop: 5,
    brakeDecel: 6,
    boostAccel: 7,
    seat: [-0.3, 0.2, -0.6],
    color: 0xf4f4f0,
    horn: [196, 247],
    engineHz: 30,
    engineGrit: 0.65,
  },
  // A small helicopter: holds its height, climbs on Space and sinks on Shift.
  kestrel: {
    ...base,
    kind: 'kestrel',
    name: 'Kestrel',
    mode: 'heli',
    mass: 1300,
    body: [0.95, 0.8, 1.7],
    bodyY: 0,
    cabin: [0.22, 0.22, 1.7],
    cabinOffset: [0, 0.25, -3.1],
    comY: -0.2,
    accel: 0,
    topSpeed: 30,
    seat: [-0.35, 0.05, 0.4],
    color: 0xe8b23a,
    horn: [523, 659],
    engineHz: 22,
    engineGrit: 0.8,
  },
  // A light plane: rolls on W, lifts off on Space once it is fast enough, banks to turn.
  // The body box reaches down to its wheels; the "cabin" collider is the wings.
  puffin: {
    ...base,
    kind: 'puffin',
    name: 'Puffin',
    mode: 'plane',
    mass: 1100,
    body: [0.7, 0.85, 3.4],
    bodyY: 0,
    cabin: [5.2, 0.1, 0.85],
    cabinOffset: [0, -0.15, 0.6],
    comY: -0.2,
    accel: 0,
    topSpeed: 62,
    seat: [0, 0.3, 0.75],
    color: 0xd8412f,
    horn: [440, 554],
    engineHz: 27,
    engineGrit: 0.7,
  },
};

export const DRIVING = {
  /** Fraction of the lateral velocity each wheel tries to cancel per step. */
  lateralStiffness: 0.85,
  /** Height above the contact patch (fraction of the way to the centre of mass) where tyre forces act. Lower = less body roll. */
  tyreForceLift: 0.82,
  rollingResistance: 0.35,
  engineBrake: 1.6,
  /** Air levelling torque strength and damping. */
  airLevel: 5.5,
  airDamp: 2.4,
  airSteer: 1.4,
  /** Yaw damping applied at speed while not sliding, keeps high-speed driving calm. */
  yawCalm: 1.2,
  /** Drift assist yaw target is capped at this lateral acceleration divided by speed. */
  driftLateral: 16,
  /** While sliding, horizontal velocity swings toward the heading at this rate (rad/s), keeping its speed. */
  driftCarry: 1.5,
  /** Fraction of rear sideways grip used while sliding (the carry does the turning instead). */
  slideLateralScale: 0.55,
  /** Upside-down time before the car rights itself. */
  autoRightDelay: 1.2,
  boostSeconds: 3,
  boostRechargePerSecond: 0.3,
  /** Speed above which exiting turns into a dive roll. */
  diveExitSpeed: 6,
  /** Speed below which the car is treated as parked. */
  parkedSpeed: 1.2,
  /** Seconds sunk in deep water before a car is rescued. */
  sinkRescue: 2.5,
} as const;

export const HERO = {
  radius: 0.32,
  halfHeight: 0.52,
  runSpeed: 7.2,
  sprintSpeed: 11.5,
  walkSpeed: 2.6,
  /** Seconds down on one knee petting a cat or a dog. */
  petTime: 1.8,
  groundAccel: 70,
  groundDecel: 55,
  airAccel: 28,
  gravity: 30,
  jumpSpeed: 10.5,
  jumpCut: 0.5,
  coyoteTime: 0.14,
  jumpBuffer: 0.14,
  maxFall: 45,
  turnRate: 14,
  stepHeight: 0.45,
  maxSlopeDeg: 52,
  enterRange: 3.6,
  rollSpeed: 9,
  rollTime: 0.55,
  /** Landing speed that triggers a tumble. */
  hardLanding: 26,
  /** Relative vehicle speed that knocks her over. */
  knockSpeed: 5,
  tumbleMinTime: 1.0,
  getUpTime: 1.1,
  swimSpeed: 3.6,
  swimSprint: 5.5,
  shoveRange: 2.0,
  shoveImpulse: 520,
  climbMaxHeight: 1.9,
  climbTime: 0.42,
  /** Height above the ground (or sea) she must be falling from to open the parachute. */
  chuteMinHeight: 9,
  /** Gliding under the canopy: forward speed and sink rate, m/s. */
  chuteSpeed: 10,
  chuteSink: 4.2,
  /** Holding Jump flares it: slower and softer, for landing on a spot. */
  chuteFlareSpeed: 4.5,
  chuteFlareSink: 2.4,
  /** Turn rate towards the stick, rad/s. */
  chuteTurn: 1.5,
  /** Out of an aircraft above this height she drops clear instead of diving and rolling. */
  bailHeight: 5,
} as const;

export const CAMERA = {
  fov: 60,
  fovSpeedBonus: 16,
  fovBoostBonus: 7,
  near: 0.1,
  far: 1400,
  car: {
    distance: 7.2,
    distancePerSpeed: 0.06,
    height: 2.5,
    lookAhead: 2.2,
    lookHeight: 1.1,
    yawFollow: 4.2,
    velocityBlend: 0.35,
    heightFollow: 5,
  },
  foot: {
    distance: 5.4,
    height: 1.7,
    lookHeight: 1.35,
    autoFollowDelay: 1.4,
    autoFollowRate: 1.6,
    pitch: 0.22,
  },
  collisionPadding: 0.35,
  shakeDecay: 1.6,
  mouseSensitivity: 0.0042,
} as const;

export const WORLD = {
  /** Seconds for a full day. */
  dayLength: 480,
  /** Time of day at start, 0..1 (0.0 midnight, 0.5 noon). Golden hour. */
  startTime: 0.72,
  timeSkip: 0.0625,
  seaLevel: 0,
  /** Below this the hero swims. */
  swimDepth: 0.9,
} as const;
