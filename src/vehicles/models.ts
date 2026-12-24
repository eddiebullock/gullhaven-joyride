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
