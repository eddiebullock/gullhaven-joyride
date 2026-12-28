// Hollin Farm and the wind turbines on the Downs, built from farmPlan.ts:
// dry-stone walls with open gates, the paddock's white rails, the meadow's
// hedge, the farmhouse, the barns, the stable block and the silo, the yard's
// clutter, the orchard and the duck pond, rows of wheat she can drive
// through, cut hay lying in rows, two tractors, and six turbines along the
// ridge whose rotors turn. Like the zoo, everything merges into big tiles,
// with the small things in a second set drawn only close to; every solid
// thing gets a box collider. The animals are the zoo's (world/zooAnimals.ts)
// and the round bales in the meadow are loose props (world/props.ts).

import { Box3, Euler, Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type BufferGeometry } from 'three';
import { groundDistance } from '../core/lod';
import { GROUPS, RAPIER, type Physics } from '../core/physics';
import { Rng } from '../core/rng';
import type { Lot } from './buildings';
import {
  FARM_BUILDINGS,
  FARM_LANE,
  FARM_PENS,
  GATES,
  HEDGE_GAPS,
  HEDGES,
  MEADOW,
  RAIL_GATES,
  RAILS,
  SCARECROW,
  TRACTORS,
  TURBINE,
  TURBINES,
  WALLS,
  WHEAT,
  type FarmBuilding,
} from './farmPlan';
import { ChunkBuilder, GeoBuilder, SURFACES, type Surface } from './geo';
import { SEED } from './layout';
import { worldMaterial } from './materials';
import type { Terrain } from './terrain';
import { penTrees, type Pen, type PenProp, type Pool } from './zooPlan';

const DETAIL_RANGE = 190;
const STONE = [0xb8b0a0, 0xaca494, 0xc2baa8, 0xa49c8c];
const COPING = 0x8f887a;
const WOOD = 0x8a6040;
const WOOD_DARK = 0x5a3e2a;
const GALV = 0x9aa2a6;
const WHITE = 0xf2f0ea;
const HEDGE = 0x4a7436;
const HOUSE = 0xd8ccb4;
const SLATE = 0x4a4e5a;
const TILE = 0xa8553a;
const TRACTOR = 0x2f6f8f;
const CREAM = 0xe8dcc0;

const _m = new Matrix4();
const _q = new Quaternion();
const _e = new Euler();
const _p = new Vector3();
const _s = new Vector3(1, 1, 1);

export class Farm {
  readonly root = new Group();
  /** Building footprints, for the maps. */
  readonly lots: Lot[] = [];
  private g = new ChunkBuilder(200);
  private fine = new ChunkBuilder(200);
  private body: RAPIER.RigidBody;
  private rng = new Rng(SEED ^ 0xfa12);
  private detail: Mesh[] = [];
  private tiles: Mesh[] = [];
  private viewDistance = 640;
  private rotors: InstancedMesh;
  private rotorBox = new Box3();
  private hubs: { x: number; y: number; z: number; phase: number; speed: number }[] = [];
  private t = 0;
  private lastCull = { x: 1e9, z: 1e9 };
  private detailRange = DETAIL_RANGE;

  constructor(
    private physics: Physics,
    private terrain: Terrain,
  ) {
    this.body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    for (const w of WALLS) this.wall(w);
    for (const r of RAILS) this.rails(r);
    for (const h of HEDGES) this.hedge(h);
    for (const p of FARM_PENS) this.field(p);
    for (const b of FARM_BUILDINGS) this.building(b);
    this.yard();
    this.wheat();
    this.meadow();
    for (const t of TRACTORS) this.tractor(t.x, t.z, t.yaw, t.trailer);
    for (const t of TURBINES) this.turbine(t.x, t.z);
    const mat = worldMaterial();
    for (const m of this.g.meshes(mat)) {
      m.castShadow = true;
      m.receiveShadow = true;
      m.name = 'farm';
      m.geometry.computeBoundingBox();
      this.tiles.push(m);
      this.root.add(m);
    }
    for (const m of this.fine.meshes(mat)) {
      m.castShadow = true;
      m.receiveShadow = true;
      m.name = 'farm: small things';
      this.detail.push(m);
      this.root.add(m);
    }
    this.rotors = new InstancedMesh(rotorGeometry(), mat, this.hubs.length);
    this.rotors.name = 'farm: turbine rotors';
    this.rotors.castShadow = true;
    this.root.add(this.rotors);
    this.spin(0);
    // culled as one, round the hubs (turning never takes a blade outside this)
    this.rotors.computeBoundingSphere();
    if (this.rotors.boundingSphere) this.rotors.boundingSphere.radius += 4;
    this.rotorBox = new Box3();
    for (const h of this.hubs) this.rotorBox.expandByPoint(new Vector3(h.x, h.y, h.z));
    this.rotorBox.expandByScalar(TURBINE.rotor + 2);
    this.root.name = 'farm';
  }

  /** The turbines turn; small things are drawn only close to. `x`, `z`: the camera. */
  update(dt: number, x: number, z: number, zoom = 1): void {
    this.t += dt;
    this.spin(this.t);
    if (Math.hypot(x - this.lastCull.x, z - this.lastCull.z) < 5) return;
    this.lastCull = { x, z };
    const range = this.detailRange * zoom;
    for (const m of this.detail) {
      const s = m.geometry.boundingSphere;
      if (!s) continue;
      m.visible = Math.hypot(s.center.x - x, s.center.z - z) - s.radius < range;
    }
    // past the fog's far distance it is all fog (zoomed in or not): from the
    // town the Downs are inside the camera's reach but out of sight, so the
    // tiles there are not drawn
    const far = this.viewDistance + 20;
    for (const m of this.tiles) {
      const b = m.geometry.boundingBox;
      if (b) m.visible = groundDistance(b, x, z) < far;
    }
    this.rotors.visible = groundDistance(this.rotorBox, x, z) < far;
  }

  /** Like the zoo: small things out to under a third of the fog's far distance. */
  setViewDistance(d: number): void {
    this.viewDistance = d;
    this.detailRange = Math.min(240, Math.max(110, d * 0.3));
    this.lastCull = { x: 1e9, z: 1e9 };
  }

  get triangles(): number {
    return this.g.triangles + this.fine.triangles;
  }

  private spin(t: number): void {
    this.hubs.forEach((h, i) => {
      _e.set(0, 0, h.phase + t * h.speed);
      _q.setFromEuler(_e);
      _p.set(h.x, h.y, h.z);
      _m.compose(_p, _q, _s);
      this.rotors.setMatrixAt(i, _m);
    });
    this.rotors.instanceMatrix.needsUpdate = true;
  }

  // ---- helpers ------------------------------------------------------------------

  private ground(x: number, z: number): number {
    return this.terrain.heightAt(x, z);
  }

  private collider(x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw = 0): void {
    this.physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2)
        .setTranslation(x, y, z)
        .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
        .setFriction(0.7)
        .setCollisionGroups(GROUPS.static),
      this.body,
    );
  }

  private lot(x: number, z: number, yaw: number, w: number, d: number, h: number): void {
    const y = this.ground(x, z);
    this.lots.push({ x, z, yaw, w, d, y0: y, yb: y - 0.5, district: 'downs', street: false, floors: 1, height: h });
  }

  /** Walk a polyline, cutting gaps where gates stand on it; `fn` gets each solid run. */
  private runs(pts: readonly [number, number][], gaps: readonly { x: number; z: number; w: number }[], fn: (ax: number, az: number, bx: number, bz: number) => void, gate?: (x: number, z: number, ux: number, uz: number, w: number) => void): void {
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1]!;
      const [bx, bz] = pts[i]!;
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.1) continue;
      const ux = (bx - ax) / len;
      const uz = (bz - az) / len;
      const cuts: [number, number][] = [];
      for (const g of gaps) {
        const t = (g.x - ax) * ux + (g.z - az) * uz;
        const off = Math.abs((g.x - ax) * uz - (g.z - az) * ux);
        if (off > 0.6 || t < 0 || t > len) continue;
        cuts.push([t - g.w / 2, t + g.w / 2]);
        gate?.(ax + ux * t, az + uz * t, ux, uz, g.w);
      }
      cuts.sort((p, q) => p[0] - q[0]);
      let t0 = 0;
      for (const [c0, c1] of cuts) {
        if (c0 > t0) fn(ax + ux * t0, az + uz * t0, ax + ux * c0, az + uz * c0);
        t0 = Math.max(t0, c1);
      }
      if (t0 < len) fn(ax + ux * t0, az + uz * t0, bx, bz);
    }
  }

  // ---- walls, rails and the hedge ----------------------------------------------------

  /** A dry-stone wall: stepped pieces that follow the ground, a row of coping stones on top. */
  private wall(pts: readonly [number, number][]): void {
    this.runs(pts, GATES, (ax, az, bx, bz) => {
      const len = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.round(len / 6));
      const yaw = Math.atan2(bx - ax, bz - az);
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const x = ax + (bx - ax) * t;
        const z = az + (bz - az) * t;
        const y = this.ground(x, z);
        const l = len / n + 0.12;
        const g = this.g.at(x, z);
        g.box(x, y + 0.38, z, 0.7, 1.4, l, this.rng.pick(STONE), { surf: SURFACES.stone, taperX: 0.7, skipBottom: true, ao: 0.25 }, yaw);
        g.box(x, y + 1.17, z, 0.42, 0.22, l, COPING, { surf: SURFACES.stone, skipBottom: true }, yaw);
        this.collider(x, y + 0.55, z, 0.62, 1.5, l, yaw);
      }
    }, (x, z, ux, uz, w) => this.gate(x, z, ux, uz, w, true));
  }

  /** An open five-bar gate, swung back flat against the wall beside the gap. */
  private gate(x: number, z: number, ux: number, uz: number, w: number, stone: boolean): void {
    const f = this.fine.at(x, z);
    const yaw = Math.atan2(ux, uz);
    const leaf = Math.min(4, w - 0.6);
    for (const s of [-1, 1]) {
      // the gate posts either side
      const px = x + ux * s * (w / 2 - 0.15);
      const pz = z + uz * s * (w / 2 - 0.15);
      const py = this.ground(px, pz);
      if (stone) this.g.at(px, pz).box(px, py + 0.7, pz, 0.6, 1.4, 0.6, STONE[0]!, { surf: SURFACES.stone, skipBottom: true });
      else f.box(px, py + 0.7, pz, 0.2, 1.4, 0.2, WOOD_DARK, { surf: SURFACES.wood });
    }
    // the leaf, back along the wall on one side and a little off it
    const cx = x + ux * (w / 2 + leaf / 2) - uz * 0.55;
    const cz = z + uz * (w / 2 + leaf / 2) + ux * 0.55;
    const cy = this.ground(cx, cz);
    const colour = stone ? GALV : WHITE;
    const surf = stone ? SURFACES.steel : SURFACES.wood;
    for (let k = 0; k < 5; k++) f.box(cx, cy + 0.25 + k * 0.24, cz, 0.05, 0.06, leaf, colour, { surf }, yaw);
    for (const s of [-1, 1]) f.box(cx + ux * s * leaf * 0.48, cy + 0.75, cz + uz * s * leaf * 0.48, 0.07, 1.1, 0.08, colour, { surf }, yaw);
    const a = new Vector3(cx - ux * leaf * 0.48, cy + 0.25, cz - uz * leaf * 0.48);
    const b = new Vector3(cx + ux * leaf * 0.48, cy + 1.2, cz + uz * leaf * 0.48);
    f.beam(a, b, 0.05, 0.06, colour, { surf });
  }

  /** White post and rail round the paddock. */
  private rails(pts: readonly [number, number][]): void {
    this.runs(pts, RAIL_GATES, (ax, az, bx, bz) => {
      const len = Math.hypot(bx - ax, bz - az);
      const yaw = Math.atan2(bx - ax, bz - az);
      const n = Math.max(1, Math.round(len / 2.6));
      for (let k = 0; k <= n; k++) {
        const x = ax + ((bx - ax) * k) / n;
        const z = az + ((bz - az) * k) / n;
        this.fine.at(x, z).box(x, this.ground(x, z) + 0.65, z, 0.14, 1.3, 0.14, WHITE, { surf: SURFACES.wood });
      }
      const m = Math.max(1, Math.round(len / 8));
      for (let k = 0; k < m; k++) {
        const t = (k + 0.5) / m;
        const x = ax + (bx - ax) * t;
        const z = az + (bz - az) * t;
        const y = this.ground(x, z);
        const l = len / m + 0.05;
        this.g.at(x, z).box(x, y + 1.2, z, 0.07, 0.14, l, WHITE, { surf: SURFACES.wood }, yaw);
        for (const h of [0.45, 0.82]) this.fine.at(x, z).box(x, y + h, z, 0.07, 0.14, l, WHITE, { surf: SURFACES.wood }, yaw);
        this.collider(x, y + 0.7, z, 0.25, 1.4, l, yaw);
      }
    }, (x, z, ux, uz, w) => this.gate(x, z, ux, uz, w, false));
  }

  /** A hedge, with oaks standing in it here and there. */
  private hedge(pts: readonly [number, number][]): void {
    let along = 0;
    this.runs(pts, HEDGE_GAPS, (ax, az, bx, bz) => {
      const len = Math.hypot(bx - ax, bz - az);
      const yaw = Math.atan2(bx - ax, bz - az);
      const n = Math.max(1, Math.round(len / 8));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const x = ax + (bx - ax) * t;
        const z = az + (bz - az) * t;
        const y = this.ground(x, z);
        const l = len / n + 0.3;
        const h = this.rng.range(1.7, 2.3);
        this.g.at(x, z).box(x, y + h / 2 - 0.2, z, 1.3, h + 0.4, l, this.rng.pick([HEDGE, 0x527c3a, 0x46703a]), { surf: SURFACES.grass, bevel: 0.25, skipBottom: true }, yaw);
        this.collider(x, y + 1, z, 1.2, 2, l, yaw);
        along += len / n;
        if (along > 22) {
          along = 0;
          this.oak(x, z, 1.1);
        }
      }
    });
  }

  // ---- the fields ---------------------------------------------------------------------

  private field(p: Pen): void {
    for (const pool of p.pools ?? []) this.pond(pool);
    for (const q of p.props ?? []) this.prop(q);
    if (p.trees) for (const [x, z] of penTrees(p)) this.oak(x, z, 1.25);
  }

  private oak(x: number, z: number, scale: number): void {
    const y = this.ground(x, z) - 0.1;
    const g = this.g.at(x, z);
    const s = scale * this.rng.range(0.85, 1.15);
    const h = 3.4 * s;
    g.cylinder(x, y + h / 2, z, 0.34 * s, h, 5, 0x5e4430, 'y', 0x5e4430, 0.24 * s, 0, SURFACES.wood);
    for (let k = 0; k < 3; k++) {
      const a = k * 2.1 + this.rng.next();
      const r = 2.3 * s * this.rng.range(0.8, 1.05);
      g.sphere(x + Math.sin(a) * 1.2 * s, y + h + r * 0.4 + k * 0.4, z + Math.cos(a) * 1.2 * s, r, r * 0.78, r, this.rng.pick([0x5a8a3a, 0x628f40, 0x52803a]), SURFACES.grass, 6, 3);
    }
    this.collider(x, y + h / 2, z, 0.7 * s, h, 0.7 * s);
  }

  /** The duck pond: water a little above the ground, reeds and a muddy edge. */
  private pond(pool: Pool): void {
    const { x, z, rx, rz } = pool;
    const y = this.ground(x, z);
    const g = this.g.at(x, z);
    const segs = 18;
    const wy = y + 0.14;
    const centre = new Vector3(x, wy, z);
    const at = (k: number, grow = 0) => {
      const a = (k / segs) * Math.PI * 2;
      return new Vector3(x + Math.sin(a) * (rx + grow), wy, z + Math.cos(a) * (rz + grow));
    };
    for (let k = 0; k < segs; k++) g.tri(centre, at(k), at(k + 1), pool.tint ?? 0x5e9a9a, 0, undefined, undefined, SURFACES.glass);
    for (let k = 0; k < segs; k++) {
      const a = at(k, 0.5);
      const b = at(k + 1, 0.5);
      const mx = (a.x + b.x) / 2;
      const mz = (a.z + b.z) / 2;
      g.box(mx, this.ground(mx, mz) + 0.06, mz, 1.2, 0.2, Math.hypot(b.x - a.x, b.z - a.z) + 0.3, 0x7a6448, { surf: SURFACES.plain, skipBottom: true }, Math.atan2(b.x - a.x, b.z - a.z));
      // reeds in clumps round one side
      if (k % 3 === 0 && k < segs * 0.6) {
        const f = this.fine.at(mx, mz);
        for (let r = 0; r < 4; r++) f.box(mx + this.rng.range(-0.5, 0.5), wy + 0.5, mz + this.rng.range(-0.5, 0.5), 0.06, 1.1 + this.rng.next() * 0.4, 0.06, 0x6a8a3a, { surf: SURFACES.grass }, this.rng.next() * 3);
      }
    }
    // a little duck house on a post in the water
    const hx = x + rx * 0.3;
    const hz = z - rz * 0.2;
    g.box(hx, wy + 0.5, hz, 0.12, 1, 0.12, WOOD_DARK, { surf: SURFACES.wood });
    g.box(hx, wy + 1.15, hz, 1, 0.5, 0.8, WOOD, { surf: SURFACES.wood });
    g.gable(hx, wy + 1.4, hz, 1.1, 0.4, 0.9, TILE, WOOD, 0, 0.08);
  }

  private prop(q: PenProp): void {
    const y = this.ground(q.x, q.z);
    const g = this.g.at(q.x, q.z);
    const f = this.fine.at(q.x, q.z);
    switch (q.kind) {
      case 'shelter': {
        // a field shelter: three timber walls and a sloping tin roof, open to the front
        const { w, d } = q;
        g.pushTRS(q.x, y, q.z, q.yaw);
        g.box(0, 1.3, -d / 2 + 0.1, w, 2.6, 0.2, WOOD_DARK, { surf: SURFACES.wood });
        for (const sx of [-1, 1]) g.box((sx * w) / 2 - sx * 0.1, 1.2, 0, 0.2, 2.4, d, WOOD_DARK, { surf: SURFACES.wood });
        g.box(0, 2.75, 0.1, w + 0.6, 0.12, d + 0.8, 0x7a2e24, { surf: SURFACES.metal });
        g.pop();
        this.collider(q.x - Math.sin(q.yaw) * (q.d / 2 - 0.1), y + 1.3, q.z - Math.cos(q.yaw) * (q.d / 2 - 0.1), q.w, 2.6, 0.3, q.yaw);
        break;
      }
      case 'trough':
        g.box(q.x, y + 0.35, q.z, 2.6, 0.7, 0.8, GALV, { surf: SURFACES.steel }, q.yaw);
        g.box(q.x, y + 0.66, q.z, 2.3, 0.06, 0.6, 0x4f8a9a, { surf: SURFACES.glass }, q.yaw);
        this.collider(q.x, y + 0.35, q.z, 2.6, 0.7, 0.8, q.yaw);
        break;
      case 'hay':
        // a round bale in a feeding ring
        g.cylinder(q.x, y + 0.7, q.z, 0.75, 1.3, 10, 0xc8aa58, 'y', 0xd8bc68, 0.75, 0, SURFACES.fabric);
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          const bx = q.x + Math.sin(a) * 1.05;
          const bz = q.z + Math.cos(a) * 1.05;
          f.box(bx, y + 0.55, bz, 0.06, 1.1, 0.06, 0x6a7a80, { surf: SURFACES.steel });
          f.box(bx, y + 1.08, bz, 0.06, 0.06, 0.86, 0x6a7a80, { surf: SURFACES.steel }, a + Math.PI / 2);
        }
        this.collider(q.x, y + 0.6, q.z, 2, 1.2, 2);
        break;
      case 'coop': {
        g.pushTRS(q.x, y, q.z, q.yaw);
        g.box(0, 1.1, 0, 3, 1.6, 2.4, 0x6a8a5a, { surf: SURFACES.wood });
        for (const [lx, lz] of [[-1.3, -1], [1.3, -1], [-1.3, 1], [1.3, 1]] as const) g.box(lx, 0.15, lz, 0.14, 0.3, 0.14, WOOD_DARK, { surf: SURFACES.wood });
        g.gable(0, 1.9, 0, 3.2, 0.9, 2.6, 0x7a2e24, 0x6a8a5a, 0, 0.15, SURFACES.metal);
        g.beam(new Vector3(0, 0.05, 2.2), new Vector3(0, 0.75, 1.2), 0.6, 0.06, WOOD, { surf: SURFACES.wood });
        g.pop();
        this.collider(q.x, y + 1.2, q.z, 3.2, 2.4, 2.6, q.yaw);
        break;
      }
      case 'ark': {
        // a pig ark: a half-round tin hut (the ground hides the bottom half)
        g.pushTRS(q.x, y, q.z, q.yaw);
        g.cylinder(0, 0.02, 0, 1.15, 2.6, 8, 0x8e9294, 'z', 0x5a4a3a, 1.15, 0, SURFACES.metal);
        g.box(0, 0.45, 1.32, 0.9, 0.9, 0.04, 0x1a1612, { surf: SURFACES.plain });
        g.pop();
        this.collider(q.x, y + 0.6, q.z, 2.3, 1.2, 2.6, q.yaw);
        break;
      }
      case 'apple': {
        const s = this.rng.range(0.9, 1.1);
        g.cylinder(q.x, y + 0.8 * s, q.z, 0.16, 1.6 * s, 5, 0x6a5038, 'y', 0x6a5038, 0.12, 0, SURFACES.wood);
        g.sphere(q.x, y + 2.3 * s, q.z, 1.7 * s, 1.3 * s, 1.7 * s, this.rng.pick([0x5f9a3e, 0x689f44, 0x5a9040]), SURFACES.grass, 6, 3);
        for (let k = 0; k < 6; k++) {
          const a = k * 1.05 + this.rng.next();
          f.box(q.x + Math.sin(a) * 1.45 * s, y + (2 + this.rng.next() * 0.8) * s, q.z + Math.cos(a) * 1.45 * s, 0.16, 0.16, 0.16, k % 3 ? 0xc8322a : 0xd8a030, { surf: SURFACES.gloss });
        }
        this.collider(q.x, y + 1, q.z, 0.4, 2, 0.4);
        break;
      }
      case 'log':
        g.pushTRS(q.x, y, q.z, q.yaw);
        g.cylinder(0, 0.38, 0, 0.36, q.len, 8, 0x6a4a32, 'z', 0x9a7a5a, 0.34, 0, SURFACES.wood);
        g.pop();
        this.collider(q.x, y + 0.38, q.z, 0.7, 0.76, q.len, q.yaw);
        break;
      default:
        break;
    }
  }

  // ---- the buildings -----------------------------------------------------------------

  private building(b: FarmBuilding): void {
    const y = this.ground(b.x, b.z);
    const g = this.g.at(b.x, b.z);
    const f = this.fine.at(b.x, b.z);
    const box = (gb: GeoBuilder, u: number, h: number, v: number, sx: number, sy: number, sz: number, color: number, surf: Surface, glow = 0) => {
      gb.pushTRS(b.x, y, b.z, b.yaw);
      gb.box(u, h, v, sx, sy, sz, color, { surf, glow, unitUV: surf === SURFACES.window });
      gb.pop();
    };
    const body = (h: number, color: number, surf: Surface) => {
      g.pushTRS(b.x, y, b.z, b.yaw);
      g.box(0, h / 2 - 0.3, 0, b.w, h + 0.6, b.d, color, { surf, ao: 0.2, skipBottom: true });
      g.pop();
      this.collider(b.x, y + h / 2, b.z, b.w, h, b.d, b.yaw);
    };
    const front = b.d / 2 + 0.04;
    const bw = (b.w - 1.4) / 7;
    switch (b.kind) {
      case 'house': {
        // a two-storey stone farmhouse: slate roof, a chimney at each end, a porch
        const h = 6.2;
        body(h, HOUSE, SURFACES.stone);
        g.pushTRS(b.x, y, b.z, b.yaw);
        g.gable(0, h, 0, b.d + 0.4, 3, b.w + 0.4, SLATE, HOUSE, Math.PI / 2, 0.35, SURFACES.slate, SURFACES.stone);
        for (const s of [-1, 1]) g.box(s * (b.w / 2 - 0.5), h + 2.6, 0, 0.9, 2.4, 1.2, 0xc8bca4, { surf: SURFACES.stone });
        g.pop();
        for (const s of [-1, 1]) for (const k of [0.5, 0.9]) box(f, s * (b.w / 2 - 0.5) + (k - 0.7) * 0.6, h + 3.9, 0, 0.22, 0.4, 0.22, 0xa8553a, SURFACES.plain);
        // windows: three up, two down either side of the door
        for (const u of [-4, 0, 4]) box(g, u, 4.4, front, 1.3, 1.4, 0.08, 0x2c3e5c, SURFACES.window, 0.35);
        for (const u of [-4, 4]) box(g, u, 1.7, front, 1.4, 1.4, 0.08, 0x2c3e5c, SURFACES.window, 0.35);
        // the door, a stone porch with a little slate roof
        box(g, 0, 1.1, front, 1.1, 2.2, 0.08, 0x2f5a44, SURFACES.wood);
        box(g, 0, 2.6, front + 0.7, 2.4, 0.2, 1.6, SLATE, SURFACES.slate);
        for (const s of [-1, 1]) box(g, s * 1.05, 1.25, front + 1.2, 0.3, 2.5, 0.3, HOUSE, SURFACES.stone);
        // white window frames and sills, close to
        for (const u of [-4, 0, 4]) box(f, u, 3.6, front + 0.06, 1.6, 0.12, 0.2, WHITE, SURFACES.paint);
        for (const u of [-4, 4]) box(f, u, 0.9, front + 0.06, 1.7, 0.12, 0.2, WHITE, SURFACES.paint);
        // a bench by the door and two milk churns
        box(f, 2.2, 0.45, front + 0.5, 1.6, 0.1, 0.45, WOOD, SURFACES.wood);
        for (const k of [0, 1]) {
          const u = -2 - k * 0.6;
          const lx = b.x + Math.sin(b.yaw) * (front + 0.6) + Math.cos(b.yaw) * u;
          const lz = b.z + Math.cos(b.yaw) * (front + 0.6) - Math.sin(b.yaw) * u;
          f.cylinder(lx, y + 0.42, lz, 0.22, 0.84, 8, 0xc8ccd0, 'y', 0xb0b4b8, 0.18, 0, SURFACES.steel);
        }
        this.lot(b.x, b.z, b.yaw, b.w, b.d, h + 3);
        break;
      }
      case 'barn': {
        // a long stone barn: big timber doors, a red tin roof, slit windows
        const h = 6.5;
        body(h, 0xc2b49a, SURFACES.stone);
        g.pushTRS(b.x, y, b.z, b.yaw);
        g.gable(0, h, 0, b.d + 0.6, 3.6, b.w + 0.6, 0x8a2e24, 0xc2b49a, Math.PI / 2, 0.4, SURFACES.metal, SURFACES.stone);
        g.pop();
        box(g, 0, 2.4, front, 4.6, 4.8, 0.1, 0x5a3424, SURFACES.wood);
        box(f, 0, 2.4, front + 0.06, 0.1, 4.8, 0.06, 0x3a2418, SURFACES.wood);
        box(f, 0, 2.4, front + 0.06, 4.4, 0.14, 0.06, 0x3a2418, SURFACES.wood);
        for (const u of [-5.5, -3.8, 3.8, 5.5]) box(g, u, 4, front, 0.25, 1.4, 0.06, 0x1e1a18, SURFACES.plain);
        // an owl hole up in the gable end
        box(f, 0, h + 1.6, 0, 0.5, 0.5, b.d + 0.02, 0x1e1a18, SURFACES.plain);
        this.lot(b.x, b.z, b.yaw, b.w, b.d, h + 3.6);
        break;
      }
      case 'hayBarn': {
        // an open-sided barn: steel posts, a curved roof, stacked bales inside
        const h = 6;
        g.pushTRS(b.x, y, b.z, b.yaw);
        for (const u of [-b.w / 2, 0, b.w / 2]) for (const v of [-b.d / 2, b.d / 2]) g.box(u, h / 2, v, 0.3, h, 0.3, 0x5a6a62, { surf: SURFACES.steel });
        // the roof: an arc across the depth, in five panels along the width
        const n = 6;
        for (let k = 0; k < n; k++) {
          const a0 = -0.9 + (k / n) * 1.8;
          const a1 = -0.9 + ((k + 1) / n) * 1.8;
          const r = b.d * 0.68;
          const p0 = new Vector3(-b.w / 2 - 0.4, h - 0.2 + (Math.cos(a0) - Math.cos(0.9)) * r, Math.sin(a0) * r);
          const p1 = new Vector3(-b.w / 2 - 0.4, h - 0.2 + (Math.cos(a1) - Math.cos(0.9)) * r, Math.sin(a1) * r);
          const q0 = p0.clone().setX(b.w / 2 + 0.4);
          const q1 = p1.clone().setX(b.w / 2 + 0.4);
          g.quad(p0, q0, q1, p1, 0x6a7a72, 0, false, SURFACES.metal);
          g.quad(p1, q1, q0, p0, 0x5a6a62, 0, false, SURFACES.metal);
        }
        // the bales: square bales stacked in a stepped pile, each its own block
        const bale = [0xc8ac5c, 0xbea254, 0xd0b466, 0xc4a65a];
        const cols = 7;
        for (let c = 0; c < cols; c++) {
          const layers = c < 3 ? 4 : c < 5 ? 3 : 2;
          for (let l = 0; l < layers; l++) {
            for (const v of [-b.d / 4 + 0.1, b.d / 4 - 0.1]) {
              g.box(-b.w / 2 + 0.7 + (c + 0.5) * bw, 0.4 + l * 0.8, v, bw - 0.06, 0.76, b.d / 2 - 0.4, bale[(c * 3 + l + (v > 0 ? 1 : 0)) % bale.length]!, { surf: SURFACES.fabric, skipBottom: l > 0 });
            }
          }
        }
        g.pop();
        // solid: the posts and the stack
        for (const u of [-b.w / 2, 0, b.w / 2]) {
          for (const v of [-b.d / 2, b.d / 2]) {
            const c = Math.cos(b.yaw);
            const s = Math.sin(b.yaw);
            this.collider(b.x + u * c + v * s, y + h / 2, b.z - u * s + v * c, 0.4, h, 0.4);
          }
        }
        // the stack: three steps, from four bales high down to two
        for (const [c0, c1, h] of [[0, 3, 3.2], [3, 5, 2.4], [5, 7, 1.6]] as const) {
          const u = -b.w / 2 + 0.7 + ((c0 + c1) / 2) * bw;
          this.collider(b.x + u * Math.cos(b.yaw), y + h / 2, b.z - u * Math.sin(b.yaw), (c1 - c0) * bw, h, b.d - 0.8, b.yaw);
        }
        this.lot(b.x, b.z, b.yaw, b.w, b.d, h + 2);
        break;
      }
      case 'stable': {
        // a timber stable block: four half doors, a slate roof and a clock turret
        const h = 3.2;
        body(h, 0x6a4a34, SURFACES.wood);
        g.pushTRS(b.x, y, b.z, b.yaw);
        g.gable(0, h, 0, b.d + 0.8, 1.8, b.w + 0.4, SLATE, 0x6a4a34, Math.PI / 2, 0.4, SURFACES.slate, SURFACES.wood);
        g.box(0, h + 2.1, 0, 1.2, 1.2, 1.2, WHITE, { surf: SURFACES.paint });
        g.gable(0, h + 2.7, 0, 1.5, 0.8, 1.5, SLATE, WHITE, 0, 0.05, SURFACES.slate);
        g.pop();
        box(f, 0, h + 2.2, 0.62, 0.7, 0.7, 0.04, 0xf2ece0, SURFACES.plain);
        for (let k = 0; k < 4; k++) {
          const u = -b.w / 2 + 1.75 + k * ((b.w - 3.5) / 3);
          box(g, u, 0.65, front, 1.3, 1.3, 0.08, 0x2f5a44, SURFACES.wood);
          box(g, u, 1.85, front, 1.3, 1.1, 0.06, 0x14110f, SURFACES.plain);
          box(f, u, 1.32, front + 0.06, 1.4, 0.1, 0.2, WHITE, SURFACES.paint);
          // a horse looking out of every other door
          if (k % 2 === 0) {
            box(f, u, 2.05, front + 0.35, 0.28, 0.32, 0.7, k === 0 ? 0x7a4a2a : 0xc8c4bc, SURFACES.plain);
            box(f, u, 2.22, front + 0.05, 0.1, 0.5, 0.2, 0x1e1814, SURFACES.plain);
          }
        }
        this.lot(b.x, b.z, b.yaw, b.w, b.d, h + 2);
        break;
      }
      case 'silo': {
        const h = 13;
        const r = b.w / 2;
        g.cylinder(b.x, y + h / 2 - 0.3, b.z, r, h + 0.6, 12, 0x8a9aa0, 'y', 0x8a9aa0, r, 0, SURFACES.metal);
        g.sphere(b.x, y + h, b.z, r, r * 0.55, r, 0x9aaab0, SURFACES.metal, 12, 3);
        for (const hh of [3, 6.5, 10]) f.cylinder(b.x, y + hh, b.z, r + 0.05, 0.16, 12, 0x6a7a80, 'y', 0x6a7a80, r + 0.05, 0, SURFACES.steel);
        // a ladder up the side facing the yard
        f.box(b.x - r - 0.1, y + h / 2, b.z, 0.06, h, 0.5, 0x5a6268, { surf: SURFACES.steel });
        this.collider(b.x, y + h / 2, b.z, r * 1.8, h, r * 1.8);
        this.lot(b.x, b.z, 0, b.w, b.d, h);
        break;
      }
    }
  }

  /** The yard's clutter: a muck heap, pallets, a log pile, a trough, a washing line, the vegetable patch. */
  private yard(): void {
    const y0 = (x: number, z: number) => this.ground(x, z);
    // the muck heap in the corner by the barn
    {
      const x = 28;
      const z = -600;
      this.g.at(x, z).sphere(x, y0(x, z) - 0.2, z, 3.2, 1.6, 2.4, 0x5a4430, SURFACES.plain, 8, 3);
      this.collider(x, y0(x, z) + 0.5, z, 4.4, 1.4, 3.4);
    }
    // pallets and a log pile against the yard's west wall
    for (let k = 0; k < 3; k++) {
      const x = -29.5;
      const z = -566 + k * 1.4;
      const y = y0(x, z);
      for (let l = 0; l < 3 - (k % 2); l++) this.g.at(x, z).box(x, y + 0.08 + l * 0.16, z, 1.2, 0.14, 1.2, 0xb08a58, { surf: SURFACES.wood });
    }
    {
      const x = -29.6;
      const z = -556;
      const y = y0(x, z);
      for (let row = 0; row < 3; row++) {
        for (let k = 0; k < 6 - row; k++) {
          this.fine.at(x, z).cylinder(x, y + 0.2 + row * 0.36, z - 1.1 + k * 0.4 + row * 0.2, 0.19, 1.8, 6, 0x7a5a3a, 'x', 0xc8a878, 0.19, 0, SURFACES.wood);
        }
      }
      this.g.at(x, z).box(x, y + 0.5, z, 1.8, 1, 2.4, 0x6a4a30, { surf: SURFACES.wood });
      this.collider(x, y + 0.6, z, 1.9, 1.2, 2.6);
    }
    // a water trough by the stable
    {
      const x = -4;
      const z = -551;
      const y = y0(x, z);
      this.g.at(x, z).box(x, y + 0.4, z, 2.4, 0.8, 0.9, 0xa8a090, { surf: SURFACES.stone });
      this.g.at(x, z).box(x, y + 0.76, z, 2.1, 0.06, 0.6, 0x4f8a9a, { surf: SURFACES.glass });
      this.collider(x, y + 0.4, z, 2.4, 0.8, 0.9);
    }
    // the washing line behind the house
    {
      const z0 = -598;
      const z1 = -591;
      const x = -28.5;
      const f = this.fine.at(x, z0);
      for (const z of [z0, z1]) f.box(x, y0(x, z) + 1.1, z, 0.1, 2.2, 0.1, WOOD_DARK, { surf: SURFACES.wood });
      const y = y0(x, (z0 + z1) / 2) + 2.05;
      f.box(x, y, (z0 + z1) / 2, 0.02, 0.02, z1 - z0, 0xe8e8e8, { surf: SURFACES.plain });
      const cloth = [0xd8412f, 0xf2ece0, 0x5b8fd8, 0xf4d68a, 0xf2ece0];
      cloth.forEach((c, k) => f.box(x, y - 0.4, z0 + 1 + k * 1.2, 0.03, 0.7, 0.8, c, { surf: SURFACES.fabric }));
    }
    // the vegetable patch beside the house
    {
      const x0 = -29;
      const x1 = -18;
      const z0 = -578;
      for (let k = 0; k < 5; k++) {
        const z = z0 + 0.7 + k * 1.15;
        const x = (x0 + x1) / 2;
        const y = y0(x, z);
        this.g.at(x, z).box(x, y + 0.08, z, x1 - x0 - 1, 0.2, 0.7, 0x6a5038, { surf: SURFACES.plain });
        for (let c = 0; c < 9; c++) this.fine.at(x, z).sphere(x0 + 1 + c * 1.1, y + 0.32, z, 0.32, 0.26, 0.32, k % 2 ? 0x5f9a3e : 0x7aa848, SURFACES.grass, 5, 3);
      }
    }
    // the lane's ruts out to the ring road, and the gateway's sign post
    {
      const l = FARM_LANE;
      for (const s of [-1, 1]) {
        const x = l.x + s * 1.1;
        const z = (l.z0 + l.z1) / 2;
        this.g.at(x, z).box(x, this.ground(x, z) + 0.03, z, 0.5, 0.06, l.z1 - l.z0, 0x8a7458, { surf: SURFACES.plain });
      }
      const sx = l.x + 5;
      const sz = l.z0 + 3;
      const sy = this.ground(sx, sz);
      const f = this.fine.at(sx, sz);
      f.box(sx, sy + 1, sz, 0.14, 2, 0.14, WOOD_DARK, { surf: SURFACES.wood });
      f.box(sx, sy + 1.7, sz - 0.12, 1.6, 0.5, 0.06, 0x2f5a44, { surf: SURFACES.wood });
      // a stand of eggs for sale by the gate
      this.g.at(sx, sz).box(sx + 1.6, sy + 0.5, sz, 1.2, 1, 0.6, WOOD, { surf: SURFACES.wood });
      this.g.at(sx, sz).gable(sx + 1.6, sy + 1.4, sz, 1.4, 0.4, 0.8, TILE, WOOD, Math.PI / 2, 0.08);
    }
  }

  // ---- the crops ----------------------------------------------------------------------

  /** Rows of wheat she can drive through (no colliders), tramlines every tenth row, a scarecrow. */
  private wheat(): void {
    const x0 = Math.min(...WHEAT.map((p) => p[0])) + 1.6;
    const x1 = Math.max(...WHEAT.map((p) => p[0])) - 1.6;
    const zFar = Math.min(...WHEAT.map((p) => p[1])) + 1.6;
    const zNear = Math.max(...WHEAT.map((p) => p[1])) - 1.6;
    let row = 0;
    for (let x = x0; x <= x1; x += 1.7, row++) {
      if (row % 10 === 5) continue;
      // the far corner is cut off on the diagonal
      const za = Math.max(zFar, -598 + 1.6 + Math.max(0, x - 152) + 0.6);
      // a clearing round the scarecrow
      const pieces: [number, number][] = Math.abs(x - SCARECROW.x) < 3 ? [[za, SCARECROW.z - 3], [SCARECROW.z + 3, zNear]] : [[za, zNear]];
      for (const [a, b] of pieces) {
        const n = Math.max(1, Math.round((b - a) / 14));
        for (let k = 0; k < n; k++) {
          const z = a + ((b - a) * (k + 0.5)) / n;
          const l = (b - a) / n + 0.05;
          const y = this.ground(x, z);
          this.g.at(x, z).box(x, y + 0.4 + this.rng.range(-0.04, 0.04), z, 1.6, 0.95, l, this.rng.pick([0xc8a44c, 0xcca850, 0xc4a04a]), { surf: SURFACES.fabric, taperX: 0.8, topColor: this.rng.pick([0xe0c46c, 0xdcbe66, 0xe4c872]), skipBottom: true });
        }
      }
    }
    // poppies along the near edge
    for (let k = 0; k < 40; k++) {
      const x = this.rng.range(x0, x1);
      const z = zNear + this.rng.range(-0.2, 1.2);
      this.fine.at(x, z).box(x, this.ground(x, z) + 0.75, z, 0.18, 0.08, 0.18, 0xd8302a, { surf: SURFACES.plain });
    }
    // the scarecrow: a post, a crossbar, an old coat, a sack head and a hat
    const { x, z } = SCARECROW;
    const y = this.ground(x, z);
    const g = this.g.at(x, z);
    g.box(x, y + 1.1, z, 0.12, 2.2, 0.12, WOOD_DARK, { surf: SURFACES.wood });
    g.box(x, y + 1.75, z, 1.9, 0.1, 0.1, WOOD_DARK, { surf: SURFACES.wood });
    g.box(x, y + 1.45, z, 0.7, 0.9, 0.36, 0x5a6a8a, { surf: SURFACES.fabric, taperX: 0.8 });
    for (const s of [-1, 1]) g.box(x + s * 0.65, y + 1.72, z, 0.6, 0.22, 0.24, 0x5a6a8a, { surf: SURFACES.fabric });
    g.sphere(x, y + 2.15, z, 0.26, 0.3, 0.26, 0xd8c08a, SURFACES.fabric, 6, 4);
    g.cylinder(x, y + 2.42, z, 0.36, 0.05, 8, 0x3a3028, 'y', 0x3a3028, 0.36, 0, SURFACES.fabric);
    g.cylinder(x, y + 2.55, z, 0.2, 0.26, 8, 0x3a3028, 'y', 0x3a3028, 0.18, 0, SURFACES.fabric);
    this.fine.at(x, z).box(x, y + 1.0, z, 0.5, 0.18, 0.3, 0xe2c470, { surf: SURFACES.fabric });
  }

  /** The hay meadow: cut grass lying in rows between the round bales. */
  private meadow(): void {
    const xs = MEADOW.map((p) => p[0]);
    const x0 = Math.min(...xs) + 4;
    const x1 = Math.max(...xs) - 4;
    for (let x = x0; x <= x1; x += 6.5) {
      // the far end follows the meadow's cut corner
      const zFar = x > 202 ? -575 + (x - 202) * (23 / 20) + 3 : -572;
      const zNear = -513;
      const n = Math.max(1, Math.round((zNear - zFar) / 12));
      for (let k = 0; k < n; k++) {
        const z = zFar + ((zNear - zFar) * (k + 0.5)) / n;
        const l = (zNear - zFar) / n + 0.05;
        this.g.at(x, z).box(x, this.ground(x, z) + 0.12, z, 1.1, 0.36, l, 0xc0c070, { surf: SURFACES.fabric, taperX: 0.5, skipBottom: true });
      }
    }
  }

  // ---- machines and turbines --------------------------------------------------------

  /** A tractor (and its trailer of square bales): parked, solid, not for driving. */
  private tractor(x: number, z: number, yaw: number, trailer: boolean): void {
    const y = this.ground(x, z);
    const g = this.g.at(x, z);
    const f = this.fine.at(x, z);
    g.pushTRS(x, y, z, yaw);
    // bonnet, body and cab
    g.box(0, 1.2, 1.2, 1.0, 0.9, 2.0, TRACTOR, { surf: SURFACES.paint, bevel: 0.06 });
    g.box(0, 1.15, -0.6, 1.2, 1.0, 1.6, TRACTOR, { surf: SURFACES.paint });
    g.box(0, 2.45, -0.7, 1.5, 1.5, 1.5, 0x9ab8c8, { surf: SURFACES.glass });
    g.box(0, 3.25, -0.7, 1.7, 0.12, 1.7, TRACTOR, { surf: SURFACES.paint });
    for (const [lx, lz] of [[-0.72, 0.02], [0.72, 0.02], [-0.72, -1.42], [0.72, -1.42]] as const) g.box(lx, 2.45, -0.7 + lz + 0.7, 0.08, 1.5, 0.08, 0x2a2a2a, { surf: SURFACES.steel });
    // wheels: big at the back, small at the front, cream hubs
    for (const s of [-1, 1]) {
      g.cylinder(s * 1.0, 0.85, -0.8, 0.85, 0.55, 12, 0x2a2826, 'x', 0x2a2826, 0.85, 0, SURFACES.plain);
      g.cylinder(s * 1.29, 0.85, -0.8, 0.34, 0.04, 8, CREAM, 'x', CREAM, 0.34, 0, SURFACES.paint);
      g.cylinder(s * 0.78, 0.5, 1.6, 0.5, 0.36, 10, 0x2a2826, 'x', 0x2a2826, 0.5, 0, SURFACES.plain);
      g.cylinder(s * 0.97, 0.5, 1.6, 0.2, 0.04, 8, CREAM, 'x', CREAM, 0.2, 0, SURFACES.paint);
      g.box(s * 1.0, 1.75, -0.8, 0.6, 0.08, 1.8, TRACTOR, { surf: SURFACES.paint });
    }
    g.pop();
    f.pushTRS(x, y, z, yaw);
    f.cylinder(0.35, 2.1, 1.7, 0.07, 1.2, 6, 0x2a2a2a, 'y', 0x2a2a2a, 0.07, 0, SURFACES.steel);
    f.box(0, 1.25, 2.22, 0.8, 0.4, 0.04, 0x1e1e1e, { surf: SURFACES.plain });
    for (const s of [-1, 1]) f.box(s * 0.35, 1.5, 2.22, 0.18, 0.12, 0.04, 0xfff2c0, { surf: SURFACES.plain, glow: 0.4 });
    f.pop();
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    this.collider(x + s * 0.2, y + 1.4, z + c * 0.2, 2.6, 2.8, 4.4, yaw);
    if (!trailer) return;
    // the trailer behind, a flatbed with a load of square bales
    const tz = -4.6;
    g.pushTRS(x, y, z, yaw);
    g.box(0, 1.0, tz, 2.4, 0.18, 4.6, 0x7a3a2a, { surf: SURFACES.wood });
    for (const sx of [-1, 1]) g.cylinder(sx * 1.05, 0.48, tz, 0.48, 0.35, 10, 0x2a2826, 'x', 0x2a2826, 0.48, 0, SURFACES.plain);
    g.box(0, 0.75, tz + 2.9, 0.12, 0.12, 1.4, 0x3a3a3a, { surf: SURFACES.steel });
    for (let l = 0; l < 2; l++) for (let k = 0; k < 4; k++) for (const sx of [-0.6, 0.6]) g.box(sx, 1.35 + l * 0.5, tz - 1.7 + k * 1.1, 1.1, 0.48, 1.0, l ? 0xdcc272 : 0xd2b462, { surf: SURFACES.fabric });
    g.pop();
    this.collider(x + s * tz, y + 1.3, z + c * tz, 2.5, 1.8, 4.7, yaw);
  }

  /** A wind turbine on the ridge: a white tower, a nacelle, and a rotor that turns (instanced). */
  private turbine(x: number, z: number): void {
    let base = Infinity;
    for (const [dx, dz] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]] as const) base = Math.min(base, this.ground(x + dx, z + dz));
    const g = this.g.at(x, z);
    const H = TURBINE.tower;
    g.cylinder(x, base + 0.4, z, 3.2, 1.6, 10, 0xb8b4aa, 'y', 0xc8c4ba, 3.2, 0, SURFACES.concrete);
    g.cylinder(x, base + 1 + H / 2, z, 1.7, H, 10, 0xeef0f0, 'y', 0xeef0f0, 1.05, 0, SURFACES.paint);
    // the nacelle, its nose towards the Downs
    g.box(x, base + 1 + H + 0.4, z + 0.8, 2.3, 2.3, 6.2, 0xe8eaea, { surf: SURFACES.paint, bevel: 0.3 });
    this.fine.at(x, z).box(x, base + 1 + H + 1.6, z - 1.4, 0.6, 0.3, 0.6, 0xd8302a, { surf: SURFACES.plain, glow: 0.5 });
    this.collider(x, base + 1 + H / 2, z, 2.6, H, 2.6);
    this.hubs.push({ x, y: base + 1 + H + 0.4, z: z + 4.2, phase: this.rng.next() * Math.PI * 2, speed: 0.9 + this.rng.next() * 0.35 });
  }
}

/** One rotor: a nose cone and three tapered blades, turning about z. */
function rotorGeometry(): BufferGeometry {
  const g = new GeoBuilder();
  g.cylinder(0, 0, 0.3, 1.0, 1.6, 10, 0xeef0f0, 'z', 0xeef0f0, 0.25, 0, SURFACES.paint);
  const R = TURBINE.rotor;
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    g.push(new Matrix4().makeRotationZ(a));
    g.box(0, R / 2 + 0.6, 0, 1.2, R, 0.22, 0xf4f6f6, { surf: SURFACES.paint, taperX: 0.3 });
    g.pop();
  }
  return g.build();
}
