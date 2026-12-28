// Wildacre Zoo, built from zooPlan.ts: the hedge round it and the main gate,
// the plaza with its shops and fountain, the car park, the walks with their
// lamps and benches, every pen's fence, pools, rocks, perches, shelters and
// trees, the buildings, the aviary dome and the Safari Plains gates. All of
// it merges into big tiles like Highwater (a handful of draw calls); the
// small things go in a second set of tiles that is only drawn close to, and
// the glass in pens' viewing walls and the aviary's net is one see-through
// mesh. Every solid thing gets a box collider. The animals are in
// zooAnimals.ts.

import { DoubleSide, Group, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { groundDistance } from '../core/lod';
import { GROUPS, RAPIER, type Physics } from '../core/physics';
import { Rng } from '../core/rng';
import type { Lot } from './buildings';
import { ChunkBuilder, GeoBuilder, SURFACES, type Surface } from './geo';
import { NODES, SEED } from './layout';
import { worldMaterial } from './materials';
import type { Road, RoadNetwork } from './roads';
import type { Terrain } from './terrain';
import { ZooSigns } from './zooSigns';
import {
  AVIARY,
  FLOOR_TINT,
  penOutline,
  PENS,
  penTrees,
  ZOO_BUILDINGS,
  ZOO_CAR_PARK,
  ZOO_GATE,
  ZOO_PLAZA,
  ZOO_WALKS,
  type Fence,
  type Pen,
  type PenProp,
  type Perch,
  type Pool,
  type Side,
  type TreeKind,
  type ZooBuilding,
} from './zooPlan';

/** Small things (benches, bins, wires, flowers) are drawn only this close. */
/** Small things are drawn within this (Medium); the City scales it with the fog. */
const DETAIL_RANGE = 190;
/** How far the hedge round the zoo stands in from the ring road's middle. */
const HEDGE_IN = 5.5 + 3.2 + 0.9;
const STONE = 0xd8d0bf;
const STEEL = 0x3a4a44;
const WOOD = 0x8a6040;
const WOOD_DARK = 0x6a4a32;
const HEDGE = 0x4f7a3a;
const PAVING = 0xd8ccb0;
const ROCK = [0x9c8f80, 0x8f8476, 0xa89a88, 0x847a6e];

const LABELS = ['TRUNK AND TAIL', 'THE WATERING HOLE', 'ICE CREAM', 'SNACKS', 'ELEPHANT HOUSE', 'REPTILE HOUSE', 'WILDACRE FARM', 'TOILETS'];

export class Zoo {
  readonly root = new Group();
  /** Building footprints, for the maps. */
  readonly lots: Lot[] = [];
  /** The hedge round the zoo (an outline, for the animals and the tests). */
  readonly boundary: [number, number][] = [];
  /** Where cars wait in the car park. */
  readonly parking: { x: number; z: number; yaw: number }[] = [];
  readonly signs: ZooSigns;
  private g = new ChunkBuilder(120);
  private fine = new ChunkBuilder(120);
  private glass = new GeoBuilder();
  private body: RAPIER.RigidBody;
  private rng = new Rng(SEED ^ 0x200);
  private detail: Mesh[] = [];
  private tiles: Mesh[] = [];
  private viewDistance = Infinity;
  private fountain: Mesh | null = null;
  private t = 0;
  private lastCull = { x: 1e9, z: 1e9 };
  private detailRange = DETAIL_RANGE;

  constructor(
    private physics: Physics,
    private terrain: Terrain,
    roads: RoadNetwork,
  ) {
    this.body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    this.signs = new ZooSigns(PENS, LABELS, (ctx, x, y, s) => drawPlan(ctx, x, y, s));
    const ring = roads.roads.find((r) => r.def.name === 'Wildacre Ring');
    if (ring) this.hedge(ring);
    this.gate();
    this.plaza();
    this.carPark();
    this.walks();
    for (const p of PENS) this.pen(p);
    for (const b of ZOO_BUILDINGS) this.building(b);
    this.aviary();
    for (const r of roads.roads) if (r.def.name === 'Safari Trail') this.safariGates(r);
    this.mapBoards();
    const mat = worldMaterial();
    for (const m of this.g.meshes(mat)) {
      m.castShadow = true;
      m.receiveShadow = true;
      m.geometry.computeBoundingBox();
      this.tiles.push(m);
      this.root.add(m);
    }
    for (const m of this.fine.meshes(mat)) {
      m.castShadow = true;
      m.receiveShadow = true;
      this.detail.push(m);
      this.root.add(m);
    }
    if (this.glass.vertexCount) {
      const gm = new MeshStandardMaterial({
        color: 0xcfe8f0,
        transparent: true,
        opacity: 0.22,
        roughness: 0.05,
        metalness: 0.3,
        depthWrite: false,
        side: DoubleSide,
      });
      const glass = new Mesh(this.glass.build(), gm);
      glass.name = 'zoo glass';
      glass.renderOrder = 2;
      this.detail.push(glass);
      this.root.add(glass);
    }
    const sm = this.signs.build();
    if (sm) {
      this.detail.push(sm);
      this.root.add(sm);
    }
    this.root.name = 'zoo';
  }

  /** The fountain's water, and the small things drawn only close to. `x`, `z`: the camera. */
  update(dt: number, x: number, z: number, zoom = 1): void {
    this.t += dt;
    if (this.fountain) this.fountain.scale.y = 1 + 0.12 * Math.sin(this.t * 3.1) + 0.05 * Math.sin(this.t * 7.3);
    this.signs.update();
    if (Math.hypot(x - this.lastCull.x, z - this.lastCull.z) < 5) return;
    this.lastCull = { x, z };
    const range = this.detailRange * zoom;
    for (const m of this.detail) {
      const s = m.geometry.boundingSphere;
      if (!s) continue;
      m.visible = Math.hypot(s.center.x - x, s.center.z - z) - s.radius < range;
    }
    // past the fog's far distance (zoomed in or not) it is all fog: from the
    // old town's beach the island's far tiles are in the camera's reach but not in sight
    const far = this.viewDistance + 20;
    for (const m of this.tiles) {
      const b = m.geometry.boundingBox;
      if (b) m.visible = groundDistance(b, x, z) < far;
    }
  }

  /** The fog's far distance: small things are drawn out to under a third of it (126 m on Low, 192 on Medium). */
  setViewDistance(d: number): void {
    this.viewDistance = d;
    this.detailRange = Math.min(240, Math.max(110, d * 0.3));
    this.lastCull = { x: 1e9, z: 1e9 };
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

  private solid(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, surf: Surface = SURFACES.plain, yaw = 0, bevel = 0): void {
    this.g.at(x, z).box(x, y, z, sx, sy, sz, color, { surf, bevel }, yaw);
    this.collider(x, y, z, sx, sy, sz, yaw);
  }

  private lot(x: number, z: number, yaw: number, w: number, d: number, h: number): void {
    const y = this.ground(x, z);
    this.lots.push({ x, z, yaw, w, d, y0: y, yb: y - 0.5, district: 'zoo', street: false, floors: 1, height: h });
  }

  /** A run of fence (or wall, or hedge) from a to b, with a collider wall the whole way. */
  private run(ax: number, az: number, bx: number, bz: number, kind: Fence | 'hedge', colliderH = 2.7): void {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.3) return;
    const ux = (bx - ax) / len;
    const uz = (bz - az) / len;
    const yaw = Math.atan2(ux, uz);
    const mx = (ax + bx) / 2;
    const mz = (az + bz) / 2;
    const my = this.ground(mx, mz);
    const g = this.g.at(mx, mz);
    const f = this.fine.at(mx, mz);
    const posts = (step: number, w: number, h: number, color: number, surf: Surface, gb: GeoBuilder) => {
      const n = Math.max(1, Math.round(len / step));
      for (let k = 0; k <= n; k++) {
        const px = ax + ux * (len * k) / n;
        const pz = az + uz * (len * k) / n;
        gb.box(px, this.ground(px, pz) + h / 2, pz, w, h, w, color, { surf }, yaw);
      }
    };
    switch (kind) {
      case 'wire':
        // far off, only the top rail shows
        posts(4.4, 0.13, 2.8, STEEL, SURFACES.steel, f);
        g.box(mx, my + 2.78, mz, 0.08, 0.08, len, STEEL, { surf: SURFACES.steel }, yaw);
        for (const h of [0.3, 0.8, 1.3, 1.8, 2.3]) f.box(mx, my + h, mz, 0.03, 0.03, len, 0x6a7a74, { surf: SURFACES.steel }, yaw);
        break;
      case 'glass': {
        g.box(mx, my + 0.45, mz, 0.4, 0.9, len, STONE, { surf: SURFACES.stone, topColor: 0xe6dfd0 }, yaw);
        posts(3.2, 0.1, 2.55, STEEL, SURFACES.steel, f);
        f.box(mx, my + 2.52, mz, 0.12, 0.08, len, STEEL, { surf: SURFACES.steel }, yaw);
        this.glass.box(mx, my + 1.7, mz, 0.04, 1.6, len, 0xffffff, { surf: SURFACES.glass }, yaw);
        break;
      }
      case 'rail':
        posts(2.8, 0.16, 1.3, WOOD_DARK, SURFACES.wood, f);
        g.box(mx, my + 1.22, mz, 0.08, 0.12, len, WOOD, { surf: SURFACES.wood }, yaw);
        for (const h of [0.45, 0.85]) f.box(mx, my + h, mz, 0.08, 0.12, len, WOOD, { surf: SURFACES.wood }, yaw);
        break;
      case 'wall':
        g.box(mx, my + 0.8, mz, 0.6, 1.6, len, STONE, { surf: SURFACES.stone, topColor: 0xe6dfd0 }, yaw);
        g.box(mx, my + 1.66, mz, 0.8, 0.14, len, 0xc8bfae, { surf: SURFACES.stone }, yaw);
        break;
      case 'hedge':
        g.box(mx, my + 1.1, mz, 1.1, 2.2, len + 0.4, HEDGE, { surf: SURFACES.grass, bevel: 0.2, topColor: 0x5f8a44 }, yaw);
        break;
      case 'none':
        return;
    }
    this.collider(mx, my + colliderH / 2, mz, kind === 'hedge' ? 1.1 : 0.4, colliderH, len, yaw);
  }

  // ---- the hedge, the gate, the plaza, the car park --------------------------------

  /**
   * A tall hedge round the zoo just inside the ring road's pavement, with a
   * gap for the main gate and one for each end of the Safari Trail.
   */
  private hedge(ring: Road): void {
    const pts = ring.pts;
    // which side of the road is the zoo? the side the middle of the island is on
    const cx = 555;
    const cz = 262;
    const p0 = pts[0]!;
    const side = (-p0.tz * (cx - p0.x) + p0.tx * (cz - p0.z)) > 0 ? 1 : -1;
    const gaps: [number, number, number][] = [
      [ZOO_GATE.x, ZOO_GATE.z, ZOO_GATE.w / 2 + 1],
      [NODES.zs1![0] - HEDGE_IN, NODES.zs1![1], 9],
      [NODES.zs2![0] - HEDGE_IN, NODES.zs2![1], 9],
    ];
    const line: [number, number][] = [];
    for (let i = 0; i < pts.length; i += 2) {
      const p = pts[i]!;
      line.push([p.x - p.tz * HEDGE_IN * side, p.z + p.tx * HEDGE_IN * side]);
    }
    this.boundary.push(...line);
    // long straight runs as one piece: drop the points a straight line passes through
    const runs: [number, number][] = [line[0]!];
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = runs[runs.length - 1]!;
      const [bx, bz] = line[i]!;
      const next = line[(i + 1) % line.length]!;
      const turn = Math.abs(Math.atan2(Math.sin(Math.atan2(next[0] - bx, next[1] - bz) - Math.atan2(bx - ax, bz - az)), Math.cos(Math.atan2(next[0] - bx, next[1] - bz) - Math.atan2(bx - ax, bz - az))));
      const gapNear = gaps.some(([gx, gz, r]) => Math.hypot(bx - gx, bz - gz) < r + 6);
      if (turn > 0.05 || gapNear || Math.hypot(next[0] - ax, next[1] - az) > 24) runs.push([bx, bz]);
    }
    for (let i = 0; i < runs.length; i++) {
      const [ax, az] = runs[i]!;
      const [bx, bz] = runs[(i + 1) % runs.length]!;
      const mx = (ax + bx) / 2;
      const mz = (az + bz) / 2;
      if (gaps.some(([gx, gz, r]) => Math.hypot(mx - gx, mz - gz) < r)) continue;
      this.run(ax, az, bx, bz, 'hedge', 2.4);
    }
  }

  /** The main gate: two stone towers, an arch with the zoo's name, a giraffe and an elephant on top, ticket booths. */
  private gate(): void {
    const { x, z, w } = ZOO_GATE;
    const y = this.ground(x, z);
    const g = this.g.at(x, z);
    for (const sx of [-1, 1]) {
      const px = x + sx * (w / 2 - 1.5);
      // a tower with a cap
      this.solid(px, y + 4.5, z, 3, 9, 3, 0xe8dcc4, SURFACES.stone, 0, 0.15);
      g.box(px, y + 9.25, z, 3.6, 0.5, 3.6, 0xc8674a, { surf: SURFACES.roofTile });
      g.gable(px, y + 9.5, z, 3.6, 1.6, 3.6, 0xc8674a, 0xe8dcc4, 0, 0.1);
      // ticket booth against it, its window on the road side
      const bx = x + sx * (w / 2 - 4.6);
      this.solid(bx, y + 1.4, z + 1.2, 3.2, 2.8, 3.4, 0x5fb8a5, SURFACES.paint);
      g.box(bx, y + 2.95, z + 1.2, 3.8, 0.3, 4, 0xf6e7c8, { surf: SURFACES.paint });
      g.box(bx, y + 1.7, z - 0.52, 2.2, 1, 0.06, 0x2c3e5c, { surf: SURFACES.window, glow: 0.4 });
      // turnstiles
      for (const k of [0, 1]) this.fine.at(bx, z).box(bx + sx * (k * 1.2 - 2.2), y + 0.5, z + 3.6, 0.3, 1, 0.9, 0xb8b8b0, { surf: SURFACES.steel });
    }
    // the arch: a beam between the towers, the board on both faces
    const span = w - 3;
    g.box(x, y + 8.2, z, span, 1.6, 1.2, 0x1c3f5c, { surf: SURFACES.paint, bevel: 0.1 });
    g.box(x, y + 7.3, z, span, 0.25, 1.4, 0xf4d68a, { surf: SURFACES.paint });
    for (const fz of [-1, 1]) this.signs.add(new Vector3(x, y + 8.25, z + fz * 0.62), 0, fz, 15, 2.8, this.signs.gate);
    // a giraffe and an elephant in bronze on the arch
    const bronze = 0x8a6a3a;
    const gx = x - 5;
    const top = y + 9;
    g.box(gx, top + 1.2, z, 0.7, 0.8, 1.6, bronze, { surf: SURFACES.metal });
    for (const [lx, lz] of [[-0.25, -0.6], [0.25, -0.6], [-0.25, 0.6], [0.25, 0.6]] as const) g.box(gx + lx, top + 0.4, z + lz, 0.18, 0.8, 0.18, bronze, { surf: SURFACES.metal });
    g.beam(new Vector3(gx, top + 1.4, z + 0.6), new Vector3(gx, top + 3.4, z + 1.2), 0.3, 0.3, bronze, { surf: SURFACES.metal });
    g.box(gx, top + 3.5, z + 1.45, 0.3, 0.34, 0.7, bronze, { surf: SURFACES.metal });
    const ex = x + 5;
    g.box(ex, top + 1.4, z, 1.6, 1.3, 2.4, bronze, { surf: SURFACES.metal, bevel: 0.2 });
    for (const [lx, lz] of [[-0.55, -0.8], [0.55, -0.8], [-0.55, 0.8], [0.55, 0.8]] as const) g.box(ex + lx, top + 0.4, z + lz, 0.45, 0.8, 0.45, bronze, { surf: SURFACES.metal });
    g.box(ex, top + 1.7, z + 1.45, 1.2, 1.1, 0.9, bronze, { surf: SURFACES.metal, bevel: 0.15 });
    for (const sx of [-1, 1]) g.box(ex + sx * 0.75, top + 1.8, z + 1.4, 0.12, 1, 0.9, bronze, { surf: SURFACES.metal });
    g.beam(new Vector3(ex, top + 1.4, z + 1.9), new Vector3(ex, top + 0.6, z + 2.2), 0.28, 0.28, bronze, { surf: SURFACES.metal });
    this.lot(x, z, 0, w, 3, 9);
  }

  /** Paving, a fountain with a giraffe in it, flags, flower beds, benches and lamps. */
  private plaza(): void {
    const P = ZOO_PLAZA;
    // paving in big slabs, so it follows the ground
    for (let x = P.x0; x < P.x1; x += 20) {
      for (let z = P.z0; z < P.z1; z += 22) {
        const w = Math.min(20, P.x1 - x);
        const d = Math.min(22, P.z1 - z);
        const sx = x + w / 2;
        const sz = z + d / 2;
        this.g.at(sx, sz).box(sx, this.ground(sx, sz) + 0.04, sz, w + 0.02, 0.16, d + 0.02, PAVING, { surf: SURFACES.pavement });
      }
    }
    // from the gate to the plaza, over the hedge line
    this.g.at(ZOO_GATE.x, ZOO_GATE.z).box(ZOO_GATE.x, this.ground(ZOO_GATE.x, ZOO_GATE.z) + 0.04, (ZOO_GATE.z + P.z0) / 2 - 1, ZOO_GATE.w - 3, 0.16, P.z0 - ZOO_GATE.z + 6, PAVING, { surf: SURFACES.pavement });
    // the fountain: a basin, water, and a giraffe statue
    const fx = ZOO_GATE.x;
    const fz = 126;
    const fy = this.ground(fx, fz);
    const g = this.g.at(fx, fz);
    g.cylinder(fx, fy + 0.2, fz, 8.4, 0.3, 24, 0xb8a58a, 'y', 0xb8a58a, 8.4, 0, SURFACES.cobble);
    g.cylinder(fx, fy + 0.45, fz, 6, 0.9, 24, 0xcfc6b4, 'y', 0xcfc6b4, 6, 0, SURFACES.stone);
    this.collider(fx, fy + 0.45, fz, 10.4, 0.9, 10.4);
    g.cylinder(fx, fy + 0.86, fz, 5.5, 0.06, 24, 0x4f9ab8, 'y', 0x4f9ab8, 5.5, 0, SURFACES.glass);
    const bronze = 0x8a6a3a;
    g.box(fx, fy + 2.4, fz, 0.9, 1.1, 2.2, bronze, { surf: SURFACES.metal, bevel: 0.1 });
    for (const [lx, lz] of [[-0.3, -0.8], [0.3, -0.8], [-0.3, 0.8], [0.3, 0.8]] as const) g.box(fx + lx, fy + 1.4, fz + lz, 0.22, 1.6, 0.22, bronze, { surf: SURFACES.metal });
    g.beam(new Vector3(fx, fy + 2.6, fz - 0.9), new Vector3(fx, fy + 5.6, fz - 1.8), 0.4, 0.4, bronze, { surf: SURFACES.metal });
    g.box(fx, fy + 5.8, fz - 2.1, 0.4, 0.45, 0.95, bronze, { surf: SURFACES.metal });
    this.collider(fx, fy + 2.4, fz, 1.2, 4, 2.4);
    // a spout of water from its mouth, which bobs (update)
    const jet = new GeoBuilder();
    jet.cylinder(0, 1.5, 0, 0.18, 3, 6, 0xd8f0ff, 'y', 0xd8f0ff, 0.05, 0.25, SURFACES.plain);
    jet.sphere(0, 0, 0, 1.4, 0.25, 1.4, 0xd8f0ff, SURFACES.plain, 8, 3, 0.5, 0.25);
    const water = new Mesh(jet.build(), worldMaterial());
    water.position.set(fx, fy + 0.9, fz - 3.2);
    water.name = 'zoo fountain';
    this.fountain = water;
    this.root.add(water);
    // flags along the gate side
    const flagCols = [0xd8412f, 0xf2932e, 0xf4d68a, 0x5fb8a5, 0x1c3f5c, 0x8fb466];
    for (let k = 0; k < 6; k++) {
      const x = P.x0 + 8 + k * 6.4 + (k >= 3 ? 26 : 0);
      if (x > P.x1 - 4) break;
      const z = P.z0 + 3;
      const gy = this.ground(x, z);
      const f = this.fine.at(x, z);
      f.box(x, gy + 4, z, 0.14, 8, 0.14, 0xe8e8e8, { surf: SURFACES.steel });
      f.box(x + 0.9, gy + 7.2, z, 1.7, 1.1, 0.04, flagCols[k]!, { surf: SURFACES.fabric });
      this.collider(x, gy + 4, z, 0.2, 8, 0.2);
    }
    // flower beds round the fountain, benches facing it
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
      const bx = fx + Math.sin(a) * 13;
      const bz = fz + Math.cos(a) * 11;
      if (Math.abs(bx - fx) < 7 && bz < fz) continue;
      if (k % 2 === 0) this.flowerBed(bx, bz, 3.6, 1.6, a);
      else this.bench(bx, bz, a + Math.PI);
    }
    for (const [lx, lz] of [[P.x0 + 2, P.z0 + 2], [P.x1 - 2, P.z0 + 2], [P.x0 + 2, P.z1 - 2], [P.x1 - 2, P.z1 - 2], [fx - 16, fz], [fx + 16, fz]] as const) this.lamp(lx, lz);
    this.palm(P.x0 + 5, P.z1 - 5);
    this.palm(P.x1 - 5, P.z1 - 5);
    this.palm(fx - 22, fz - 12);
    this.palm(fx + 22, fz - 12);
    this.bin(fx - 9, fz - 8);
    this.bin(fx + 9, fz + 8);
  }

  /** Tarmac with painted bays, and a low hedge between it and the plaza. */
  private carPark(): void {
    const C = ZOO_CAR_PARK;
    const cx = (C.x0 + C.x1) / 2;
    const cz = (C.z0 + C.z1) / 2;
    const y = this.ground(cx, cz);
    const g = this.g.at(cx, cz);
    g.box(cx, y + 0.04, cz, C.x1 - C.x0 + 2, 0.16, C.z1 - C.z0, 0x55555a, { surf: SURFACES.asphalt });
    // two rows of bays, nose in to the middle
    const f = this.fine.at(cx, cz);
    for (let k = 0; k < 6; k++) {
      const z = C.z0 + 3 + k * 4.6;
      if (z > C.z1 - 2) break;
      for (const x of [C.x0 + 0.2, C.x1 - 5.8]) f.box(x + 2.8, y + 0.13, z, 5.6, 0.02, 0.14, 0xf6f1e4, { surf: SURFACES.plain });
      if (k < 5) {
        this.parking.push({ x: C.x0 + 3.2, z: z + 2.3, yaw: -Math.PI / 2 });
        this.parking.push({ x: C.x1 - 3.2, z: z + 2.3, yaw: Math.PI / 2 });
      }
    }
    // a pay machine, a sign post, and a little hedge to the north
    this.solid(C.x1 - 1, y + 0.9, C.z0 + 1, 0.6, 1.8, 0.5, 0x1c3f5c, SURFACES.paint);
    for (let x = C.x0 + 1; x < C.x1 - 1; x += 6) this.g.at(x, C.z0).box(x + 3, this.ground(x, C.z0) + 0.5, C.z0 - 0.6, 6, 1, 0.9, HEDGE, { surf: SURFACES.grass, bevel: 0.2 });
    this.collider(cx, y + 0.5, C.z0 - 0.6, C.x1 - C.x0, 1, 0.9);
  }

  // ---- the walks --------------------------------------------------------------------

  /** Paving with kerbs either side, lamps, benches, bins and trees along them. */
  private walks(): void {
    let along = 0;
    for (const walk of ZOO_WALKS) {
      for (let k = 0; k + 1 < walk.pts.length; k++) {
        const [ax, az] = walk.pts[k]!;
        const [bx, bz] = walk.pts[k + 1]!;
        const len = Math.hypot(bx - ax, bz - az);
        const ux = (bx - ax) / len;
        const uz = (bz - az) / len;
        const yaw = Math.atan2(ux, uz);
        // in pieces of up to 12 m so the paving follows the ground
        const n = Math.max(1, Math.ceil(len / 12));
        for (let i = 0; i < n; i++) {
          const s0 = (len * i) / n;
          const s1 = (len * (i + 1)) / n;
          const mx = ax + ux * (s0 + s1) / 2;
          const mz = az + uz * (s0 + s1) / 2;
          const my = this.ground(mx, mz);
          this.g.at(mx, mz).box(mx, my + 0.04, mz, walk.w, 0.16, s1 - s0 + (k + 1 < walk.pts.length - 1 || i < n - 1 ? walk.w * 0.5 : 0.02), PAVING, { surf: SURFACES.pavement }, yaw);
          if (walk.w >= 7) {
            for (const sd of [-1, 1]) {
              const ex = mx + uz * (walk.w / 2 + 0.15) * sd;
              const ez = mz - ux * (walk.w / 2 + 0.15) * sd;
              this.fine.at(ex, ez).box(ex, this.ground(ex, ez) + 0.1, ez, 0.3, 0.2, s1 - s0 + 0.02, 0xe9dfcb, { surf: SURFACES.stone }, yaw);
            }
          }
        }
        if (walk.w < 7) continue;
        // lamps every 26 m, a bench or a bin between, a tree now and then
        for (let s = 8; s < len - 4; s += 13) {
          along++;
          const sd = along % 2 ? 1 : -1;
          const off = walk.w / 2 + 0.9;
          const px = ax + ux * s + uz * off * sd;
          const pz = az + uz * s - ux * off * sd;
          if (this.blocked(px, pz)) continue;
          if (along % 2 === 0) this.lamp(px, pz);
          else if (along % 3 === 0) this.bench(px, pz, yaw + (sd > 0 ? -Math.PI / 2 : Math.PI / 2));
          else this.bin(px, pz);
        }
      }
    }
  }

  /** Is (x, z) inside a pen, a building, the plaza's fountain or a walk's paving? */
  private blocked(x: number, z: number): boolean {
    for (const p of PENS) {
      const [x0, z0, x1, z1] = p.rect;
      if (x > x0 - 0.8 && x < x1 + 0.8 && z > z0 - 0.8 && z < z1 + 0.8) return true;
    }
    for (const b of ZOO_BUILDINGS) {
      const r = Math.max(b.w, b.d) / 2 + 1;
      if (Math.abs(x - b.x) < r && Math.abs(z - b.z) < r) return true;
    }
    return false;
  }

  // ---- small furniture -------------------------------------------------------------

  private lamp(x: number, z: number): void {
    const y = this.ground(x, z);
    const f = this.fine.at(x, z);
    f.cylinder(x, y + 0.25, z, 0.16, 0.5, 6, 0x1c3f5c, 'y', 0x1c3f5c, 0.12, 0, SURFACES.metal);
    f.cylinder(x, y + 2.3, z, 0.07, 4.2, 6, 0x1c3f5c, 'y', 0x1c3f5c, 0.06, 0, SURFACES.metal);
    f.box(x, y + 4.5, z, 0.5, 0.5, 0.5, 0xffe7b0, { surf: SURFACES.lamp, glow: -0.22 });
    f.box(x, y + 4.82, z, 0.62, 0.14, 0.62, 0x1c3f5c, { surf: SURFACES.metal });
    this.collider(x, y + 2.3, z, 0.2, 4.6, 0.2);
  }

  private bench(x: number, z: number, yaw: number): void {
    const y = this.ground(x, z);
    const f = this.fine.at(x, z);
    f.pushTRS(x, y, z, yaw);
    f.box(0, 0.45, 0, 1.8, 0.08, 0.5, WOOD, { surf: SURFACES.wood });
    f.box(0, 0.78, -0.24, 1.8, 0.4, 0.06, WOOD, { surf: SURFACES.wood });
    for (const sx of [-0.75, 0.75]) f.box(sx, 0.22, 0, 0.08, 0.44, 0.48, 0x2b3240, { surf: SURFACES.steel });
    f.pop();
    this.collider(x, y + 0.45, z, 1.8, 0.9, 0.6, yaw);
  }

  private bin(x: number, z: number): void {
    const y = this.ground(x, z);
    this.fine.at(x, z).cylinder(x, y + 0.5, z, 0.32, 1, 8, 0x2e4a3a, 'y', 0x1f3328, 0.3, 0, SURFACES.metal);
    this.collider(x, y + 0.5, z, 0.6, 1, 0.6);
  }

  private flowerBed(x: number, z: number, w: number, d: number, yaw: number): void {
    const y = this.ground(x, z);
    const g = this.g.at(x, z);
    g.box(x, y + 0.3, z, w, 0.6, d, 0xc8bfae, { surf: SURFACES.stone }, yaw);
    g.box(x, y + 0.62, z, w - 0.3, 0.08, d - 0.3, 0x5a4030, { surf: SURFACES.plain }, yaw);
    const cols = [0xd8412f, 0xf4d68a, 0xe8a49a, 0xffffff, 0xb48cff, 0xf2932e];
    const f = this.fine.at(x, z);
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    for (let i = 0; i < 10; i++) {
      const lx = this.rng.range(-w / 2 + 0.4, w / 2 - 0.4);
      const lz = this.rng.range(-d / 2 + 0.3, d / 2 - 0.3);
      const px = x + lx * c + lz * s;
      const pz = z - lx * s + lz * c;
      f.box(px, y + 0.8, pz, 0.28, 0.3, 0.28, this.rng.pick(cols), { surf: SURFACES.plain });
      f.box(px, y + 0.7, pz, 0.36, 0.14, 0.36, 0x4f8a3a, { surf: SURFACES.grass });
    }
    this.collider(x, y + 0.3, z, w, 0.6, d, yaw);
  }

  // ---- trees ------------------------------------------------------------------------

  private tree(kind: TreeKind, x: number, z: number, scale = 1, collide = true): void {
    const y = this.ground(x, z) - 0.1;
    const g = this.g.at(x, z);
    const rng = this.rng;
    const s = scale * rng.range(0.85, 1.2);
    const leaf = (base: number) => rng.pick([base, base + 0x081008, base - 0x060a04]);
    switch (kind) {
      case 'oak':
      case 'jungle': {
        const h = (kind === 'jungle' ? 5.5 : 3.2) * s;
        g.cylinder(x, y + h / 2, z, 0.32 * s, h, 5, 0x6a4a32, 'y', 0x6a4a32, 0.22 * s, 0, SURFACES.wood);
        const c = kind === 'jungle' ? 0x3f7a3a : 0x5f8f3e;
        for (let k = 0; k < (kind === 'jungle' ? 4 : 3); k++) {
          const a = k * 2.1 + rng.next();
          const r = (kind === 'jungle' ? 2.6 : 2.1) * s * rng.range(0.75, 1.05);
          g.sphere(x + Math.sin(a) * 1.1 * s, y + h + r * 0.4 + k * 0.4, z + Math.cos(a) * 1.1 * s, r, r * 0.75, r, leaf(c), SURFACES.grass, 6, 3);
        }
        if (kind === 'jungle') for (let k = 0; k < 3; k++) {
          // creepers hanging down
          const a = rng.next() * 6.28;
          const vx = x + Math.sin(a) * 1.8 * s;
          const vz = z + Math.cos(a) * 1.8 * s;
          this.fine.at(x, z).box(vx, y + h - 0.6, vz, 0.06, 2.4, 0.06, 0x4f7a32, { surf: SURFACES.grass });
        }
        if (collide) this.collider(x, y + h / 2, z, 0.6 * s, h, 0.6 * s);
        break;
      }
      case 'birch': {
        const h = 5 * s;
        g.cylinder(x, y + h / 2, z, 0.16 * s, h, 5, 0xeeeae0, 'y', 0xeeeae0, 0.12 * s, 0, SURFACES.wood);
        g.sphere(x, y + h, z, 1.4 * s, 2.2 * s, 1.4 * s, leaf(0x8fb456), SURFACES.grass, 6, 3);
        if (collide) this.collider(x, y + h / 2, z, 0.35 * s, h, 0.35 * s);
        break;
      }
      case 'pine': {
        const h = 6.5 * s;
        g.cylinder(x, y + 1.2 * s, z, 0.22 * s, 2.4 * s, 5, 0x5a4030, 'y', 0x5a4030, 0.18 * s, 0, SURFACES.wood);
        for (let k = 0; k < 3; k++) {
          const r = (2.2 - k * 0.6) * s;
          g.cylinder(x, y + (2 + k * 1.5) * s + 1, z, r, 2.4 * s, 6, leaf(0x3a6a3a), 'y', 0x2f5a32, 0.05, 0, SURFACES.grass);
        }
        if (collide) this.collider(x, y + h / 2, z, 0.5 * s, h, 0.5 * s);
        break;
      }
      case 'palm': {
        const h = 6.5 * s;
        for (let k = 0; k < 4; k++) {
          const lean = 0.06 * k * k;
          g.cylinder(x + lean, y + (k + 0.5) * (h / 4), z, (0.3 - k * 0.04) * s, h / 4 + 0.05, 6, 0x8a7158, 'y', 0x8a7158, (0.26 - k * 0.04) * s, 0, SURFACES.wood);
        }
        const tx = x + 0.54;
        const ty = y + h;
        for (let k = 0; k < 7; k++) {
          const a = (k / 7) * Math.PI * 2;
          const tip = new Vector3(tx + Math.sin(a) * 3.2 * s, ty - 1.2 * s, z + Math.cos(a) * 3.2 * s);
          g.beam(new Vector3(tx, ty, z), tip, 0.9 * s, 0.08, leaf(0x4f8a3a), { surf: SURFACES.grass });
        }
        if (collide) this.collider(x, y + h / 2, z, 0.5 * s, h, 0.5 * s);
        break;
      }
      case 'acacia': {
        const h = 4.2 * s;
        g.cylinder(x, y + h / 2, z, 0.22 * s, h, 5, 0x6a5038, 'y', 0x6a5038, 0.16 * s, 0, SURFACES.wood);
        g.beam(new Vector3(x, y + h * 0.6, z), new Vector3(x + 1.6 * s, y + h + 0.3, z + 0.4 * s), 0.18 * s, 0.18 * s, 0x6a5038, { surf: SURFACES.wood });
        g.beam(new Vector3(x, y + h * 0.6, z), new Vector3(x - 1.4 * s, y + h + 0.2, z - 0.5 * s), 0.18 * s, 0.18 * s, 0x6a5038, { surf: SURFACES.wood });
        // the flat umbrella crown
        g.sphere(x, y + h + 0.6 * s, z, 4.2 * s, 0.9 * s, 3.6 * s, leaf(0x6f8f3a), SURFACES.grass, 8, 3);
        g.sphere(x + 1.2 * s, y + h + 1.1 * s, z - 0.6 * s, 2.4 * s, 0.6 * s, 2.2 * s, leaf(0x7a9a42), SURFACES.grass, 6, 3);
        if (collide) this.collider(x, y + h / 2, z, 0.45 * s, h, 0.45 * s);
        break;
      }
      case 'bamboo': {
        // a clump of tall canes with tufts of leaves
        const n = 6 + rng.int(0, 3);
        for (let k = 0; k < n; k++) {
          const a = rng.next() * 6.28;
          const r = rng.range(0, 0.9);
          const cx = x + Math.sin(a) * r;
          const cz = z + Math.cos(a) * r;
          const h = rng.range(4.5, 7) * s;
          g.cylinder(cx, y + h / 2, cz, 0.07, h, 4, 0x8aa04a, 'y', 0x8aa04a, 0.06, 0, SURFACES.wood);
          g.sphere(cx, y + h, cz, 0.7, 0.9, 0.7, leaf(0x6a9a3a), SURFACES.grass, 5, 3);
        }
        if (collide) this.collider(x, y + 2.5, z, 1.6, 5, 1.6);
        break;
      }
      case 'dead': {
        const h = 4 * s;
        g.cylinder(x, y + h / 2, z, 0.25 * s, h, 5, 0x8a7a68, 'y', 0x8a7a68, 0.12 * s, 0, SURFACES.wood);
        g.beam(new Vector3(x, y + h * 0.7, z), new Vector3(x + 1.6, y + h + 0.6, z), 0.14, 0.14, 0x8a7a68, { surf: SURFACES.wood });
        if (collide) this.collider(x, y + h / 2, z, 0.5, h, 0.5);
        break;
      }
    }
  }

  private palm(x: number, z: number): void {
    this.tree('palm', x, z, 0.9);
  }

  // ---- pens -------------------------------------------------------------------------

  private pen(p: Pen): void {
    const outline = penOutline(p);
    const n = outline.length;
    // fence round it, side by side
    for (let i = 0; i < n; i++) {
      const [ax, az] = outline[i]!;
      const [bx, bz] = outline[(i + 1) % n]!;
      const len = Math.hypot(bx - ax, bz - az);
      // outward normal (clockwise in x east, z south: the outside is to the left of travel)
      const nx = (bz - az) / len;
      const nz = -(bx - ax) / len;
      const side = sideOf(nx, nz);
      const near = (s: Side) => (side === s ? true : side === null ? cornerOf(nx, nz).includes(s) : false);
      const open = (p.open ?? []).some(near) && (side !== null || cornerOf(nx, nz).every((s) => (p.open ?? []).includes(s)));
      if (open) continue;
      const glassSide = (p.glass ?? []).some(near);
      const kind: Fence = glassSide && p.fence !== 'none' ? 'glass' : p.fence;
      // gaps for the walk-in pens' gates
      const gates = (p.gates ?? []).filter((gt) => side === gt.side);
      if (!gates.length) {
        this.run(ax, az, bx, bz, kind);
        continue;
      }
      // split the run round each gate (gate.at is x on n/s sides, z on e/w)
      const horiz = side === 'n' || side === 's';
      const cuts: [number, number][] = [];
      for (const gt of gates) {
        const t = horiz ? (gt.at - ax) / (bx - ax) : (gt.at - az) / (bz - az);
        const half = gt.w / 2 / len;
        cuts.push([t - half, t + half]);
      }
      cuts.sort((a, b) => a[0] - b[0]);
      let t0 = 0;
      for (const [c0, c1] of cuts) {
        if (c0 > t0) this.run(ax + (bx - ax) * t0, az + (bz - az) * t0, ax + (bx - ax) * c0, az + (bz - az) * c0, kind);
        // gate posts
        for (const c of [c0, c1]) {
          const gx = ax + (bx - ax) * c;
          const gz = az + (bz - az) * c;
          this.solid(gx, this.ground(gx, gz) + 1.2, gz, 0.3, 2.4, 0.3, WOOD_DARK, SURFACES.wood);
        }
        t0 = c1;
      }
      if (t0 < 1) this.run(ax + (bx - ax) * t0, az + (bz - az) * t0, bx, bz, kind);
    }
    for (const pool of p.pools ?? []) this.pool(pool);
    for (const perch of p.perches ?? []) this.perch(perch);
    for (const prop of p.props ?? []) this.prop(prop);
    if (p.trees) for (const [tx, tz] of penTrees(p)) this.tree(p.trees.kind, tx, tz);
    // the board outside, on two posts
    const cell = this.signs.pen.get(p.id);
    if (cell && p.sign) {
      const [sx, sz, syaw] = p.sign;
      const sy = this.ground(sx, sz);
      const fx = Math.sin(syaw);
      const fz = Math.cos(syaw);
      const f = this.fine.at(sx, sz);
      for (const k of [-1, 1]) f.box(sx + fz * k * 1.05, sy + 0.8, sz - fx * k * 1.05, 0.12, 1.6, 0.12, WOOD_DARK, { surf: SURFACES.wood });
      f.box(sx, sy + 1.55, sz, 2.4, 1.2, 0.08, 0x2e3a30, { surf: SURFACES.wood }, syaw);
      this.signs.add(new Vector3(sx + fx * 0.05, sy + 1.55, sz + fz * 0.05), fx, fz, 2.25, 2.25 / cell.aspect, cell);
      f.box(sx, sy + 2.2, sz, 2.6, 0.1, 0.36, 0x5a4030, { surf: SURFACES.wood }, syaw);
    }
  }

  /** Water: a flat ellipse a little above the ground, a stone rim, and ice floes for the polar bears. */
  private pool(pool: Pool): void {
    const { x, z, rx, rz } = pool;
    const y = this.ground(x, z);
    const g = this.g.at(x, z);
    const tint = pool.tint ?? 0x4f9ab8;
    const segs = 22;
    const wy = y + 0.14;
    const centre = new Vector3(x, wy, z);
    const at = (k: number, grow = 0) => {
      const a = (k / segs) * Math.PI * 2;
      return new Vector3(x + Math.sin(a) * (rx + grow), 0, z + Math.cos(a) * (rz + grow));
    };
    for (let k = 0; k < segs; k++) {
      const a = at(k);
      const b = at(k + 1);
      a.y = wy;
      b.y = wy;
      g.tri(centre, a, b, tint, 0, undefined, undefined, SURFACES.glass);
    }
    // the rim: stones round the edge
    for (let k = 0; k < segs; k += 1) {
      const a = at(k, 0.4);
      const b = at(k + 1, 0.4);
      const mx = (a.x + b.x) / 2;
      const mz = (a.z + b.z) / 2;
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      const len = Math.hypot(b.x - a.x, b.z - a.z) + 0.25;
      g.box(mx, this.ground(mx, mz) + 0.12, mz, 0.9, 0.36, len, k % 3 ? 0xb8ae9c : 0xa89e8c, { surf: SURFACES.stone }, yaw);
    }
    if (pool.ice) {
      for (let k = 0; k < 4; k++) {
        const a = k * 1.7 + 0.4;
        const ix = x + Math.sin(a) * rx * 0.45;
        const iz = z + Math.cos(a) * rz * 0.45;
        g.box(ix, wy + 0.05, iz, 2.2, 0.3, 1.6, 0xf2f8fb, { surf: SURFACES.plain, bevel: 0.08 }, a);
      }
    }
  }

  /** A rock, an ice block, a wooden deck on posts, a mound or a big log: flat on top, solid. */
  private perch(p: Perch): void {
    const y = this.ground(p.x, p.z);
    const g = this.g.at(p.x, p.z);
    const rng = this.rng;
    switch (p.look) {
      case 'rock':
      case 'ice': {
        const ice = p.look === 'ice';
        const col = () => (ice ? rng.pick([0xf2f8fb, 0xe2eef4, 0xd8e8f0]) : rng.pick(ROCK));
        // a body that reaches up to the top, ragged boulders round its foot
        g.box(p.x, y + p.y / 2 - 0.2, p.z, p.hx * 2, p.y + 0.4, p.hz * 2, col(), { surf: ice ? SURFACES.plain : SURFACES.rock, bevel: 0.35, taperX: 0.88, taperZ: 0.88 }, rng.range(-0.15, 0.15));
        for (let k = 0; k < 3; k++) {
          const a = rng.next() * 6.28;
          const bx = p.x + Math.sin(a) * p.hx * 0.95;
          const bz = p.z + Math.cos(a) * p.hz * 0.95;
          const s = rng.range(0.7, 1.4) * Math.min(p.y, 1.6);
          g.box(bx, y + s * 0.35, bz, s * 1.4, s * 0.8, s * 1.2, col(), { surf: ice ? SURFACES.plain : SURFACES.rock, bevel: 0.25 }, a);
        }
        this.collider(p.x, y + p.y / 2 - 0.2, p.z, p.hx * 2 * 0.94, p.y + 0.4, p.hz * 2 * 0.94);
        break;
      }
      case 'mound': {
        g.cylinder(p.x, y + p.y / 2, p.z, p.hx * 1.3, p.y, 9, 0xd2b47e, 'y', 0xc8a870, p.hx * 0.8, 0, SURFACES.sand);
        g.cylinder(p.x + 0.4, y + p.y + 0.15, p.z - 0.3, 0.3, 0.3, 6, 0x5a4030, 'y', 0x3a2a20, 0.3, 0, SURFACES.plain);
        this.collider(p.x, y + p.y / 2, p.z, p.hx * 1.6, p.y, p.hz * 1.6);
        break;
      }
      case 'deck': {
        g.box(p.x, y + p.y - 0.1, p.z, p.hx * 2, 0.2, p.hz * 2, WOOD, { surf: SURFACES.wood });
        for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) g.box(p.x + lx * (p.hx - 0.15), y + p.y / 2, p.z + lz * (p.hz - 0.15), 0.2, p.y, 0.2, WOOD_DARK, { surf: SURFACES.wood });
        this.collider(p.x, y + p.y - 0.1, p.z, p.hx * 2, 0.2, p.hz * 2);
        break;
      }
      case 'log': {
        g.cylinder(p.x, y + p.y / 2, p.z, p.y / 2, p.hx * 2, 8, 0x6a4a32, 'x', 0x9a7a5a, p.y / 2, 0, SURFACES.wood);
        this.collider(p.x, y + p.y / 2, p.z, p.hx * 2, p.y, p.y);
        break;
      }
    }
  }

  private prop(q: PenProp): void {
    const y = this.ground(q.x, q.z);
    const g = this.g.at(q.x, q.z);
    const f = this.fine.at(q.x, q.z);
    switch (q.kind) {
      case 'shelter': {
        // three wooden walls and a sloping roof, open to the front
        g.pushTRS(q.x, y, q.z, q.yaw);
        const { w, d } = q;
        g.box(0, 1.2, -d / 2 + 0.1, w, 2.4, 0.2, WOOD, { surf: SURFACES.wood });
        for (const sx of [-1, 1]) g.box((sx * w) / 2 - sx * 0.1, 1.2, 0, 0.2, 2.4, d, WOOD, { surf: SURFACES.wood });
        g.box(0, 2.55, 0.15, w + 0.6, 0.18, d + 0.8, 0x6a4a32, { surf: SURFACES.wood });
        g.pop();
        this.collider(q.x - Math.sin(q.yaw) * (q.d / 2 - 0.1), y + 1.2, q.z - Math.cos(q.yaw) * (q.d / 2 - 0.1), q.w, 2.4, 0.3, q.yaw);
        break;
      }
      case 'log':
        g.pushTRS(q.x, y, q.z, q.yaw);
        g.cylinder(0, 0.4, 0, 0.42, q.len, 8, 0x6a4a32, 'z', 0x9a7a5a, 0.38, 0, SURFACES.wood);
        g.pop();
        this.collider(q.x, y + 0.4, q.z, 0.8, 0.8, q.len, q.yaw);
        break;
      case 'hay':
        g.cylinder(q.x, y + 0.6, q.z, 0.7, 1.2, 10, 0xe2c26a, 'x', 0xd8b45a, 0.7, 0, SURFACES.fabric);
        this.collider(q.x, y + 0.6, q.z, 1.2, 1.2, 1.4);
        break;
      case 'trough':
        g.box(q.x, y + 0.35, q.z, 2.4, 0.7, 0.8, WOOD_DARK, { surf: SURFACES.wood }, q.yaw);
        g.box(q.x, y + 0.66, q.z, 2.1, 0.06, 0.55, 0x4f9ab8, { surf: SURFACES.glass }, q.yaw);
        this.collider(q.x, y + 0.35, q.z, 2.4, 0.7, 0.8, q.yaw);
        break;
      case 'frame': {
        // a climbing frame: four poles to 6 m, cross bars, and ropes
        const h = 6;
        for (const [lx, lz] of [[-1.8, -1.8], [1.8, -1.8], [-1.8, 1.8], [1.8, 1.8]] as const) {
          g.box(q.x + lx, y + h / 2, q.z + lz, 0.24, h, 0.24, WOOD_DARK, { surf: SURFACES.wood });
        }
        for (const hy of [3, h - 0.2]) {
          g.box(q.x, y + hy, q.z - 1.8, 3.8, 0.18, 0.18, WOOD_DARK, { surf: SURFACES.wood });
          g.box(q.x, y + hy, q.z + 1.8, 3.8, 0.18, 0.18, WOOD_DARK, { surf: SURFACES.wood });
          g.box(q.x - 1.8, y + hy, q.z, 0.18, 0.18, 3.8, WOOD_DARK, { surf: SURFACES.wood });
          g.box(q.x + 1.8, y + hy, q.z, 0.18, 0.18, 3.8, WOOD_DARK, { surf: SURFACES.wood });
        }
        f.beam(new Vector3(q.x - 1.8, y + h - 0.2, q.z), new Vector3(q.x + 3.4, y + 2.4, q.z + 3), 0.07, 0.07, 0xc8b48a, { surf: SURFACES.fabric });
        f.beam(new Vector3(q.x + 1.8, y + h - 0.2, q.z + 1.8), new Vector3(q.x + 1.2, y + 1.2, q.z + 1.2), 0.07, 0.07, 0xc8b48a, { surf: SURFACES.fabric });
        f.beam(new Vector3(q.x - 1.8, y + 3, q.z - 1.8), new Vector3(q.x + 1.8, y + 3, q.z + 1.8), 0.07, 0.07, 0xc8b48a, { surf: SURFACES.fabric });
        for (const [lx, lz] of [[-1.8, -1.8], [1.8, -1.8], [-1.8, 1.8], [1.8, 1.8]] as const) this.collider(q.x + lx, y + h / 2, q.z + lz, 0.3, h, 0.3);
        break;
      }
      case 'cave': {
        g.pushTRS(q.x, y, q.z, q.yaw);
        g.box(0, 1.6, -1.4, 6, 3.2, 1.6, ROCK[1]!, { surf: SURFACES.rock, bevel: 0.4 });
        for (const sx of [-1, 1]) g.box(sx * 2.6, 1.4, 0.4, 1.6, 2.8, 3.4, ROCK[2]!, { surf: SURFACES.rock, bevel: 0.4 });
        g.box(0, 3.1, 0.4, 6.4, 1, 3.8, ROCK[0]!, { surf: SURFACES.rock, bevel: 0.4 });
        g.pop();
        this.collider(q.x, y + 1.8, q.z, 6.2, 3.6, 5, q.yaw);
        break;
      }
      case 'hutch': {
        g.pushTRS(q.x, y, q.z, q.yaw);
        g.box(0, 0.7, 0, 4, 0.9, 1.4, 0xf6e7c8, { surf: SURFACES.wood });
        for (const lx of [-1.8, 1.8]) g.box(lx, 0.15, 0, 0.14, 0.3, 1.2, WOOD_DARK, { surf: SURFACES.wood });
        g.gable(0, 1.15, 0, 4.2, 0.6, 1.6, 0xd8412f, 0xf6e7c8, Math.PI / 2, 0.1, SURFACES.wood);
        g.pop();
        this.collider(q.x, y + 0.7, q.z, 4.2, 1.4, 1.6, q.yaw);
        break;
      }
      case 'coop': {
        g.pushTRS(q.x, y, q.z, q.yaw);
        g.box(0, 1.1, 0, 3, 1.8, 2.4, 0xd8412f, { surf: SURFACES.wood });
        for (const [lx, lz] of [[-1.3, -1], [1.3, -1], [-1.3, 1], [1.3, 1]] as const) g.box(lx, 0.1, lz, 0.14, 0.2, 0.14, WOOD_DARK, { surf: SURFACES.wood });
        g.gable(0, 2, 0, 3.2, 1, 2.6, 0xf6e7c8, 0xd8412f, 0, 0.15, SURFACES.wood);
        g.beam(new Vector3(0, 0.05, 2.2), new Vector3(0, 0.75, 1.2), 0.6, 0.06, WOOD, { surf: SURFACES.wood });
        g.pop();
        this.collider(q.x, y + 1.2, q.z, 3.2, 2.4, 2.6, q.yaw);
        break;
      }
      case 'feeder': {
        // a tall pole with a hay basket, for the browsers
        g.cylinder(q.x, y + 2.5, q.z, 0.16, 5, 6, WOOD_DARK, 'y', WOOD_DARK, 0.14, 0, SURFACES.wood);
        g.cylinder(q.x, y + 5, q.z, 0.8, 0.9, 8, 0x5a6068, 'y', 0x5a6068, 1, 0, SURFACES.steel);
        g.sphere(q.x, y + 5.3, q.z, 0.85, 0.5, 0.85, 0xe2c26a, SURFACES.fabric, 7, 3);
        this.collider(q.x, y + 2.5, q.z, 0.4, 5, 0.4);
        break;
      }
      case 'boulder': {
        g.box(q.x, y + q.r * 0.45, q.z, q.r * 2, q.r * 1.1, q.r * 1.7, this.rng.pick(ROCK), { surf: SURFACES.rock, bevel: q.r * 0.3 }, this.rng.next() * 3);
        g.box(q.x + q.r * 0.7, y + q.r * 0.3, q.z + q.r * 0.5, q.r, q.r * 0.7, q.r, this.rng.pick(ROCK), { surf: SURFACES.rock, bevel: q.r * 0.2 }, this.rng.next() * 3);
        this.collider(q.x, y + q.r * 0.45, q.z, q.r * 1.8, q.r * 1.1, q.r * 1.6);
        break;
      }
    }
  }

  // ---- buildings --------------------------------------------------------------------

  private building(b: ZooBuilding): void {
    const y = this.ground(b.x, b.z);
    const g = this.g.at(b.x, b.z);
    const fx = Math.sin(b.yaw);
    const fz = Math.cos(b.yaw);
    // walls along the yaw: w across the front, d deep
    const wall = (h: number, color: number, surf: Surface = SURFACES.paint) => {
      g.pushTRS(b.x, y, b.z, b.yaw);
      g.box(0, h / 2, 0, b.w, h, b.d, color, { surf, ao: 0.15 });
      g.pop();
      this.collider(b.x, y + h / 2, b.z, b.w, h, b.d, b.yaw);
    };
    const label = (h: number, width: number) => {
      const cell = b.label ? this.signs.label.get(b.label) : undefined;
      if (!cell) return;
      const c = new Vector3(b.x + fx * (b.d / 2 + 0.08), y + h, b.z + fz * (b.d / 2 + 0.08));
      this.signs.add(c, fx, fz, width, width / cell.aspect, cell);
    };
    const front = (u: number, h: number, w: number, hh: number, color: number, surf: Surface, glow = 0) => {
      g.pushTRS(b.x, y, b.z, b.yaw);
      g.box(u, h, b.d / 2 + 0.03, w, hh, 0.06, color, { surf, glow, unitUV: surf === SURFACES.window || surf === SURFACES.shopfront });
      g.pop();
    };
    switch (b.kind) {
      case 'shop':
      case 'cafe': {
        const col = b.kind === 'shop' ? 0xf3c9a0 : 0xa9d6c9;
        wall(4.2, col);
        g.pushTRS(b.x, y, b.z, b.yaw);
        g.gable(0, 4.2, 0, b.w + 0.6, 2.2, b.d + 0.6, 0xc8674a, col, Math.PI / 2, 0.3);
        g.pop();
        front(-b.w * 0.22, 1.6, b.w * 0.4, 2.4, 0xffffff, SURFACES.shopfront, 0.5);
        front(b.w * 0.26, 1.2, 1.4, 2.4, 0x1c2b45, SURFACES.wood);
        label(3.55, b.w * 0.8);
        // a striped awning over the front
        const stripes = b.kind === 'shop' ? [0xd8412f, 0xf6e7c8] : [0x5fb8a5, 0xf6e7c8];
        for (let k = 0; k < 8; k++) {
          const u = -b.w / 2 + (k + 0.5) * (b.w / 8);
          g.pushTRS(b.x, y, b.z, b.yaw);
          g.box(u, 2.95, b.d / 2 + 0.9, b.w / 8, 0.08, 1.8, stripes[k % 2]!, { surf: SURFACES.fabric });
          g.pop();
        }
        if (b.kind === 'cafe') {
          // tables with sunshades out front
          for (let k = 0; k < 4; k++) {
            const u = -b.w / 2 + 2 + k * ((b.w - 4) / 3);
            const tx = b.x + fx * (b.d / 2 + 4) + fz * u;
            const tz = b.z + fz * (b.d / 2 + 4) - fx * u;
            this.picnic(tx, tz, b.yaw, k % 2 ? 0xd8412f : 0xf4d68a);
          }
        }
        this.lot(b.x, b.z, b.yaw, b.w, b.d, 6);
        break;
      }
      case 'toilets':
        wall(3, 0xf6e7c8);
        g.pushTRS(b.x, y, b.z, b.yaw);
        g.box(0, 3.1, 0, b.w + 0.6, 0.25, b.d + 0.6, 0x55596a, { surf: SURFACES.slate });
        g.pop();
        front(-b.w * 0.25, 1.1, 1.2, 2.2, 0x1c2b45, SURFACES.wood);
        front(b.w * 0.25, 1.1, 1.2, 2.2, 0x1c2b45, SURFACES.wood);
        label(2.6, b.w * 0.9);
        this.lot(b.x, b.z, b.yaw, b.w, b.d, 3.2);
        break;
      case 'kiosk': {
        wall(2.6, 0xf6e7c8);
        const stripe = b.label === 'ICE CREAM' ? 0xe8a49a : 0xf4d68a;
        g.pushTRS(b.x, y, b.z, b.yaw);
        for (let k = 0; k < 5; k++) g.box(-b.w / 2 + (k + 0.5) * (b.w / 5), 2.75, 0.3, b.w / 5, 0.3, b.d + 1.6, k % 2 ? 0xffffff : stripe, { surf: SURFACES.fabric });
        g.box(0, 1.5, b.d / 2 + 0.03, b.w * 0.8, 1, 0.06, 0x2c3e5c, { surf: SURFACES.window, glow: 0.4 });
        // a big cone on the roof
        if (b.label === 'ICE CREAM') {
          g.cylinder(0, 3.5, 0, 0.05, 1.1, 8, 0xd8a05a, 'y', 0xd8a05a, 0.4, 0, SURFACES.plain);
          g.sphere(0, 4.2, 0, 0.5, 0.45, 0.5, 0xf6c8d0, SURFACES.plain, 8, 5);
        }
        g.pop();
        label(2.25, b.w * 0.9);
        this.lot(b.x, b.z, b.yaw, b.w, b.d, 3);
        break;
      }
      case 'elephantHouse': {
        // a tall barn of a house: stone below, timber above, a big arched door to the yard
        wall(7, 0xe0d2b6, SURFACES.stone);
        g.pushTRS(b.x, y, b.z, b.yaw);
        g.box(0, 7.4, 0, b.w + 0.4, 0.8, b.d + 0.4, 0x8a6040, { surf: SURFACES.wood });
        g.gable(0, 7.8, 0, b.w + 1, 4.2, b.d + 1, 0xc8674a, 0x8a6040, 0, 0.4);
        g.box(0, 2.9, b.d / 2 + 0.03, 6, 5.8, 0.08, 0x3a2a20, { surf: SURFACES.wood });
        g.cylinder(0, 5.8, b.d / 2 + 0.05, 3, 0.1, 12, 0x3a2a20, 'z', 0x3a2a20, 3, 0, SURFACES.wood);
        for (const u of [-6.5, 6.5]) g.box(u, 4.6, b.d / 2 + 0.03, 2, 1.6, 0.06, 0x2c3e5c, { surf: SURFACES.window, glow: 0.35 });
        g.pop();
        label(9.6, 8);
        this.lot(b.x, b.z, b.yaw, b.w, b.d, 12);
        break;
      }
      case 'reptileHouse': {
        wall(4.4, 0x9ab07a, SURFACES.paint);
        g.pushTRS(b.x, y, b.z, b.yaw);
        g.box(0, 4.55, 0, b.w + 0.6, 0.3, b.d + 0.6, 0x55596a, { surf: SURFACES.slate });
        // a glass pyramid on the roof (glows warm at night)
        g.box(0, 5.6, 0, b.w * 0.5, 1.8, b.d * 0.5, 0x9fd0c0, { surf: SURFACES.glass, taperX: 0.2, taperZ: 0.2, glow: 0.3 });
        g.box(0, 1.2, b.d / 2 + 0.03, 3, 2.4, 0.06, 0x2c3e5c, { surf: SURFACES.window, glow: 0.4 });
        // a painted snake along the front
        for (let k = 0; k < 9; k++) g.box(-b.w / 2 + 2 + k * ((b.w - 4) / 8), 3.2 + 0.35 * Math.sin(k * 1.1), b.d / 2 + 0.05, (b.w - 4) / 8 + 0.1, 0.4, 0.04, k % 2 ? 0xf4d68a : 0x3f7a3a, { surf: SURFACES.plain });
        g.pop();
        label(3.85, 9);
        this.lot(b.x, b.z, b.yaw, b.w, b.d, 6);
        break;
      }
      case 'barn': {
        wall(5, 0xb8412f, SURFACES.wood);
        g.pushTRS(b.x, y, b.z, b.yaw);
        g.gable(0, 5, 0, b.w + 0.8, 3.6, b.d + 0.6, 0x55596a, 0xb8412f, 0, 0.3, SURFACES.slate, SURFACES.wood);
        g.box(0, 2, b.d / 2 + 0.03, 4.2, 4, 0.08, 0xf6f1e4, { surf: SURFACES.wood });
        g.box(0, 2, b.d / 2 + 0.06, 3.8, 3.6, 0.06, 0x8a2a20, { surf: SURFACES.wood });
        // the white cross on the doors
        g.beam(new Vector3(-1.9, 0.2, b.d / 2 + 0.1), new Vector3(1.9, 3.8, b.d / 2 + 0.1), 0.2, 0.05, 0xf6f1e4, { surf: SURFACES.wood });
        g.beam(new Vector3(1.9, 0.2, b.d / 2 + 0.1), new Vector3(-1.9, 3.8, b.d / 2 + 0.1), 0.2, 0.05, 0xf6f1e4, { surf: SURFACES.wood });
        g.pop();
        label(4.6, 7);
        this.lot(b.x, b.z, b.yaw, b.w, b.d, 8);
        break;
      }
      case 'keeper':
        wall(2.8, 0x8fa3b5, SURFACES.wood);
        g.pushTRS(b.x, y, b.z, b.yaw);
        g.gable(0, 2.8, 0, b.w + 0.4, 1.2, b.d + 0.4, 0x55596a, 0x8fa3b5, Math.PI / 2, 0.2);
        g.pop();
        front(0, 1.1, 1, 2.2, 0x1c2b45, SURFACES.wood);
        this.lot(b.x, b.z, b.yaw, b.w, b.d, 4);
        break;
      case 'stands': {
        // tiered benches facing the sea lions' pool
        g.pushTRS(b.x, y, b.z, b.yaw);
        for (let k = 0; k < 4; k++) {
          const zz = -b.d / 2 + 1.2 + k * 2.3;
          g.box(0, 0.25 + k * 0.55, -zz, b.w, 0.5 + k * 1.1, 2.3, k % 2 ? 0xd8d0bf : 0xcfc6b4, { surf: SURFACES.concrete });
          g.box(0, 0.55 + k * 1.1, -zz + 0.6, b.w - 0.4, 0.1, 0.6, k % 2 ? 0x5fb8a5 : 0xf2932e, { surf: SURFACES.plain });
        }
        g.pop();
        for (let k = 0; k < 4; k++) {
          const zz = -b.d / 2 + 1.2 + k * 2.3;
          this.collider(b.x - fx * zz, y + 0.25 + k * 0.55, b.z - fz * zz, b.w, 0.5 + k * 1.1, 2.3, b.yaw);
        }
        break;
      }
    }
  }

  /** A café table with four stools and a sunshade. */
  private picnic(x: number, z: number, yaw: number, shade: number): void {
    const y = this.ground(x, z);
    const f = this.fine.at(x, z);
    f.cylinder(x, y + 0.72, z, 0.6, 0.06, 10, 0xf6f1e4, 'y', 0xf6f1e4, 0.6, 0, SURFACES.plain);
    f.cylinder(x, y + 0.36, z, 0.06, 0.72, 5, 0x2b3240, 'y', 0x2b3240, 0.06, 0, SURFACES.steel);
    for (let k = 0; k < 4; k++) {
      const a = yaw + (k * Math.PI) / 2;
      f.cylinder(x + Math.sin(a) * 1, y + 0.23, z + Math.cos(a) * 1, 0.22, 0.46, 6, 0x2b3240, 'y', 0x2b3240, 0.22, 0, SURFACES.steel);
    }
    f.cylinder(x, y + 1.3, z, 0.04, 2.6, 4, 0xe8e8e8, 'y', 0xe8e8e8, 0.04, 0, SURFACES.steel);
    this.g.at(x, z).cylinder(x, y + 2.4, z, 1.6, 0.5, 8, shade, 'y', shade, 0.1, 0, SURFACES.fabric);
    this.collider(x, y + 0.4, z, 1.3, 0.8, 1.3);
  }

  // ---- the aviary ---------------------------------------------------------------------

  /** A dome of steel ribs with a net over it, doors on the east and the south, a low wall round its foot. */
  private aviary(): void {
    const { x, z, r, h } = AVIARY;
    const y = this.ground(x, z);
    const ribs = 16;
    const rings = 5;
    const pt = (a: number, t: number) => {
      // t from 0 (foot) to 1 (crown)
      const rr = r * Math.cos((t * Math.PI) / 2);
      return new Vector3(x + Math.sin(a) * rr, y + h * Math.sin((t * Math.PI) / 2), z + Math.cos(a) * rr);
    };
    const door = (a: number) => {
      const da = Math.atan2(Math.sin(a - Math.PI / 2), Math.cos(a - Math.PI / 2));
      const db = Math.atan2(Math.sin(a), Math.cos(a));
      return Math.abs(da) < 0.12 || Math.abs(db) < 0.12;
    };
    for (let i = 0; i < ribs; i++) {
      const a = (i / ribs) * Math.PI * 2;
      const g = this.g.at(x + Math.sin(a) * r, z + Math.cos(a) * r);
      for (let k = 0; k < 8; k++) g.beam(pt(a, k / 8), pt(a, (k + 1) / 8), 0.22, 0.22, 0xf6f1e4, { surf: SURFACES.steel });
    }
    for (let j = 1; j <= rings; j++) {
      const t = j / (rings + 1);
      for (let i = 0; i < ribs; i++) {
        const a0 = (i / ribs) * Math.PI * 2;
        const a1 = ((i + 1) / ribs) * Math.PI * 2;
        this.g.at(pt(a0, t).x, pt(a0, t).z).beam(pt(a0, t), pt(a1, t), 0.16, 0.16, 0xf6f1e4, { surf: SURFACES.steel });
      }
    }
    // the net: see-through panels between the ribs
    for (let j = 0; j <= rings; j++) {
      const t0 = j / (rings + 1);
      const t1 = (j + 1) / (rings + 1);
      for (let i = 0; i < ribs; i++) {
        const a0 = (i / ribs) * Math.PI * 2;
        const a1 = ((i + 1) / ribs) * Math.PI * 2;
        if (j === 0 && door((a0 + a1) / 2)) continue;
        const A = pt(a0, t0);
        const B = pt(a1, t0);
        const C = pt(a1, t1);
        const D = pt(a0, t1);
        this.glass.tri(A, B, C, 0x9aa8a0, 0, undefined, undefined, SURFACES.plain);
        this.glass.tri(A, C, D, 0x9aa8a0, 0, undefined, undefined, SURFACES.plain);
      }
    }
    // a low wall round the foot, with a door frame where the walks come in; colliders up to the net
    for (let i = 0; i < ribs * 2; i++) {
      const a0 = (i / (ribs * 2)) * Math.PI * 2;
      const a1 = ((i + 1) / (ribs * 2)) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      if (door(am)) continue;
      const A = pt(a0, 0);
      const B = pt(a1, 0);
      const mx = (A.x + B.x) / 2;
      const mz = (A.z + B.z) / 2;
      const yaw = Math.atan2(B.x - A.x, B.z - A.z);
      const len = Math.hypot(B.x - A.x, B.z - A.z) + 0.1;
      this.g.at(mx, mz).box(mx, y + 0.4, mz, 0.5, 0.8, len, STONE, { surf: SURFACES.stone }, yaw);
      this.collider(mx, y + 2, mz, 0.5, 4, len, yaw);
    }
    for (const a of [Math.PI / 2, 0]) {
      const c = pt(a, 0);
      const tx = Math.cos(a);
      const tz = -Math.sin(a);
      const g = this.g.at(c.x, c.z);
      for (const s of [-1.8, 1.8]) g.box(c.x + tx * s, y + 1.5, c.z + tz * s, 0.3, 3, 0.3, 0x2e4a3a, { surf: SURFACES.metal });
      g.box(c.x, y + 3.1, c.z, Math.abs(tx) * 3.9 + 0.3, 0.3, Math.abs(tz) * 3.9 + 0.3, 0x2e4a3a, { surf: SURFACES.metal });
    }
    this.lot(x, z, 0, r * 1.4, r * 1.4, h);
  }

  // ---- the Safari Plains gates -----------------------------------------------------------

  /** An arch over each end of the Safari Trail, with its board, and a cattle grid under it. */
  private safariGates(r: Road): void {
    for (const id of ['zs1', 'zs2'] as const) {
      const [nx, nz] = NODES[id]!;
      // the trail sample a few metres inside the hedge
      let best = r.pts[0]!;
      let bd = Infinity;
      for (const p of r.pts) {
        const d = Math.abs(Math.hypot(p.x - nx, p.z - nz) - (HEDGE_IN + 2));
        if (d < bd) {
          bd = d;
          best = p;
        }
      }
      const p = best;
      const half = r.half + 1.6;
      const g = this.g.at(p.x, p.z);
      const yaw = Math.atan2(p.tx, p.tz);
      for (const sd of [-1, 1]) {
        const x = p.x - p.tz * half * sd;
        const z = p.z + p.tx * half * sd;
        const gy = this.ground(x, z);
        this.solid(x, gy + 3.2, z, 1.2, 6.4, 1.2, 0x8a6040, SURFACES.wood);
      }
      const top = p.y + 6.6;
      g.box(p.x, top, p.z, half * 2 + 1.4, 1.4, 0.9, 0x6a3a22, { surf: SURFACES.wood, bevel: 0.08 }, yaw + Math.PI / 2);
      for (const fd of [-1, 1]) this.signs.add(new Vector3(p.x + p.tx * fd * 0.47, top, p.z + p.tz * fd * 0.47), p.tx * fd, p.tz * fd, half * 2, (half * 2) / this.signs.safari.aspect, this.signs.safari);
      // the cattle grid: dark bars across the road
      for (let k = -3; k <= 3; k++) {
        const cx = p.x + p.tx * k * 0.5;
        const cz = p.z + p.tz * k * 0.5;
        this.fine.at(cx, cz).box(cx, p.y + 0.06, cz, r.half * 2 - 0.4, 0.04, 0.2, 0x2b2b2e, { surf: SURFACES.steel }, yaw + Math.PI / 2);
      }
    }
  }

  /** Map boards with the zoo's plan: at the plaza, and where the walks cross. */
  private mapBoards(): void {
    const spots: [number, number, number][] = [
      [496, 108, Math.PI],
      [511, 154.5, Math.PI],
      [592, 413, 0],
    ];
    for (const [x, z, yaw] of spots) {
      const y = this.ground(x, z);
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const f = this.fine.at(x, z);
      for (const k of [-1, 1]) f.box(x + fz * k * 1.35, y + 1.2, z - fx * k * 1.35, 0.16, 2.4, 0.16, 0x1c3f5c, { surf: SURFACES.metal });
      f.box(x, y + 1.7, z, 2.9, 2.9, 0.1, 0x1c3f5c, { surf: SURFACES.metal }, yaw);
      f.box(x, y + 3.25, z, 3.2, 0.14, 0.5, 0x1c3f5c, { surf: SURFACES.metal }, yaw);
      this.signs.add(new Vector3(x + fx * 0.06, y + 1.7, z + fz * 0.06), fx, fz, 2.7, 2.7, this.signs.plan);
      this.collider(x, y + 1.6, z, 3, 3.2, 0.3, yaw);
    }
  }
}

// ---- outline helpers --------------------------------------------------------------

/** Which side of the rectangle an edge with this outward normal is on (null for a cut corner). */
function sideOf(nx: number, nz: number): Side | null {
  if (nx > 0.85) return 'e';
  if (nx < -0.85) return 'w';
  if (nz > 0.85) return 's';
  if (nz < -0.85) return 'n';
  return null;
}

/** The two sides a cut corner joins. */
function cornerOf(nx: number, nz: number): Side[] {
  return [nx > 0 ? 'e' : 'w', nz > 0 ? 's' : 'n'];
}

/** The zoo's plan for the map boards: green ground, the walks, the pens in their floor colours, the pools. */
function drawPlan(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  const minX = 405;
  const maxX = 712;
  const minZ = 84;
  const maxZ = 440;
  const scale = (s - 40) / Math.max(maxX - minX, maxZ - minZ);
  const ox = x + 20 + ((s - 40) - (maxX - minX) * scale) / 2;
  const oy = y + 46 + ((s - 60) - (maxZ - minZ) * scale) / 2;
  const P = (px: number, pz: number): [number, number] => [ox + (px - minX) * scale, oy + (pz - minZ) * scale];
  ctx.fillStyle = '#f6efe0';
  ctx.fillRect(x, y, s, s);
  ctx.fillStyle = '#1c3f5c';
  ctx.fillRect(x, y, s, 40);
  ctx.fillStyle = '#f4d68a';
  ctx.font = `700 28px 'Oswald Variable', sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('WILDACRE ZOO', x + s / 2, y + 21);
  ctx.fillStyle = '#9dc07a';
  const [gx0, gz0] = P(414, 96);
  const [gx1, gz1] = P(698, 428);
  ctx.fillRect(gx0, gz0, gx1 - gx0, gz1 - gz0);
  const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
  for (const p of PENS) {
    const o = penOutline(p);
    ctx.beginPath();
    o.forEach(([px, pz], i) => (i ? ctx.lineTo(...P(px, pz)) : ctx.moveTo(...P(px, pz))));
    ctx.closePath();
    ctx.fillStyle = hex(FLOOR_TINT[p.floor]);
    ctx.fill();
    ctx.strokeStyle = '#3a4a44';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    for (const q of p.pools ?? []) {
      const [qx, qz] = P(q.x, q.z);
      ctx.beginPath();
      ctx.ellipse(qx, qz, q.rx * scale, q.rz * scale, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#5fa8c8';
      ctx.fill();
    }
  }
  ctx.strokeStyle = '#e8dcc0';
  ctx.lineCap = 'round';
  for (const w of ZOO_WALKS) {
    ctx.lineWidth = Math.max(2, w.w * scale);
    ctx.beginPath();
    w.pts.forEach(([px, pz], i) => (i ? ctx.lineTo(...P(px, pz)) : ctx.moveTo(...P(px, pz))));
    ctx.stroke();
  }
  ctx.fillStyle = '#8a6040';
  for (const b of ZOO_BUILDINGS) {
    const [bx, bz] = P(b.x, b.z);
    const along = Math.abs(Math.sin(b.yaw)) > 0.5;
    const w = (along ? b.d : b.w) * scale;
    const d = (along ? b.w : b.d) * scale;
    ctx.fillRect(bx - w / 2, bz - d / 2, w, d);
  }
  const [ax, az] = P(AVIARY.x, AVIARY.z);
  ctx.beginPath();
  ctx.arc(ax, az, AVIARY.r * scale, 0, Math.PI * 2);
  ctx.strokeStyle = '#f6f1e4';
  ctx.lineWidth = 3;
  ctx.stroke();
  // the gate
  const [tx, tz] = P(ZOO_GATE.x, ZOO_GATE.z);
  ctx.fillStyle = '#d8412f';
  ctx.beginPath();
  ctx.arc(tx, tz, 6, 0, Math.PI * 2);
  ctx.fill();
}
