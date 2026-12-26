// Code-built vehicle models: chunky, bevelled, toy-like. Each model is one
// merged geometry; wheels are a shared geometry posed per wheel.

import type { BufferGeometry } from 'three';
import { PALETTE } from '../config/palette';
import type { VehicleKind, VehicleSpec } from '../config/tuning';
import { Color } from 'three';
import { GeoBuilder, SURFACES, type Surface } from '../world/geo';

const GLASS = 0x2a3d5e;
const TRIM = 0x2b2f3a;
const CHROME = 0xd9d4c8;
const HEAD = 0xfff2c4;
const TAIL = 0xd8412f;

export interface VehicleModel {
  body: BufferGeometry;
}

interface Scheme {
  body: number;
  roof: number;
  stripe?: number;
}

function schemeFor(kind: VehicleKind, color: number): Scheme {
  switch (kind) {
    case 'pip':
      return { body: color, roof: PALETTE.cream };
    case 'brannigan':
      return { body: color, roof: color, stripe: PALETTE.cream };
    case 'swift':
      return { body: color, roof: color, stripe: PALETTE.marmalade };
    case 'loaf':
      return { body: color, roof: color, stripe: PALETTE.marmalade };
    case 'wasp':
      return { body: color, roof: PALETTE.cream };
    case 'drizzle':
      return { body: color, roof: PALETTE.cream, stripe: PALETTE.seaGlass };
    case 'warden':
      return { body: color, roof: color, stripe: PALETTE.seaGlass };
    case 'police':
      return { body: color, roof: color };
    case 'skipjack':
      return { body: color, roof: 0xb98a5e, stripe: PALETTE.marmalade };
    case 'kestrel':
      return { body: color, roof: color, stripe: PALETTE.ink };
    case 'puffin':
      return { body: color, roof: PALETTE.cream, stripe: PALETTE.cream };
  }
}

const PLASTIC: Surface = { ...SURFACES.plain, rough: 0.55, metal: 0 };
const PLATE: Surface = { ...SURFACES.plain, rough: 0.4, metal: 0.1 };

/**
 * Paint everything glossy, then give glass, trim, chrome, lamps and tyres
 * their own finish by matching the colours they were built with.
 */
function finish(g: GeoBuilder): BufferGeometry {
  const lin = (hex: number) => new Color(hex);
  const table: [Color, Surface][] = [
    [lin(GLASS), SURFACES.glass],
    [lin(TRIM), PLASTIC],
    [lin(CHROME), SURFACES.chrome],
    [lin(HEAD), SURFACES.lamp],
    [lin(TAIL), SURFACES.lamp],
    [lin(0x24262e), SURFACES.rubber],
    [lin(PALETTE.cream), PLATE],
  ];
  const n = g.vertexCount;
  for (let i = 0; i < n; i++) {
    const r = g.col[i * 3]!;
    const gg = g.col[i * 3 + 1]!;
    const b = g.col[i * 3 + 2]!;
    for (const [c, surf] of table) {
      if (Math.abs(c.r - r) + Math.abs(c.g - gg) + Math.abs(c.b - b) < 0.004) {
        g.surf[i * 3] = surf.layer;
        g.surf[i * 3 + 1] = surf.rough;
        g.surf[i * 3 + 2] = surf.metal;
        break;
      }
    }
  }
  return g.build();
}

/** Build the body geometry for a vehicle in a given paint colour. */
export function buildVehicleBody(spec: VehicleSpec, color = spec.color): BufferGeometry {
  const g = new GeoBuilder().setSurface(SURFACES.carPaint);
  const sc = schemeFor(spec.kind, color);
  const [hx, hy, hz] = spec.body;
  const by = spec.bodyY;
  if (spec.kind === 'wasp') return buildScooter(spec, sc);
  if (spec.mode === 'boat') return buildBoat(spec, sc);
  if (spec.mode === 'heli') return buildHeli(spec, sc);
  if (spec.mode === 'plane') return buildPlane(spec, sc);

  // Lower body
  g.box(0, by, 0, hx * 2, hy * 2, hz * 2, sc.body, { bevel: 0.14 });
  // Wheel-arch shadows: dark strips under the body sides
  g.box(0, by - hy + 0.06, 0, hx * 2 - 0.08, 0.12, hz * 2 - 0.1, TRIM);
  // Bumpers
  const bumperC = spec.kind === 'brannigan' ? CHROME : TRIM;
  g.box(0, by - hy * 0.45, hz + 0.03, hx * 2 - 0.1, 0.2, 0.16, bumperC, { bevel: 0.05 });
  g.box(0, by - hy * 0.45, -hz - 0.03, hx * 2 - 0.1, 0.2, 0.16, bumperC, { bevel: 0.05 });
  // Lights
  const ly = by + hy * 0.25;
  g.box(hx * 0.62, ly, hz + 0.01, 0.32, 0.16, 0.06, HEAD, { glow: 1 });
  g.box(-hx * 0.62, ly, hz + 0.01, 0.32, 0.16, 0.06, HEAD, { glow: 1 });
  g.box(hx * 0.66, ly, -hz - 0.01, 0.28, 0.14, 0.06, TAIL, { glow: 0.8 });
  g.box(-hx * 0.66, ly, -hz - 0.01, 0.28, 0.14, 0.06, TAIL, { glow: 0.8 });
  // Number plates
  g.box(0, by - hy * 0.1, hz + 0.02, 0.5, 0.13, 0.04, PALETTE.cream);
  g.box(0, by - hy * 0.1, -hz - 0.02, 0.5, 0.13, 0.04, 0xf4d68a);

  // Stripe along the sides
  if (sc.stripe !== undefined) {
    const sy = spec.kind === 'swift' ? by + hy * 0.95 : by + hy * 0.1;
    if (spec.kind === 'swift') {
      // racing stripe over the bonnet, cabin and boot
      g.box(0, by + hy + 0.005, 0, 0.42, 0.02, hz * 2 - 0.2, sc.stripe);
    } else {
      g.box(hx + 0.005, sy, 0, 0.02, 0.16, hz * 2 - 0.3, sc.stripe);
      g.box(-hx - 0.005, sy, 0, 0.02, 0.16, hz * 2 - 0.3, sc.stripe);
    }
  }

  // Cabin
  const [cx, cy, cz] = spec.cabin;
  const [ox, oy, oz] = spec.cabinOffset;
  const van = spec.kind === 'loaf' || spec.kind === 'drizzle' || spec.kind === 'warden';
  if (van) {
    // Tall box body; windscreen and side windows inset as glass panels.
    g.box(ox, oy, oz, cx * 2, cy * 2, cz * 2, sc.body, { bevel: spec.kind === 'loaf' ? 0.32 : 0.16, topColor: sc.roof });
    const front = oz + cz;
    // windscreen
    g.box(ox, oy + cy * 0.3, front + 0.01, cx * 1.7, cy * 0.75, 0.05, GLASS, { glow: 0 });
    // cab side windows
    g.box(cx + 0.01, oy + cy * 0.3, front - 0.45, 0.04, cy * 0.7, 0.62, GLASS);
    g.box(-cx - 0.01, oy + cy * 0.3, front - 0.45, 0.04, cy * 0.7, 0.62, GLASS);
    // side band
    if (sc.stripe !== undefined) {
      g.box(cx + 0.012, oy - cy * 0.35, oz - 0.3, 0.03, 0.22, cz * 2 - 1.0, sc.stripe);
      g.box(-cx - 0.012, oy - cy * 0.35, oz - 0.3, 0.03, 0.22, cz * 2 - 1.0, sc.stripe);
    }
    if (spec.kind === 'drizzle') buildDrizzleExtras(g, spec);
    if (spec.kind === 'warden') buildWardenExtras(g, spec);
    if (spec.kind === 'loaf') {
      // rear doors seam and a little roof vent
      g.box(0, oy - 0.1, oz - cz - 0.01, 0.04, cy * 1.6, 0.03, TRIM);
      g.box(0, oy + cy + 0.04, oz - 0.6, 0.5, 0.1, 0.4, PALETTE.marmalade, { bevel: 0.03 });
    }
  } else {
    const taper = spec.kind === 'swift' ? 0.62 : 0.72;
    g.box(ox, oy, oz, cx * 2, cy * 2, cz * 2, GLASS, { bevel: 0.08, taperX: 0.86, taperZ: taper, shearZ: spec.kind === 'swift' ? -0.25 : -0.05 });
    // roof cap
    const roofZ = oz + (spec.kind === 'swift' ? -0.25 : -0.05);
    g.box(ox, oy + cy + 0.035, roofZ, cx * 2 * 0.86 + 0.02, 0.08, cz * 2 * taper + 0.04, sc.roof, { bevel: 0.03 });
    // pillars between windows
    g.box(cx * 0.93, oy, oz + 0.05, 0.05, cy * 1.9, 0.09, sc.roof);
    g.box(-cx * 0.93, oy, oz + 0.05, 0.05, cy * 1.9, 0.09, sc.roof);
    if (spec.kind === 'swift') {
      // spoiler
      g.box(0, by + hy + 0.22, -hz + 0.15, hx * 1.8, 0.05, 0.3, sc.body, { bevel: 0.02 });
      g.box(hx * 0.6, by + hy + 0.1, -hz + 0.15, 0.06, 0.2, 0.12, TRIM);
      g.box(-hx * 0.6, by + hy + 0.1, -hz + 0.15, 0.06, 0.2, 0.12, TRIM);
      // bonnet vents
      g.box(0, by + hy + 0.01, hz * 0.45, 0.6, 0.02, 0.35, TRIM);
    }
    if (spec.kind === 'brannigan') {
      // grille and chrome strip
      g.box(0, by + hy * 0.15, hz + 0.02, hx * 0.7, hy * 0.6, 0.04, CHROME);
      g.box(0, by + hy * 0.15, hz + 0.04, hx * 0.62, hy * 0.45, 0.02, TRIM);
      // roof rack-ish ridge
      g.box(0, oy + cy + 0.09, roofZ, cx * 1.1, 0.04, cz * 1.2, CHROME);
    }
    if (spec.kind === 'pip') {
      // cheerful round-ish lamps and a roof aerial
      g.cylinder(hx * 0.6, ly, hz + 0.02, 0.12, 0.05, 8, HEAD, 'z', HEAD, 0.12, 1);
      g.cylinder(-hx * 0.6, ly, hz + 0.02, 0.12, 0.05, 8, HEAD, 'z', HEAD, 0.12, 1);
      g.cylinder(-cx * 0.6, oy + cy + 0.35, roofZ - cz * 0.5, 0.012, 0.6, 4, TRIM);
    }
    if (spec.kind === 'police') buildPoliceExtras(g, spec, roofZ);
  }
  // Mirrors
  if (!van || spec.kind !== 'drizzle') {
    const mz = oz + cz * 0.75;
    g.box(hx + 0.08, by + hy + 0.12, mz, 0.14, 0.1, 0.12, sc.body, { bevel: 0.02 });
    g.box(-hx - 0.08, by + hy + 0.12, mz, 0.14, 0.1, 0.12, sc.body, { bevel: 0.02 });
  }
  return finish(g);
}

function buildDrizzleExtras(g: GeoBuilder, spec: VehicleSpec): void {
  const [cx, cy, cz] = spec.cabin;
  const [, oy, oz] = spec.cabinOffset;
  // serving window on the left (kerb) side, with a little awning
  g.box(cx + 0.012, oy + 0.1, oz - 0.35, 0.03, cy * 0.8, 1.3, GLASS);
  g.box(cx + 0.25, oy + cy * 0.62, oz - 0.35, 0.5, 0.05, 1.45, PALETTE.postbox, { bevel: 0.02 });
  for (let i = 0; i < 5; i++) {
    g.box(cx + 0.3, oy + cy * 0.56, oz - 0.35 - 0.58 + i * 0.29, 0.42, 0.04, 0.14, PALETTE.cream);
  }
  // giant cone on the roof
  const ry = oy + cy;
  g.cylinder(0, ry + 0.45, oz - 0.2, 0.05, 0.9, 10, 0xe0a24e, 'y', 0xe0a24e, 0.28);
  g.cylinder(0, ry + 1.0, oz - 0.2, 0.34, 0.3, 10, 0xfff4e6, 'y', 0xfff4e6, 0.24);
  g.cylinder(0, ry + 1.25, oz - 0.2, 0.22, 0.25, 10, 0xf6b8c8, 'y', 0xf6b8c8, 0.04);
  g.box(0.08, ry + 1.25, oz - 0.15, 0.05, 0.28, 0.05, 0x7a4a2e);
  // speaker for the jingle
  g.box(0, ry + 0.08, oz + cz - 0.4, 0.4, 0.16, 0.3, TRIM, { bevel: 0.03 });
}

const BEACON_BLUE = 0x2f6dff;
const BEACON_RED = 0xff3b3b;
const CHECK_BLUE = 0x1f4fa8;
const CHECK_YELLOW = 0xd9e021;

/** Patrol car: roof light bar (flashing when on a call) and a chequered band. */
function buildPoliceExtras(g: GeoBuilder, spec: VehicleSpec, roofZ: number): void {
  const [hx, hy, hz] = spec.body;
  const by = spec.bodyY;
  const [cx, cy] = spec.cabin;
  const [, oy] = spec.cabinOffset;
  const ry = oy + cy + 0.08;
  g.box(0, ry + 0.04, roofZ, cx * 1.5, 0.07, 0.3, TRIM, { bevel: 0.02 });
  g.box(cx * 0.42, ry + 0.13, roofZ, 0.5, 0.12, 0.26, BEACON_BLUE, { glow: -2, bevel: 0.03 });
  g.box(-cx * 0.42, ry + 0.13, roofZ, 0.5, 0.12, 0.26, BEACON_RED, { glow: -3, bevel: 0.03 });
  // chequered band along both sides
  const n = 10;
  const len = hz * 2 - 0.3;
  for (let i = 0; i < n; i++) {
    const z = -len / 2 + (i + 0.5) * (len / n);
    for (const row of [0, 1]) {
      const c = (i + row) % 2 === 0 ? CHECK_BLUE : CHECK_YELLOW;
      const y = by + hy * 0.05 + (row - 0.5) * 0.16;
      g.box(hx + 0.008, y, z, 0.02, 0.16, len / n, c);
      g.box(-hx - 0.008, y, z, 0.02, 0.16, len / n, c);
    }
  }
  // push bar on the nose
  g.box(0, by - hy * 0.2, hz + 0.12, hx * 1.2, 0.28, 0.06, TRIM, { bevel: 0.02 });
}

function buildWardenExtras(g: GeoBuilder, spec: VehicleSpec): void {
  const [cx, cy, cz] = spec.cabin;
  const [, oy, oz] = spec.cabinOffset;
  const ry = oy + cy;
  // light bar: blue and red beacons on a dark base
  g.box(0, ry + 0.06, oz + cz - 0.45, cx * 1.4, 0.08, 0.3, TRIM, { bevel: 0.02 });
  g.box(cx * 0.4, ry + 0.16, oz + cz - 0.45, 0.42, 0.14, 0.26, BEACON_BLUE, { glow: -2, bevel: 0.03 });
  g.box(-cx * 0.4, ry + 0.16, oz + cz - 0.45, 0.42, 0.14, 0.26, BEACON_RED, { glow: -3, bevel: 0.03 });
  // chequered band
  for (let i = 0; i < 6; i++) {
    const z = oz - cz + 0.4 + i * ((cz * 2 - 0.8) / 6);
    const c = i % 2 === 0 ? CHECK_BLUE : CHECK_YELLOW;
    g.box(cx + 0.015, oy - cy * 0.05, z, 0.03, 0.26, (cz * 2 - 0.8) / 6, c);
    g.box(-cx - 0.015, oy - cy * 0.05, z, 0.03, 0.26, (cz * 2 - 0.8) / 6, c);
  }
}

/** A speedboat: a pointed white hull, a teak deck, a windscreen and an outboard. */
function buildBoat(spec: VehicleSpec, sc: Scheme): BufferGeometry {
  const g = new GeoBuilder().setSurface(SURFACES.carPaint);
  const [hx, hy, hz] = spec.body;
  const by = spec.bodyY;
  // hull, narrowing to a bow
  g.box(0, by, -0.35, hx * 2, hy * 2, hz * 2 - 0.7, sc.body, { bevel: 0.2, topColor: sc.roof });
  g.box(0, by + 0.04, hz - 0.62, hx * 1.7, hy * 1.9, 1.1, sc.body, { bevel: 0.24, taperX: 0.45, taperZ: 0.7, topColor: sc.roof });
  // red below the waterline, and a stripe along each side
  g.box(0, by - hy + 0.09, -0.35, hx * 2 - 0.04, 0.16, hz * 2 - 0.75, TAIL);
  if (sc.stripe !== undefined) {
    g.box(hx + 0.006, by + hy * 0.25, -0.35, 0.02, 0.13, hz * 2 - 0.9, sc.stripe);
    g.box(-hx - 0.006, by + hy * 0.25, -0.35, 0.02, 0.13, hz * 2 - 0.9, sc.stripe);
  }
  // windscreen and its frame
  const [, , cz] = spec.cabin;
  const [, oy, oz] = spec.cabinOffset;
  g.box(0, oy + 0.05, oz, hx * 1.5, 0.42, 0.07, GLASS, { bevel: 0.02, shearZ: -0.18 });
  g.box(0, oy - 0.17, oz + cz * 0.1, hx * 1.55, 0.06, 0.12, CHROME);
  // two seats and the wheel
  g.box(hx * 0.35, by + hy + 0.22, -0.65, 0.55, 0.42, 0.55, PALETTE.cream, { bevel: 0.08 });
  g.box(-hx * 0.35, by + hy + 0.22, -0.65, 0.55, 0.42, 0.55, PALETTE.cream, { bevel: 0.08 });
  g.cylinder(-hx * 0.35, by + hy + 0.55, 0.05, 0.16, 0.04, 10, TRIM, 'z');
  // the outboard motor on the transom
  g.box(0, by + hy * 0.5, -hz - 0.12, 0.42, 0.62, 0.32, TRIM, { bevel: 0.08 });
  g.box(0, by - hy * 0.6, -hz - 0.16, 0.14, 0.7, 0.16, TRIM);
  g.box(0, by + hy * 1.05, -hz - 0.12, 0.44, 0.08, 0.34, sc.stripe ?? TRIM, { bevel: 0.03 });
  // navigation lamps
  g.box(hx * 0.5, by + hy + 0.06, hz - 0.5, 0.1, 0.08, 0.1, 0x3ddc84, { glow: 1 });
  g.box(-hx * 0.5, by + hy + 0.06, hz - 0.5, 0.1, 0.08, 0.1, TAIL, { glow: 1 });
  return finish(g);
}

/** A small helicopter: a round cabin with a big canopy, a tail boom and skids. The rotors are separate (they spin). */
function buildHeli(spec: VehicleSpec, sc: Scheme): BufferGeometry {
  const g = new GeoBuilder().setSurface(SURFACES.carPaint);
  const [hx, hy, hz] = spec.body;
  const by = spec.bodyY;
  // cabin and canopy
  g.box(0, by + 0.05, -0.15, hx * 2, hy * 1.7, hz * 2 - 0.3, sc.body, { bevel: 0.42 });
  g.box(0, by + 0.2, hz - 0.55, hx * 1.75, hy * 1.25, 1.15, GLASS, { bevel: 0.36, taperZ: 0.6, taperX: 0.85 });
  if (sc.stripe !== undefined) {
    g.box(hx + 0.006, by - 0.15, -0.3, 0.02, 0.16, hz * 1.5, sc.stripe);
    g.box(-hx - 0.006, by - 0.15, -0.3, 0.02, 0.16, hz * 1.5, sc.stripe);
  }
  // side windows
  g.box(hx + 0.01, by + 0.3, 0.1, 0.03, 0.5, 0.9, GLASS);
  g.box(-hx - 0.01, by + 0.3, 0.1, 0.03, 0.5, 0.9, GLASS);
  // engine hump and rotor mast
  g.box(0, by + hy * 0.95, -0.55, hx * 1.1, 0.42, 1.3, sc.body, { bevel: 0.16 });
  g.box(0, by + hy * 1.35, 0, 0.18, 0.4, 0.18, TRIM);
  // tail boom, fin and tailplane
  const [, , cz] = spec.cabin;
  const [, toy, toz] = spec.cabinOffset;
  g.box(0, toy, toz, 0.38, 0.36, cz * 2, sc.body, { bevel: 0.1, taperX: 0.6 });
  g.box(0, toy + 0.55, toz - cz + 0.1, 0.08, 1.0, 0.55, sc.body, { bevel: 0.03, shearZ: -0.3 });
  g.box(0, toy + 0.05, toz - cz + 0.55, 1.4, 0.06, 0.38, sc.body, { bevel: 0.02 });
  g.box(0, toy + 1.02, toz - cz + 0.0, 0.1, 0.08, 0.2, TAIL, { glow: 1 });
  // skids and struts
  for (const side of [1, -1]) {
    g.box(side * (hx - 0.05), by - hy + 0.06, 0, 0.1, 0.1, hz * 2 + 0.6, TRIM, { bevel: 0.04 });
    g.box(side * (hx - 0.12), by - hy + 0.35, hz * 0.5, 0.07, 0.55, 0.07, TRIM);
    g.box(side * (hx - 0.12), by - hy + 0.35, -hz * 0.5, 0.07, 0.55, 0.07, TRIM);
  }
  // nose lamp
  g.box(0, by - hy * 0.55, hz - 0.05, 0.22, 0.1, 0.1, HEAD, { glow: 1 });
  return finish(g);
}

/**
 * A little low-wing plane: a round-nosed fuselage, a bubble canopy, a tail
 * and three wheels at the bottom of the body box. The propeller is separate.
 */
function buildPlane(spec: VehicleSpec, sc: Scheme): BufferGeometry {
  const g = new GeoBuilder().setSurface(SURFACES.carPaint);
  const [, hy, hz] = spec.body;
  const stripe = sc.stripe ?? PALETTE.cream;
  // fuselage, cowling and spinner
  g.box(0, 0.1, 0.75, 1.3, 1.15, 3.5, sc.body, { bevel: 0.36 });
  g.box(0, 0.05, hz - 0.45, 1.1, 0.98, 0.9, sc.roof, { bevel: 0.32 });
  g.cylinder(0, 0.05, hz - 0.02, 0.24, 0.22, 10, CHROME, 'z', CHROME, 0.08);
  // tail boom, fin and tailplane
  g.box(0, 0.25, -1.9, 0.82, 0.72, 2.9, sc.body, { bevel: 0.22, taperX: 0.75 });
  g.box(0, 1.0, -hz + 0.35, 0.1, 1.25, 1.0, sc.body, { bevel: 0.03, shearZ: -0.45 });
  g.box(0, 1.52, -hz + 0.12, 0.12, 0.22, 0.75, stripe, { bevel: 0.03, shearZ: -0.1 });
  g.box(0, 0.38, -hz + 0.4, 3.6, 0.09, 0.9, sc.body, { bevel: 0.03 });
  // canopy
  g.box(0, 0.86, 0.75, 0.96, 0.55, 1.7, GLASS, { bevel: 0.26, taperX: 0.8 });
  g.box(0, 0.62, -0.25, 0.9, 0.12, 0.4, sc.body, { bevel: 0.05 });
  // a stripe along each side
  g.box(0.655, 0.05, -0.1, 0.02, 0.14, 5.4, stripe);
  g.box(-0.655, 0.05, -0.1, 0.02, 0.14, 5.4, stripe);
  // the wings, with painted tips and lamps (red on the left, green on the right)
  const [wx, , wz] = spec.cabin;
  const [, wy, woz] = spec.cabinOffset;
  g.box(0, wy, woz, wx * 2 - 0.4, 0.16, wz * 2, sc.body, { bevel: 0.06 });
  for (const side of [1, -1]) {
    g.box(side * (wx - 0.32), wy, woz, 0.45, 0.17, wz * 2 + 0.02, stripe, { bevel: 0.05 });
    g.box(side * (wx - 0.08), wy, woz + 0.2, 0.1, 0.1, 0.18, side > 0 ? TAIL : 0x3ddc84, { glow: 1 });
  }
  // wheels: two under the wings and one under the nose, touching the bottom of the body box
  const wheelR = 0.24;
  const floor = -hy + wheelR;
  for (const side of [1, -1]) {
    g.box(side * 1.15, floor + 0.32, 0.95, 0.09, 0.62, 0.09, TRIM);
    g.box(side * 1.15, floor + 0.05, 0.95, 0.28, 0.32, 0.6, sc.body, { bevel: 0.1 });
    g.cylinder(side * 1.15, floor, 0.95, wheelR, 0.17, 12, 0x24262e, 'x', TRIM);
  }
  g.box(0, floor + 0.3, hz - 0.85, 0.08, 0.6, 0.08, TRIM);
  g.cylinder(0, floor - 0.02, hz - 0.85, wheelR - 0.03, 0.13, 12, 0x24262e, 'x', TRIM);
  // a landing lamp in the left wing
  g.box(wx * 0.55, wy - 0.02, woz + wz, 0.3, 0.08, 0.04, HEAD, { glow: 1 });
  return finish(g);
}

/** A two-bladed propeller and its hub, turning about z. */
export function buildPropeller(radius: number): BufferGeometry {
  const g = new GeoBuilder().setSurface(PLASTIC);
  g.box(0, 0, 0, 0.17, radius * 2, 0.05, TRIM, { bevel: 0.02 });
  g.box(0, radius - 0.08, 0.01, 0.18, 0.16, 0.06, PALETTE.marmalade);
  g.box(0, -radius + 0.08, 0.01, 0.18, 0.16, 0.06, PALETTE.marmalade);
  return g.build();
}

/** Main rotor blades and hub, centred on the mast; turn about y. */
export function buildRotor(radius: number): BufferGeometry {
  const g = new GeoBuilder().setSurface(PLASTIC);
  g.box(0, 0, 0, radius * 2, 0.05, 0.3, TRIM, { bevel: 0.02 });
  g.box(0, 0, 0, 0.3, 0.05, radius * 2, TRIM, { bevel: 0.02 });
  g.cylinder(0, 0.03, 0, 0.22, 0.14, 10, CHROME);
  return g.build();
}

/** Tail rotor: a small cross, turning about x. */
export function buildTailRotor(radius: number): BufferGeometry {
  const g = new GeoBuilder().setSurface(PLASTIC);
  g.box(0, 0, 0, 0.04, radius * 2, 0.12, TRIM);
  g.box(0, 0, 0, 0.04, 0.12, radius * 2, TRIM);
  return g.build();
}

function buildScooter(spec: VehicleSpec, sc: Scheme): BufferGeometry {
  const g = new GeoBuilder().setSurface(SURFACES.carPaint);
  const by = spec.bodyY;
  // deck
  g.box(0, by - 0.12, -0.05, 0.36, 0.12, 1.1, TRIM, { bevel: 0.04 });
  // rear body over the back wheel
  g.box(0, by + 0.12, -0.42, 0.44, 0.42, 0.7, sc.body, { bevel: 0.14 });
  // seat
  g.box(0, by + 0.38, -0.35, 0.32, 0.1, 0.62, sc.roof, { bevel: 0.04 });
  // front shield and steering column
  g.box(0, by + 0.25, 0.52, 0.46, 0.75, 0.12, sc.body, { bevel: 0.06 });
  g.box(0, by + 0.72, 0.58, 0.08, 0.35, 0.08, TRIM);
  // handlebars and headlamp
  g.box(0, by + 0.9, 0.6, 0.62, 0.06, 0.06, TRIM);
  g.cylinder(0, by + 0.8, 0.66, 0.08, 0.05, 8, HEAD, 'z', HEAD, 0.08, 1);
  // front mudguard
  g.box(0, by - 0.02, spec.axleFront, 0.18, 0.08, 0.45, sc.body, { bevel: 0.03 });
  // tail lamp
  g.box(0, by + 0.25, -0.78, 0.16, 0.08, 0.04, TAIL, { glow: 0.8 });
  return finish(g);
}

/** Shared wheel geometry for a radius and width (tyre plus hub), axis along x. */
export function buildWheel(radius: number, width: number): BufferGeometry {
  const g = new GeoBuilder();
  g.cylinder(0, 0, 0, radius, width, 14, 0x24262e, 'x', 0x24262e, radius, 0, SURFACES.rubber);
  g.cylinder(0, 0, 0, radius * 0.58, width + 0.02, 10, CHROME, 'x', CHROME, radius * 0.58, 0, SURFACES.chrome);
  g.box(0, 0, 0, width + 0.04, radius * 0.25, radius * 0.25, 0x9aa0a8, { surf: SURFACES.steel });
  g.box(0, 0, 0, width + 0.04, radius * 0.9, radius * 0.12, 0x9aa0a8, { surf: SURFACES.steel });
  g.box(0, 0, 0, width + 0.04, radius * 0.12, radius * 0.9, 0x9aa0a8, { surf: SURFACES.steel });
  return g.build();
}

/** The same wheel for a distance: eight-sided tyre, six-sided hub, no spokes (56 triangles, not 132). */
export function buildWheelFar(radius: number, width: number): BufferGeometry {
  const g = new GeoBuilder();
  g.cylinder(0, 0, 0, radius, width, 8, 0x24262e, 'x', 0x24262e, radius, 0, SURFACES.rubber);
  g.cylinder(0, 0, 0, radius * 0.58, width + 0.02, 6, CHROME, 'x', CHROME, radius * 0.58, 0, SURFACES.chrome);
  return g.build();
}
