// Landmarks and set dressing: the pier and its big wheel, the lighthouse,
// dock cranes and containers, beach huts, parasols, bunting, fishing boats,
// palms, railings, ramps, the market square, the airfield on the Downs, and
// the street lamps with their pools of light.

import {
  AdditiveBlending,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from 'three';
import { PALETTE } from '../config/palette';
import { GROUPS, RAPIER, type Physics } from '../core/physics';
import { Rng } from '../core/rng';
import { FARM_BOUNDS } from './farmPlan';
import { ChunkBuilder, GeoBuilder, SURFACES } from './geo';
import { AIRFIELD, DROP_ZONE, HARBOUR_BRIDGE_QUAY, HELIPAD, HELIPADS, LANDMARKS, LAUNCH_RAMP, SEED, SHIP, ZONES } from './layout';
import { NIGHT, worldMaterial } from './materials';
import { InstancedLod } from './instancedLod';
import { ShadowShape } from './shadowProxy';
import type { PropKind } from './props';
import type { Road, RoadNetwork } from './roads';
import type { Terrain } from './terrain';

const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3(1, 1, 1);
const _y = new Vector3(0, 1, 0);
/** Trees and palms further than this from the camera use their cheap shapes (at the usual zoom). */
const TREE_DETAIL_RANGE = 120;

export interface RampInfo {
  x: number;
  z: number;
  yaw: number;
  name: string;
  /** Top of the lip, centre. */
  lip: Vector3;
  height: number;
}

export class Landmarks {
  readonly root = new Group();
  readonly ramps: RampInfo[] = [];
  /** Areas the buildings must keep clear of. */
  static readonly exclusions = [
    { x: 40, z: 204, r: 16 },
    { x: LANDMARKS.lighthouse.x, z: LANDMARKS.lighthouse.z, r: 30 },
    { x: 20, z: 85, r: 4 },
  ];
  private g = new ChunkBuilder(180);
  private body: RAPIER.RigidBody;
  private rng = new Rng(SEED ^ 0x1a9d);
  private wheel: Group | null = null;
  private gondolas: InstancedMesh | null = null;
  private treeLod: InstancedLod | null = null;
  private palmLod: InstancedLod | null = null;
  private wheelCentre = new Vector3();
  private beam: Group | null = null;
  private beamMat: ShaderMaterial | null = null;
  private poolMat: ShaderMaterial | null = null;
  private wheelAngle = 0;
  readonly lampPositions: Vector3[] = [];
  /** Street lamps that can be knocked down: instance, collider and light pool index. */
  readonly streetLamps: { base: Vector3; yaw: number; collider: RAPIER.Collider; pool: number }[] = [];
  lampMesh: InstancedMesh | null = null;
  poolMesh: InstancedMesh | null = null;
  /** Deckchairs and beach balls on the sand, for world/props.ts to make loose. */
  readonly beachProps: { kind: PropKind; x: number; z: number; yaw: number }[] = [];

  constructor(
    private physics: Physics,
    private terrain: Terrain,
    private roads: RoadNetwork,
  ) {
    this.body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const pier = roads.roads.find((r) => r.def.kind === 'pier');
    if (pier) this.pier(pier);
    this.lighthouse();
    this.cranes();
    this.containers();
    this.beachHuts();
    this.promenade();
    this.beachDay();
    this.bunting();
    this.boats();
    this.marketSquare();
    this.ramps_();
    for (const h of HELIPADS) this.helipad(h.x, h.z);
    this.airfield();
    for (const m of this.g.meshes(worldMaterial())) {
      m.castShadow = true;
      m.receiveShadow = true;
      this.root.add(m);
    }
    this.palms();
    this.lamps();
  }

  // ---- helpers ------------------------------------------------------------------

  private ground(x: number, z: number): number {
    return this.terrain.heightAt(x, z);
  }

  private boxCollider(x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw = 0, friction = 0.7): void {
    this.physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2)
        .setTranslation(x, y, z)
        .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
        .setFriction(friction)
        .setCollisionGroups(GROUPS.static),
      this.body,
    );
  }

  private solidBox(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, yaw = 0, surf = SURFACES.plain): void {
    this.g.at(x, z).box(x, y, z, sx, sy, sz, color, { surf }, yaw);
    this.boxCollider(x, y, z, sx, sy, sz, yaw);
  }

  /**
   * Wedge ramp: rises along its facing direction to `height` at the lip.
   * (x, z) is the centre of the footprint; base is the ground there unless given.
   */
  ramp(x: number, z: number, yaw: number, length: number, height: number, width: number, name: string, base?: number): void {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const y0 =
      base ??
      Math.min(
        this.ground(x - fx * length * 0.5, z - fz * length * 0.5),
        this.ground(x, z),
        this.ground(x + fx * length * 0.5, z + fz * length * 0.5),
      ) - 0.05;
    const g = this.g.at(x, z);
    g.pushTRS(x, y0, z, yaw);
    const hw = width / 2;
    const hl = length / 2;
    const stripes = Math.max(3, Math.round(length / 1.6));
    for (let i = 0; i < stripes; i++) {
      const z0 = -hl + (length * i) / stripes;
      const z1 = -hl + (length * (i + 1)) / stripes;
      const h0 = (height * i) / stripes;
      const h1 = (height * (i + 1)) / stripes;
      const col = i % 2 === 0 ? PALETTE.marmalade : PALETTE.ink;
      g.quad(new Vector3(-hw, h0, z0), new Vector3(-hw, h1, z1), new Vector3(hw, h1, z1), new Vector3(hw, h0, z0), col, 0, false, SURFACES.metal);
    }
    const side = 0xd9ccb2;
    for (const sx of [-hw, hw]) {
      const a = new Vector3(sx, 0, -hl);
      const b = new Vector3(sx, 0, hl);
      const c = new Vector3(sx, height, hl);
      if (sx > 0) g.tri(a, c, b, side, 0, undefined, undefined, SURFACES.concrete);
      else g.tri(a, b, c, side, 0, undefined, undefined, SURFACES.concrete);
    }
    // lip face with warning lamps
    g.quad(new Vector3(hw, 0, hl), new Vector3(hw, height, hl), new Vector3(-hw, height, hl), new Vector3(-hw, 0, hl), side, 0, false, SURFACES.concrete);
    for (const sx of [-hw + 0.3, hw - 0.3]) g.box(sx, height + 0.12, hl - 0.15, 0.25, 0.25, 0.25, 0xff6a3d, { surf: SURFACES.lamp, glow: -0.2 });
    g.pop();
    const pts: number[] = [];
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const add = (lx: number, ly: number, lz: number) => pts.push(x + lx * c + lz * s, y0 + ly, z - lx * s + lz * c);
    add(-hw, 0, -hl);
    add(hw, 0, -hl);
    add(-hw, 0, hl);
    add(hw, 0, hl);
    add(-hw, height, hl);
    add(hw, height, hl);
    const desc = RAPIER.ColliderDesc.convexHull(new Float32Array(pts));
    if (desc) this.physics.world.createCollider(desc.setFriction(0.9).setCollisionGroups(GROUPS.static), this.body);
    this.ramps.push({ x, z, yaw, name, lip: new Vector3(x + fx * hl, y0 + height, z + fz * hl), height });
  }

  // ---- the pier ---------------------------------------------------------------------

  private pier(r: Road): void {
    const hw = r.half;
    const pts = r.pts.filter((p) => p.s >= 5);
    if (pts.length < 2) return;
    const verts: number[] = [];
    const idx: number[] = [];
    const wood = SURFACES.wood;
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k]!;
      const lx = p.tz;
      const lz = -p.tx;
      verts.push(p.x + lx * hw, p.y, p.z + lz * hw, p.x - lx * hw, p.y, p.z - lz * hw);
      if (k + 1 < pts.length) {
        const q = pts[k + 1]!;
        const g = this.g.at(p.x, p.z);
        const A = new Vector3(p.x + lx * hw, p.y, p.z + lz * hw);
        const B = new Vector3(p.x - lx * hw, p.y, p.z - lz * hw);
        const C = new Vector3(q.x - q.tz * hw, q.y, q.z + q.tx * hw);
        const D = new Vector3(q.x + q.tz * hw, q.y, q.z - q.tx * hw);
        const inv = 1 / wood.scale;
        const uvA = [hw * inv, p.s * inv * 0.5];
        const uvB = [-hw * inv, p.s * inv * 0.5];
        const uvC = [-hw * inv, q.s * inv * 0.5];
        const uvD = [hw * inv, q.s * inv * 0.5];
        // top (planks run across the deck)
        g.tri(A, C, B, PALETTE.boardwalk, 0, [uvA[1]!, uvA[0]!, uvC[1]!, uvC[0]!, uvB[1]!, uvB[0]!], undefined, wood);
        g.tri(A, D, C, PALETTE.boardwalk, 0, [uvA[1]!, uvA[0]!, uvD[1]!, uvD[0]!, uvC[1]!, uvC[0]!], undefined, wood);
        // fascia and underside
        const dn = (v: Vector3) => v.clone().setY(v.y - 0.6);
        g.quad(dn(A), dn(D), D, A, 0x8a6a4a, 0, false, wood);
        g.quad(B, C, dn(C), dn(B), 0x8a6a4a, 0, false, wood);
        g.quad(dn(B), dn(C), dn(D), dn(A), 0x6a5038, 0, false, wood);
        const i0 = k * 2;
        idx.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2);
      }
    }
    this.physics.world.createCollider(
      RAPIER.ColliderDesc.trimesh(new Float32Array(verts), new Uint32Array(idx), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
        .setFriction(0.9)
        .setCollisionGroups(GROUPS.static),
      this.body,
    );
    const end = pts[pts.length - 1]!;
    const deckY = end.y;
    const wheel = LANDMARKS.bigWheel;
    // wheel platform off the east side
    const platX0 = r.pts[0]!.x + hw - 0.2;
    const platX1 = wheel.x + 13;
    const platZ0 = wheel.z - 12;
    const platZ1 = wheel.z + 12;
    const pcx = (platX0 + platX1) / 2;
    const pcz = (platZ0 + platZ1) / 2;
    this.g.at(pcx, pcz).box(pcx, deckY - 0.3, pcz, platX1 - platX0, 0.6, platZ1 - platZ0, PALETTE.boardwalk, { surf: wood, skipBottom: false });
    this.boxCollider(pcx, deckY - 0.3, pcz, platX1 - platX0, 0.6, platZ1 - platZ0);

    // posts and bracing down to the sea bed
    const post = (x: number, z: number, top: number) => {
      const bottom = Math.min(this.ground(x, z), -1) - 1;
      const h = top - bottom;
      this.g.at(x, z).cylinder(x, bottom + h / 2, z, 0.3, h, 8, 0x5a4636, 'y', 0x5a4636, 0.3, 0, wood);
    };
    for (const p of r.pts) {
      if (p.s < 24 || Math.round(p.s) % 8 > 1) continue;
      const lx = p.tz;
      const lz = -p.tx;
      post(p.x + lx * (hw - 0.6), p.z + lz * (hw - 0.6), p.y - 0.6);
      post(p.x - lx * (hw - 0.6), p.z - lz * (hw - 0.6), p.y - 0.6);
      this.g.at(p.x, p.z).box(p.x, p.y - 1.4, p.z, hw * 2, 0.3, 0.3, 0x5a4636, { surf: wood }, Math.atan2(p.tx, p.tz));
    }
    for (let x = platX0 + 4; x < platX1; x += 7) for (let z = platZ0 + 2; z < platZ1; z += 7) post(x, z, deckY - 0.6);

    // railings with festoon lights, gaps for the platform and the end ramp
    const festoon = [0xff5a5a, 0xffd25a, 0x5affc8, 0x5ab4ff, 0xff7ad9];
    let fi = 0;
    for (const side of [-1, 1]) {
      let runStart: Vector3 | null = null;
      let last: Vector3 | null = null;
      const flush = () => {
        if (runStart && last) {
          const cx = (runStart.x + last.x) / 2;
          const cz = (runStart.z + last.z) / 2;
          const len = Math.hypot(last.x - runStart.x, last.z - runStart.z);
          if (len > 1) this.boxCollider(cx, (runStart.y + last.y) / 2 + 0.55, cz, 0.2, 1.1, len, Math.atan2(last.x - runStart.x, last.z - runStart.z));
        }
        runStart = null;
        last = null;
      };
      for (let k = 0; k < pts.length; k += 2) {
        const p = pts[k]!;
        const lx = p.tz * side;
        const lz = -p.tx * side;
        const x = p.x + lx * (hw - 0.15);
        const z = p.z + lz * (hw - 0.15);
        const gap = (side < 0 && z > platZ0 + 1 && z < platZ1 - 1) || p.s < 8;
        if (gap) {
          flush();
          continue;
        }
        const g = this.g.at(x, z);
        g.box(x, p.y + 0.55, z, 0.12, 1.1, 0.12, PALETTE.cream, { surf: SURFACES.metal });
        if (k + 2 < pts.length) {
          const q = pts[k + 2]!;
          const x2 = q.x + q.tz * side * (hw - 0.15);
          const z2 = q.z - q.tx * side * (hw - 0.15);
          const len = Math.hypot(x2 - x, z2 - z);
          const yaw = Math.atan2(x2 - x, z2 - z);
          g.box((x + x2) / 2, (p.y + q.y) / 2 + 1.08, (z + z2) / 2, 0.1, 0.08, len, PALETTE.seaGlass, { surf: SURFACES.metal }, yaw);
          g.box((x + x2) / 2, (p.y + q.y) / 2 + 0.6, (z + z2) / 2, 0.06, 0.06, len, PALETTE.cream, { surf: SURFACES.metal }, yaw);
          // bulbs
          g.box((x + x2) / 2, (p.y + q.y) / 2 + 1.5, (z + z2) / 2, 0.14, 0.14, 0.14, festoon[fi++ % festoon.length]!, { surf: SURFACES.lamp, glow: -0.15 });
        }
        if (Math.round(p.s) % 16 < 2) {
          // lamp standard
          g.box(x, p.y + 1.9, z, 0.14, 3.8, 0.14, PALETTE.ink, { surf: SURFACES.metal });
          g.box(x, p.y + 3.95, z, 0.5, 0.4, 0.5, 0xffe7b0, { surf: SURFACES.lamp, glow: -0.22 });
          this.lampPositions.push(new Vector3(x, p.y, z));
        }
        if (!runStart) runStart = new Vector3(x, p.y, z);
        last = new Vector3(x, p.y, z);
      }
      flush();
    }
    // end rail, open where the kicker launches
    const ex = end.x;
    const ez = end.z;
    for (const sx of [-1, 1]) {
      const cx = ex + sx * (hw + 3.5) * 0.5;
      this.solidBox(cx, deckY + 0.55, ez - 0.2, hw - 3.5, 1.1, 0.2, PALETTE.seaGlass);
    }
    this.ramp(ex, ez - 6, Math.atan2(end.tx, end.tz), 8, 2.2, 6.5, 'Pier End', deckY);

    // kiosk
    const kz = r.pts[0]!.z + 58;
    const kx = r.pts[0]!.x - hw + 2;
    this.kiosk(kx, deckY, kz, Math.PI / 2, PALETTE.postbox);
    this.kiosk(platX1 - 4, deckY, platZ1 - 3, Math.PI, PALETTE.seaGlass);

    this.bigWheel(wheel.x, deckY, wheel.z);
  }

  private kiosk(x: number, y: number, z: number, yaw: number, stripe: number): void {
    const g = this.g.at(x, z);
    g.pushTRS(x, y, z, yaw);
    g.box(0, 1.3, 0, 3, 2.6, 2.6, PALETTE.cream, { surf: SURFACES.wood, ao: 0.2 });
    g.quad(new Vector3(-1.2, 1, 1.32), new Vector3(1.2, 1, 1.32), new Vector3(1.2, 2.2, 1.32), new Vector3(-1.2, 2.2, 1.32), 0xffffff, 0.2, true, SURFACES.shopfront);
    for (let i = 0; i < 6; i++) {
      const x0 = -1.7 + i * (3.4 / 6);
      g.box(x0 + 3.4 / 12, 2.95, 0.2, 3.4 / 6, 0.1, 3.4, i % 2 ? PALETTE.cream : stripe, { surf: SURFACES.fabric });
    }
    g.box(0, 3.3, 0, 0.9, 0.5, 0.9, stripe, { surf: SURFACES.lamp, glow: -0.3 });
    g.pop();
    this.boxCollider(x, y + 1.3, z, 3, 2.6, 2.6, yaw);
  }

  private bigWheel(x: number, deckY: number, z: number): void {
    const R = 13;
    const hubY = deckY + R + 2.2;
    this.wheelCentre.set(x, hubY, z);
    // supports (static)
    const g = this.g.at(x, z);
    for (const sz of [-1.6, 1.6]) {
      for (const sx of [-1, 1]) {
        const footX = x + sx * 7;
        const len = Math.hypot(7, R + 2.2);
        const ang = Math.atan2(7, R + 2.2) * -sx;
        g.push(_m.compose(_p.set((x + footX) / 2, deckY + (R + 2.2) / 2, z + sz), _q.setFromAxisAngle(new Vector3(0, 0, 1), ang), _s));
        g.box(0, 0, 0, 0.6, len, 0.6, 0xf6f1e4, { surf: SURFACES.steel });
        g.pop();
        this.boxCollider(footX, deckY + 1, z + sz, 1, 2, 1);
      }
    }
    g.cylinder(x, hubY, z, 0.5, 4.4, 10, 0xb8bcc4, 'z', 0xb8bcc4, 0.5, 0, SURFACES.steel);
    // rotating wheel
    const w = new GeoBuilder();
    const spokes = 16;
    const lights = [0xff5a8a, 0xffd25a, 0x5affe0, 0x7ab4ff];
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * Math.PI * 2;
      for (const sz of [-1.1, 1.1]) {
        w.push(_m.compose(_p.set(0, 0, sz), _q.setFromAxisAngle(new Vector3(0, 0, 1), a), _s));
        w.box(0, R / 2, 0, 0.16, R, 0.16, 0xf6f1e4, { surf: SURFACES.steel });
        w.pop();
        const a1 = ((i + 1) / spokes) * Math.PI * 2;
        const seg = 2 * R * Math.sin(Math.PI / spokes);
        w.push(_m.compose(_p.set(0, 0, sz), _q.setFromAxisAngle(new Vector3(0, 0, 1), (a + a1) / 2), _s));
        w.box(0, R * Math.cos(Math.PI / spokes), 0, seg + 0.1, 0.4, 0.3, 0xf6f1e4, { surf: SURFACES.steel });
        for (let k = 0; k < 4; k++) {
          const t = (k + 0.5) / 4 - 0.5;
          w.box(t * seg, R * Math.cos(Math.PI / spokes) + 0.28, 0, 0.16, 0.16, 0.16, lights[(i + k) % lights.length]!, {
            surf: SURFACES.lamp,
            glow: -0.12,
          });
        }
        w.pop();
      }
      // cross ties between the two rims
      w.push(_m.compose(_p.set(0, 0, 0), _q.setFromAxisAngle(new Vector3(0, 0, 1), a), _s));
      w.box(0, R, 0, 0.14, 0.14, 2.2, 0xf6f1e4, { surf: SURFACES.steel });
      w.box(0, R * 0.5, 0, 0.1, 0.1, 2.2, lights[i % lights.length]!, { surf: SURFACES.lamp, glow: -0.12 });
      w.pop();
    }
    const wheel = new Group();
    const wm = new Mesh(w.build(), worldMaterial());
    wm.castShadow = true;
    wheel.add(wm);
    wheel.position.copy(this.wheelCentre);
    this.root.add(wheel);
    this.wheel = wheel;
    // gondolas stay level
    const cab = new GeoBuilder();
    cab.box(0, -1.1, 0, 1.6, 1.3, 1.4, PALETTE.marmalade, { surf: SURFACES.carPaint, bevel: 0.12 });
    cab.box(0, -0.35, 0, 1.8, 0.16, 1.6, PALETTE.cream, { surf: SURFACES.carPaint });
    cab.box(0, -0.1, 0, 0.1, 0.5, 0.1, 0x888888, { surf: SURFACES.steel });
    cab.quad(new Vector3(-0.6, -1.3, 0.71), new Vector3(0.6, -1.3, 0.71), new Vector3(0.6, -0.7, 0.71), new Vector3(-0.6, -0.7, 0.71), 0xffffff, 0.3, true, SURFACES.window);
    const gond = new InstancedMesh(cab.build(), worldMaterial(), spokes);
    gond.castShadow = true;
    gond.frustumCulled = false;
    this.gondolas = gond;
    this.root.add(gond);
    this.updateWheel(0);
  }

  private updateWheel(dt: number): void {
    if (!this.wheel || !this.gondolas) return;
    this.wheelAngle = (this.wheelAngle + dt * 0.06) % (Math.PI * 2);
    this.wheel.rotation.z = this.wheelAngle;
    const n = this.gondolas.count;
    const R = 13;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + this.wheelAngle + Math.PI / 2;
      _p.set(this.wheelCentre.x - Math.sin(a) * R, this.wheelCentre.y + Math.cos(a) * R, this.wheelCentre.z);
      _m.makeTranslation(_p.x, _p.y, _p.z);
      this.gondolas.setMatrixAt(i, _m);
    }
    this.gondolas.instanceMatrix.needsUpdate = true;
  }

  // ---- the lighthouse ---------------------------------------------------------------

  private lighthouse(): void {
    const { x, z } = LANDMARKS.lighthouse;
    const y = this.ground(x, z) - 0.3;
    const g = this.g.at(x, z);
    const H = 21;
    const bands = 6;
    for (let i = 0; i < bands; i++) {
      const t0 = i / bands;
      const t1 = (i + 1) / bands;
      const r0 = 3.4 - t0 * 1.1;
      const r1 = 3.4 - t1 * 1.1;
      g.cylinder(x, y + (t0 + t1) * 0.5 * H, z, r0, H / bands, 20, i % 2 ? PALETTE.postbox : 0xfaf6ee, 'y', 0xfaf6ee, r1, 0, SURFACES.paint);
    }
    // windows up the tower
    for (let i = 1; i < 4; i++) g.box(x, y + i * 5, z + 3.25 - i * 0.27, 0.6, 1, 0.1, 0x1c2b45, { surf: SURFACES.window, glow: 0.5 });
    g.cylinder(x, y + H + 0.2, z, 3.2, 0.4, 20, PALETTE.ink, 'y', PALETTE.ink, 3.2, 0, SURFACES.metal);
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      g.box(x + Math.cos(a) * 3, y + H + 0.9, z + Math.sin(a) * 3, 0.08, 1, 0.08, PALETTE.ink, { surf: SURFACES.metal });
    }
    g.cylinder(x, y + H + 1.4, z, 3.05, 0.08, 20, PALETTE.ink, 'y', PALETTE.ink, 3.05, 0, SURFACES.metal);
    g.cylinder(x, y + H + 1.8, z, 1.9, 2.8, 12, 0xfff1c4, 'y', 0xfff1c4, 1.9, -0.05, SURFACES.lamp);
    g.cylinder(x, y + H + 3.9, z, 2.2, 1.6, 12, PALETTE.postbox, 'y', PALETTE.postbox, 0, 0, SURFACES.metal);
    // keeper's cottage
    g.pushTRS(x + 9, this.ground(x + 9, z - 4) - 0.2, z - 4, 0.2);
    g.box(0, 1.9, 0, 8, 3.8, 6, 0xfaf6ee, { surf: SURFACES.paint, ao: 0.2 });
    g.gable(0, 3.8, 0, 6, 2.4, 8, PALETTE.roofSlate, 0xfaf6ee, Math.PI / 2, 0.3, SURFACES.slate, SURFACES.paint);
    g.quad(new Vector3(-0.5, 0, 3.02), new Vector3(0.5, 0, 3.02), new Vector3(0.5, 2.1, 3.02), new Vector3(-0.5, 2.1, 3.02), PALETTE.postbox, 0, false, SURFACES.wood);
    for (const wx of [-2.6, 2.6]) g.quad(new Vector3(wx - 0.6, 1, 3.02), new Vector3(wx + 0.6, 1, 3.02), new Vector3(wx + 0.6, 2.4, 3.02), new Vector3(wx - 0.6, 2.4, 3.02), 0xffffff, 0.45, true, SURFACES.window);
    g.pop();
    this.boxCollider(x + 9, this.ground(x + 9, z - 4) + 1.9, z - 4, 8, 3.8, 6, 0.2);
    this.physics.world.createCollider(
      RAPIER.ColliderDesc.cylinder(H / 2 + 2, 3.2).setTranslation(x, y + H / 2 + 2, z).setCollisionGroups(GROUPS.static),
      this.body,
    );
    // rotating beams
    this.beamMat = new ShaderMaterial({
      uniforms: { uOpacity: { value: 0 }, uColor: { value: new Color(1, 0.9, 0.68) } },
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uOpacity; uniform vec3 uColor;
        varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main() {
          float along = pow(1.0 - vUv.y, 1.6);
          float face = pow(abs(dot(normalize(vN), normalize(vV))), 2.0);
          gl_FragColor = vec4(uColor * along * face * uOpacity, 1.0);
        }`,
    });
    const cone = new CylinderGeometry(7, 0.35, 90, 16, 1, true);
    cone.translate(0, 45, 0);
    cone.rotateZ(-Math.PI / 2);
    const beam = new Group();
    const b1 = new Mesh(cone, this.beamMat);
    const b2 = new Mesh(cone, this.beamMat);
    b2.rotation.y = Math.PI;
    beam.add(b1, b2);
    beam.position.set(x, y + H + 1.9, z);
    this.beam = beam;
    this.root.add(beam);
  }

  // ---- docks ---------------------------------------------------------------------

  private cranes(): void {
    for (const cx of [222, 258]) {
      const g = this.g.at(cx, 60);
      const base = this.ground(cx, 58);
      const H = 26;
      const col = cx < 240 ? PALETTE.marmalade : PALETTE.postbox;
      for (const lx of [-5, 5]) {
        for (const lz of [53, 63]) {
          g.box(cx + lx, base + H / 2, lz, 0.9, H, 0.9, col, { surf: SURFACES.metal });
          g.box(cx + lx, base + 0.4, lz, 1.6, 0.8, 1.6, 0x3a3a3a, { surf: SURFACES.steel });
          this.boxCollider(cx + lx, base + H / 2, lz, 0.9, H, 0.9);
        }
        g.box(cx + lx, base + H - 1, 58, 0.8, 0.8, 10, col, { surf: SURFACES.metal });
        g.box(cx + lx, base + 8, 58, 0.5, 0.5, 10, col, { surf: SURFACES.metal });
      }
      // boom out over the water and a counterweight arm
      g.box(cx, base + H + 0.6, 66, 11, 1.4, 62, col, { surf: SURFACES.metal });
      g.box(cx, base + H + 2.2, 46, 6, 3, 6, 0x4a5060, { surf: SURFACES.concrete });
      g.box(cx, base + H - 1.4, 74, 4, 3, 4, 0x2e3440, { surf: SURFACES.metal });
      g.cylinder(cx, base + H - 9, 74, 0.05, 14, 4, 0x222222);
      g.box(cx, base + H - 16.2, 74, 2.4, 0.6, 6, 0x444444, { surf: SURFACES.steel });
      g.box(cx, base + H + 1.5, 97, 0.5, 0.5, 0.5, 0xff3030, { surf: SURFACES.lamp, glow: -0.1 });
      g.box(cx, base + H + 4, 46, 0.5, 0.5, 0.5, 0xff3030, { surf: SURFACES.lamp, glow: -0.1 });
    }
  }

  private container(x: number, y: number, z: number, yaw: number, color: number, long = true): void {
    const len = long ? 12 : 6;
    const g = this.g.at(x, z);
    g.box(x, y + 1.3, z, 2.45, 2.6, len, color, { surf: SURFACES.metal, ao: 0.15 }, yaw);
  }

  /** A painted pad: a dark square, a yellow ring and a big white H. */
  private helipad(x: number, z: number): void {
    const y = this.ground(x, z) + 0.03;
    const g = this.g.at(x, z);
    g.box(x, y, z, 15, 0.05, 15, 0x3b3f46, { surf: SURFACES.plain });
    const n = 20;
    const r = 5.6;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      g.box(x + Math.sin(a) * r, y + 0.03, z + Math.cos(a) * r, 0.5, 0.04, 1.9, 0xf2b84a, { surf: SURFACES.plain }, a);
    }
    g.box(x - 1.3, y + 0.03, z, 0.6, 0.04, 4.2, 0xf6f2e8, { surf: SURFACES.plain });
    g.box(x + 1.3, y + 0.03, z, 0.6, 0.04, 4.2, 0xf6f2e8, { surf: SURFACES.plain });
    g.box(x, y + 0.03, z, 2.0, 0.04, 0.6, 0xf6f2e8, { surf: SURFACES.plain });
  }

  private containers(): void {
    const rng = this.rng;
    const cols = PALETTE.container;
    // stacks along the quay
    for (let z = 76; z < 222; z += 14) {
      for (const x of [184.5, 190.5]) {
        if (rng.chance(0.25)) continue;
        const h = rng.int(1, 3);
        // the helipad's gap (the dice still roll, so the other stacks stay put)
        if (Math.abs(z - HELIPAD.z) < 6 + HELIPAD.clear + 2) continue;
        // the Harbour Bridge's way over the quay (likewise after the dice)
        if (Math.abs(z - HARBOUR_BRIDGE_QUAY.z) < 6 + HARBOUR_BRIDGE_QUAY.clear) continue;
        // and the first row, where the ship's stern ramp comes down
        if (z < SHIP.ramp.z1 + 4) continue;
        const ground = this.ground(x, z);
        for (let k = 0; k < h; k++) this.container(x, ground + k * 2.6, z, 0, rng.pick(cols));
        this.boxCollider(x, ground + h * 1.3, z, 2.45, h * 2.6, 12);
      }
    }
    // drift yard obstacles
    const yard = ZONES.find((zn) => zn.name === 'Drift Yard');
    if (yard) {
      const spots: [number, number, number][] = [
        [214, -36, 0.1],
        [270, -30, 1.4],
        [268, 44, 0.3],
        [206, 48, 1.57],
      ];
      for (const [x, z, yaw] of spots) {
        const y = this.ground(x, z);
        this.container(x, y, z, yaw, rng.pick(cols));
        if (rng.chance(0.6)) this.container(x, y + 2.6, z, yaw, rng.pick(cols));
        this.boxCollider(x, y + 2.6, z, 2.45, 5.2, 12, yaw);
      }
    }
  }

  // ---- the front ------------------------------------------------------------------

  private beachHuts(): void {
    const rng = this.rng;
    const cols = [PALETTE.postbox, PALETTE.seaGlass, PALETTE.marmalade, 0xf4d68a, 0x9ec4d8, 0xd9b8d6, 0xc8dba6, 0xffffff];
    const z = 213;
    for (let x = -112; x < 150; x += 4.2) {
      if (x > 24 && x < 58) continue;
      if (Math.floor((x + 112) / 4.2) % 9 === 8) continue;
      const y = this.ground(x, z) - 0.1;
      if (y < 0.8) continue;
      const g = this.g.at(x, z);
      const c = rng.pick(cols);
      g.pushTRS(x, y, z, Math.PI);
      g.box(0, 0.25, 0, 2.6, 0.5, 2.8, 0x8a6a4a, { surf: SURFACES.wood });
      g.box(0, 1.6, 0, 2.2, 2.2, 2.2, c, { surf: SURFACES.wood, ao: 0.2 });
      g.gable(0, 2.7, 0, 2.2, 0.8, 2.2, 0xfaf6ee, c, 0, 0.2, SURFACES.wood, SURFACES.wood);
      g.quad(new Vector3(-0.55, 0.55, 1.12), new Vector3(0.55, 0.55, 1.12), new Vector3(0.55, 2.3, 1.12), new Vector3(-0.55, 2.3, 1.12), rng.chance(0.5) ? 0xffffff : PALETTE.ink, 0, false, SURFACES.wood);
      g.pop();
      this.boxCollider(x, y + 1.4, z, 2.6, 2.8, 2.8);
    }
  }

  /**
   * A day at the beach: towels on the sand below the huts, and striped
   * parasols, deckchairs and beach balls beside them (loose props, made by
   * world/props.ts), kept clear of the pier and the two beach ramps.
   */
  private beachDay(): void {
    const rng = new Rng(SEED ^ 0xbeac);
    const towels = [0xf4d68a, 0x9ec4d8, 0xe8a49a, 0xc8dba6, 0xffffff, 0xd8412f];
    let n = 0;
    for (let x = -104; x < 148; x += rng.range(11, 17)) {
      if (x > 16 && x < 64) continue;
      if (Math.abs(x + 64) < 9 || Math.abs(x - 106) < 9) continue;
      // the dry sand between the huts (z 213) and the water's edge (about z 234)
      const z = rng.range(219, 222.5);
      const y = this.ground(x, z);
      if (y < 0.9 || this.terrain.coastDistance(x, z) < 6) continue;
      const g = this.g.at(x, z);
      // the parasol (a loose prop: a car bowls it over)
      this.beachProps.push({ kind: 'parasol', x, z, yaw: rng.range(0, Math.PI * 2) });
      // a towel or two on the sand
      for (let t = 0; t < 1 + (n % 2); t++) {
        const tx = x + (t ? 1.3 : -1.2) + rng.range(-0.3, 0.3);
        const tz = z + rng.range(0.2, 1.2);
        g.box(tx, this.ground(tx, tz) + 0.03, tz, 0.9, 0.03, 1.8, rng.pick(towels), { surf: SURFACES.fabric }, rng.range(-0.3, 0.3));
      }
      // deckchairs facing the sea, and now and then a beach ball
      const dry = (px: number, pz: number) => this.ground(px, pz) > 0.8 && this.terrain.coastDistance(px, pz) > 3;
      for (const dx of [-1.4, 1.4]) {
        const yaw = rng.range(-0.3, 0.3);
        if (rng.chance(0.25) || !dry(x + dx, z + 2.6)) continue;
        this.beachProps.push({ kind: 'deckchair', x: x + dx, z: z + 2.6, yaw });
      }
      const bx = x + rng.range(-3, 3);
      const bz = z + rng.range(1.5, 4);
      if (n % 3 === 1 && dry(bx, bz)) this.beachProps.push({ kind: 'ball', x: bx, z: bz, yaw: 0 });
      n++;
    }
  }

  /** Bunting along the promenade: strings of little flags sagging between tall poles. */
  private bunting(): void {
    // the poles stand in the promenade's railing, each on one of its posts
    // (every 2.5 m from x -128, with every sixteenth left out as a way down
    // to the sand), so they are in nobody's way
    const z = 205.5;
    const cols = [PALETTE.postbox, PALETTE.marmalade, 0xf4d68a, PALETTE.seaGlass, 0x5b8fd8, 0xffffff];
    const poles: number[] = [];
    for (let x = -126; x <= 158; x += 18) {
      let n = Math.round((x + 128) / 2.5);
      if (n % 16 === 15) n++;
      const px = -128 + n * 2.5;
      if (!(px > 22 && px < 58) && px <= 160 && this.ground(px, z) > 1.5) poles.push(px);
    }
    let flag = 0;
    for (const x of poles) {
      const y = this.ground(x, z);
      this.g.at(x, z).box(x, y + 2.4, z, 0.12, 4.8, 0.12, PALETTE.seaGlass, { surf: SURFACES.metal });
      this.boxCollider(x, y + 2.4, z, 0.16, 4.8, 0.16);
    }
    for (let i = 1; i < poles.length; i++) {
      const x0 = poles[i - 1]!;
      const x1 = poles[i]!;
      if (x1 - x0 > 21) continue;
      const y0 = this.ground(x0, z) + 4.7;
      const y1 = this.ground(x1, z) + 4.7;
      const g = this.g.at((x0 + x1) / 2, z);
      const at = (t: number) => new Vector3(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - Math.sin(t * Math.PI) * 1.1, z);
      const seg = 6;
      for (let k = 0; k < seg; k++) g.beam(at(k / seg), at((k + 1) / seg), 0.02, 0.02, 0xf2f0ea, { surf: SURFACES.plain });
      const nFlags = Math.floor((x1 - x0) / 0.7);
      for (let k = 1; k < nFlags; k++) {
        const t = k / nFlags;
        const p = at(t);
        const c = cols[flag++ % cols.length]!;
        const a = new Vector3(p.x - 0.17, p.y, z);
        const b = new Vector3(p.x + 0.17, p.y, z);
        const tip = new Vector3(p.x, p.y - 0.36, z);
        g.tri(a, b, tip, c, 0, undefined, undefined, SURFACES.fabric);
        g.tri(b, a, tip, c, 0, undefined, undefined, SURFACES.fabric);
      }
    }
  }

  /** A few fishing boats moored in the harbour, east of the quay. */
  private boats(): void {
    const spots: [number, number, number, number][] = [
      [214, 196, 0.1, 0x2e5a8a],
      [222, 204, -0.15, 0xd8412f],
      [214, 214, 0.05, 0x2e5a4a],
      [228, 222, 0.2, 0xf2f0ea],
    ];
    for (const [x, z, yaw, hull] of spots) {
      // only on open water
      if ([[0, 0], [0, 4], [0, -4]].some(([dx, dz]) => this.ground(x + dx!, z + dz!) > -1)) continue;
      const g = this.g.at(x, z);
      g.pushTRS(x, 0, z, yaw);
      g.box(0, 0.1, 0, 2.6, 1.2, 7, hull, { surf: SURFACES.paint, taperX: 1.15, bevel: 0.1 });
      g.box(0, 0.35, 3.6, 1.6, 0.7, 1.4, hull, { surf: SURFACES.paint, taperX: 0.3, taperZ: 0.5 });
      g.box(0, 0.72, 0, 2.8, 0.1, 7.2, 0xf6f2ea, { surf: SURFACES.wood });
      g.box(0, 1.6, -1.2, 1.7, 1.7, 2.0, 0xf6f2ea, { surf: SURFACES.paint });
      g.box(0, 1.9, -0.18, 1.5, 0.7, 0.05, 0x2c3e5c, { surf: SURFACES.window, glow: 0.3, unitUV: true });
      g.box(0, 2.5, -1.2, 1.9, 0.12, 2.2, hull, { surf: SURFACES.paint });
      g.box(0, 3.6, 1.2, 0.1, 5.4, 0.1, 0x5a4a3a, { surf: SURFACES.wood });
      g.box(0, 2.4, 2.4, 0.06, 0.06, 2.4, 0x5a4a3a, { surf: SURFACES.wood });
      g.box(0.5, 0.95, 2.2, 1.0, 0.4, 1.0, 0x8a9a6a, { surf: SURFACES.fabric });
      g.box(-0.6, 0.9, 2.6, 0.6, 0.3, 0.6, 0xf2932e, { surf: SURFACES.plain });
      g.pop();
      this.boxCollider(x, 0.6, z, 2.8, 2.2, 7.4, yaw);
    }
  }

  private promenade(): void {
    // railing between the promenade and the beach
    const z = 205.5;
    let runStart: number | null = null;
    let prevX = 0;
    const flush = (x1: number) => {
      if (runStart !== null && x1 - runStart > 1) {
        const cx = (runStart + x1) / 2;
        this.boxCollider(cx, this.ground(cx, z) + 0.55, z, x1 - runStart, 1.1, 0.2);
      }
      runStart = null;
    };
    for (let x = -128; x <= 160; x += 2.5) {
      const gap = (x > 30 && x < 50) || Math.floor((x + 128) / 2.5) % 16 === 15;
      if (gap) {
        flush(prevX);
        continue;
      }
      const y = this.ground(x, z);
      if (y < 1.5) {
        flush(prevX);
        continue;
      }
      const g = this.g.at(x, z);
      g.box(x, y + 0.55, z, 0.1, 1.1, 0.1, PALETTE.seaGlass, { surf: SURFACES.metal });
      if (runStart !== null) {
        const y0 = this.ground(prevX, z);
        g.box((x + prevX) / 2, (y + y0) / 2 + 1.05, z, 2.5, 0.08, 0.1, PALETTE.seaGlass, { surf: SURFACES.metal });
        g.box((x + prevX) / 2, (y + y0) / 2 + 0.55, z, 2.5, 0.05, 0.05, PALETTE.cream, { surf: SURFACES.metal });
      } else runStart = x;
      prevX = x;
    }
    flush(prevX);
  }

  private marketSquare(): void {
    const fx = 20;
    const fz = 92;
    const y = this.ground(fx, fz);
    const g = this.g.at(fx, fz);
    g.cylinder(fx, y + 0.35, fz, 3.6, 0.7, 20, 0xd9ccb2, 'y', 0x4fa8b8, 3.6, 0, SURFACES.stone);
    g.cylinder(fx, y + 0.72, fz, 3.1, 0.06, 20, 0x5fb8c5, 'y', 0x6fc8d5, 3.1, 0, SURFACES.glass);
    g.cylinder(fx, y + 1.6, fz, 0.5, 2.2, 10, 0xd9ccb2, 'y', 0xd9ccb2, 0.4, 0, SURFACES.stone);
    g.cylinder(fx, y + 2.8, fz, 1.4, 0.3, 14, 0xd9ccb2, 'y', 0x6fc8d5, 1.4, 0, SURFACES.stone);
    g.box(fx, y + 3.6, fz, 0.6, 1.2, 0.6, 0xe0b040, { surf: SURFACES.metal, glow: 0 });
    this.physics.world.createCollider(
      RAPIER.ColliderDesc.cylinder(0.5, 3.6).setTranslation(fx, y + 0.5, fz).setCollisionGroups(GROUPS.static),
      this.body,
    );
    // stalls down both sides of the square
    const rng = this.rng;
    const stripes = [PALETTE.postbox, PALETTE.seaGlass, PALETTE.marmalade, 0x2e5a4a];
    for (const side of [-1, 1]) {
      for (let z = 58; z < 114; z += 7.5) {
        if (Math.abs(z - fz) < 6) continue;
        if (rng.chance(0.2)) continue;
        const x = fx + side * 7.6;
        const sy = this.ground(x, z);
        const s = rng.pick(stripes);
        const sg = this.g.at(x, z);
        sg.pushTRS(x, sy, z, side > 0 ? -Math.PI / 2 : Math.PI / 2);
        sg.box(0, 0.45, 0, 3.4, 0.9, 1.6, 0x8a6a4a, { surf: SURFACES.wood });
        for (let k = 0; k < 4; k++) {
          sg.box(-1.2 + k * 0.8, 1.02, 0.1, 0.6, 0.24, 1.1, rng.pick([0xf2932e, 0xd8412f, 0xc8dba6, 0xf4d68a, 0x9a3a5a]), { surf: SURFACES.plain });
        }
        for (const px of [-1.6, 1.6]) for (const pz of [-0.7, 0.7]) sg.box(px, 1.25, pz, 0.08, 2.5, 0.08, 0xdddddd, { surf: SURFACES.metal });
        for (let k = 0; k < 6; k++) sg.box(-1.6 + 3.2 * ((k + 0.5) / 6), 2.55, 0, 3.2 / 6, 0.08, 2.0, k % 2 ? PALETTE.cream : s, { surf: SURFACES.fabric });
        sg.pop();
        this.boxCollider(x, sy + 0.6, z, 1.6, 1.2, 3.4);
      }
    }
  }

  private ramps_(): void {
    const L = LAUNCH_RAMP;
    this.ramp(L.x, L.z, L.yaw, L.length, L.height, L.width, 'Jumpers Point');
    this.ramp(222, 6, Math.PI / 2, 9, 2.4, 6, 'Drift Yard Kicker');
    this.ramp(250, 20, -Math.PI / 2, 12, 3.6, 7, 'Yard Leap');
    this.ramp(-60, 224, -Math.PI / 2, 8, 1.8, 5, 'Beach Hop');
    this.ramp(110, 224, Math.PI / 2, 10, 2.6, 6, 'Sand Launcher');
    this.ramp(20, 64, Math.PI, 7, 1.4, 5, 'Market Kicker');
    this.ramp(-262, 214, 0, 10, 2.8, 6, 'Lighthouse Lip');
    this.ramp(186, 230, 0, 9, 2.4, 6, 'Quay Jump');
  }

  /** Rock wall closing the north of the map, so the horizon never shows a seam. */
  // ---- the airfield ------------------------------------------------------------------

  /**
   * On the Downs: a painted runway (with its numbers, read as you line up),
   * an apron, two open hangars you can drive into, a control tower, a
   * windsock and lamps along the runway edges that glow at night.
   */
  private airfield(): void {
    const A = AIRFIELD;
    const rw = A.runway;
    const y = this.ground(0, rw.z);
    const len = rw.x1 - rw.x0;
    const hw = rw.width / 2;
    const white = 0xf3f1ea;
    const paint = { surf: SURFACES.plain };
    // the apron first, then the runway over its edge
    const ap = A.apron;
    const apZ0 = Math.min(ap.z0, rw.z + hw);
    this.g.at(0, (apZ0 + ap.z1) / 2).box(0, y + 0.025, (apZ0 + ap.z1) / 2, ap.x1 - ap.x0, 0.05, ap.z1 - apZ0, 0xa9a59b, { surf: SURFACES.concrete });
    // the runway in pieces, so each sits in its own part of the town's meshes
    const pieces = 6;
    for (let i = 0; i < pieces; i++) {
      const x = rw.x0 + (len * (i + 0.5)) / pieces;
      this.g.at(x, rw.z).box(x, y + 0.04, rw.z, len / pieces + 0.02, 0.06, rw.width, 0x3a3d42, { surf: SURFACES.asphalt });
    }
    const top = y + 0.075;
    for (let x = rw.x0 + 4; x < rw.x1 - 4; x += 32) {
      const g = this.g.at(x + 16, rw.z);
      const l = Math.min(32, rw.x1 - 4 - x);
      g.box(x + l / 2, top, rw.z - hw + 0.9, l, 0.02, 0.5, white, paint);
      g.box(x + l / 2, top, rw.z + hw - 0.9, l, 0.02, 0.5, white, paint);
    }
    // centre line, and the thresholds and touchdown bars at each end
    for (let x = rw.x0 + 44; x < rw.x1 - 44; x += 16) this.g.at(x, rw.z).box(x, top, rw.z, 8, 0.02, 0.6, white, paint);
    for (const end of [-1, 1]) {
      const xe = end < 0 ? rw.x0 : rw.x1;
      const g = this.g.at(xe, rw.z);
      for (const k of [-4, -3, -2, -1, 1, 2, 3, 4]) g.box(xe - end * 10, top, rw.z + k * 2.4 - Math.sign(k) * 0.6, 14, 0.02, 1.3, white, paint);
      for (const k of [-1, 1]) g.box(xe - end * 62, top, rw.z + k * 5.5, 14, 0.02, 2.2, white, paint);
      // the number: heading east from the west end reads 09, west from the east end reads 27
      this.runwayNumber(end < 0 ? '09' : '27', xe - end * 34, rw.z, -end, top);
    }
    // runway edge lamps (white), and the ends (green going in, red at the far end)
    for (let x = rw.x0; x <= rw.x1 + 0.1; x += 28) {
      const g = this.g.at(x, rw.z);
      for (const s of [-1, 1]) g.box(x, y + 0.2, rw.z + s * (hw + 1.2), 0.3, 0.3, 0.3, 0xfff2c8, { surf: SURFACES.lamp, glow: -0.25 });
    }
    for (const end of [-1, 1]) {
      const xe = (end < 0 ? rw.x0 : rw.x1) + end * 2;
      const g = this.g.at(xe, rw.z);
      for (let k = -hw + 2; k <= hw - 2 + 0.1; k += 4) g.box(xe, y + 0.2, rw.z + k, 0.3, 0.3, 0.3, end < 0 ? 0x3ddc84 : 0xff4a3d, { surf: SURFACES.lamp, glow: -0.25 });
    }
    // a yellow taxi line from each hangar to the runway
    for (const hx of A.hangars) {
      const g = this.g.at(hx, (A.hangarZ + rw.z) / 2);
      const z0 = A.hangarZ - 10;
      const z1 = rw.z + hw + 0.5;
      g.box(hx, y + 0.06, (z0 + z1) / 2, 0.45, 0.02, z0 - z1, 0xf2b84a, paint);
    }
    for (const hx of A.hangars) this.hangar(hx, A.hangarZ, y);
    this.tower(A.tower.x, A.tower.z, this.ground(A.tower.x, A.tower.z));
    this.windsock(A.windsock.x, A.windsock.z, this.ground(A.windsock.x, A.windsock.z));
  }

  /** Two seven-segment digits painted on the runway, the right way up for a plane heading `dir` (1 east, -1 west). */
  private runwayNumber(text: string, x: number, z: number, dir: number, y: number): void {
    const SEG: Record<string, string> = { '0': 'abcdef', '2': 'abdeg', '7': 'abc', '9': 'abcdfg' };
    const H = 9;
    const W = 4.6;
    const T = 1.1;
    const g = this.g.at(x, z);
    // "up" on the paint points the way the plane is going (along x), "right" is its right-hand side
    const ux = dir;
    const rz = dir;
    const put = (lr: number, lu: number, sr: number, su: number) => g.box(x + lu * ux, y, z + lr * rz, su, 0.02, sr, 0xf3f1ea, { surf: SURFACES.plain });
    text.split('').forEach((ch, i) => {
      const ox = (i - (text.length - 1) / 2) * (W + 2.4);
      const segs = SEG[ch] ?? '';
      const hW = W / 2;
      const hH = H / 2;
      if (segs.includes('a')) put(ox, hH - T / 2, W, T);
      if (segs.includes('g')) put(ox, 0, W, T);
      if (segs.includes('d')) put(ox, -hH + T / 2, W, T);
      if (segs.includes('b')) put(ox + hW - T / 2, hH / 2, T, hH);
      if (segs.includes('c')) put(ox + hW - T / 2, -hH / 2, T, hH);
      if (segs.includes('f')) put(ox - hW + T / 2, hH / 2, T, hH);
      if (segs.includes('e')) put(ox - hW + T / 2, -hH / 2, T, hH);
    });
  }

  /** An open-fronted hangar with an arched roof, its mouth facing the runway (north). */
  private hangar(x: number, z: number, y: number): void {
    const W = 40;
    const D = 26;
    const H = 7;
    const rise = 6.5;
    const N = 10;
    const walls = 0x9aa5ae;
    const roof = 0x7f8c96;
    const inner = 0x5d666e;
    const g = this.g.at(x, z);
    // local frame: front (the open side) at -z in the world
    const P = (lx: number, ly: number, lz: number) => new Vector3(x + lx, y + ly, z - lz);
    const arch: [number, number][] = [];
    for (let k = 0; k <= N; k++) {
      const a = (Math.PI * k) / N;
      arch.push([(W / 2) * Math.cos(a), H + rise * Math.sin(a)]);
    }
    for (let k = 0; k < N; k++) {
      const [x0, y0] = arch[k]!;
      const [x1, y1] = arch[k + 1]!;
      // outside, and the same panels seen from inside
      g.quad(P(x0, y0, -D / 2), P(x0, y0, D / 2), P(x1, y1, D / 2), P(x1, y1, -D / 2), roof, 0, false, SURFACES.metal);
      g.quad(P(x0, y0, -D / 2), P(x1, y1, -D / 2), P(x1, y1, D / 2), P(x0, y0, D / 2), inner, 0, false, SURFACES.metal);
      // the arched ends above the walls: closed at the back, and over the door
      for (const [lz, outward] of [[-D / 2, 1], [D / 2, -1]] as const) {
        const c = P(0, H, lz);
        const a = P(x0, y0, lz);
        const b = P(x1, y1, lz);
        if (outward > 0) {
          g.tri(c, a, b, walls, 0, undefined, undefined, SURFACES.metal);
          g.tri(c, b, a, inner, 0, undefined, undefined, SURFACES.metal);
        } else {
          g.tri(c, b, a, walls, 0, undefined, undefined, SURFACES.metal);
          g.tri(c, a, b, inner, 0, undefined, undefined, SURFACES.metal);
        }
      }
    }
    // back and side walls (solid), dark inside so the mouth reads as open, a
    // lintel over the door, and an oil-stained floor
    g.box(x, y + H / 2, z + D / 2 - 0.3, W, H, 0.6, walls, { surf: SURFACES.metal });
    for (const s of [-1, 1]) g.box(x + s * (W / 2 - 0.3), y + H / 2, z, 0.6, H, D, walls, { surf: SURFACES.metal });
    g.box(x, y + H / 2, z + D / 2 - 0.62, W - 1.3, H - 0.1, 0.04, inner, { surf: SURFACES.metal });
    for (const s of [-1, 1]) g.box(x + s * (W / 2 - 0.62), y + H / 2, z + 0.3, 0.04, H - 0.1, D - 0.9, inner, { surf: SURFACES.metal });
    g.box(x, y + 0.06, z + 0.3, W - 1.3, 0.02, D - 0.9, 0x6f6c66, { surf: SURFACES.concrete });
    g.box(x, y + H - 0.45, z - D / 2 + 0.3, W, 0.9, 0.6, PALETTE.marmalade, { surf: SURFACES.metal });
    this.boxCollider(x, y + H / 2, z + D / 2 - 0.3, W, H, 0.6);
    for (const s of [-1, 1]) this.boxCollider(x + s * (W / 2 - 0.3), y + H / 2, z, 0.6, H, D);
    // the roof as one solid half-barrel above the walls
    const pts: number[] = [];
    for (const [ax, ay] of arch) for (const lz of [-D / 2, D / 2]) pts.push(x + ax, y + ay, z - lz);
    const desc = RAPIER.ColliderDesc.convexHull(new Float32Array(pts));
    if (desc) this.physics.world.createCollider(desc.setFriction(0.7).setCollisionGroups(GROUPS.static), this.body);
  }

  /** A white tower with a glass cab and a beacon on top. */
  private tower(x: number, z: number, y: number): void {
    const g = this.g.at(x, z);
    g.box(x, y + 7, z, 5, 14, 5, 0xf1ede2, { surf: SURFACES.paint, ao: 0.15 });
    g.box(x, y + 14.25, z, 7.5, 0.5, 7.5, 0xd9d4c6, { surf: SURFACES.concrete });
    g.box(x, y + 16.2, z, 7, 3.4, 7, 0x203a52, { surf: SURFACES.glass, taperX: 1.08, taperZ: 1.08 });
    g.box(x, y + 18.1, z, 8.2, 0.45, 8.2, 0xf1ede2, { surf: SURFACES.paint });
    g.cylinder(x + 2.4, y + 19.8, z + 2.4, 0.08, 3.2, 6, PALETTE.ink, 'y', PALETTE.ink, 0.08, 0, SURFACES.metal);
    g.box(x, y + 18.65, z, 0.6, 0.6, 0.6, 0xff4a3d, { surf: SURFACES.lamp, glow: 1 });
    // a door and a band of windows down the stair core
    g.box(x, y + 1.2, z - 2.52, 1.2, 2.3, 0.06, PALETTE.ink, { surf: SURFACES.wood });
    for (let k = 0; k < 3; k++) g.box(x, y + 4 + k * 3.4, z - 2.52, 0.9, 1.4, 0.06, 0x203a52, { surf: SURFACES.glass });
    this.boxCollider(x, y + 7, z, 5, 14, 5);
    this.boxCollider(x, y + 16.4, z, 8, 4.4, 8);
  }

  /** An orange and white sock on a pole, blowing off the sea. */
  private windsock(x: number, z: number, y: number): void {
    const g = this.g.at(x, z);
    g.cylinder(x, y + 3.5, z, 0.1, 7, 8, PALETTE.ink, 'y', PALETTE.ink, 0.08, 0, SURFACES.metal);
    g.box(x, y + 6.9, z + 0.4, 0.12, 0.12, 0.8, PALETTE.ink, { surf: SURFACES.metal });
    const cols = [0xff6a3d, 0xf6f2e8, 0xff6a3d, 0xf6f2e8];
    for (let i = 0; i < cols.length; i++) {
      const r0 = 0.55 - i * 0.09;
      g.cylinder(x + 0.06 * i, y + 6.85 - i * 0.12, z + 1.25 + i * 0.75, r0, 0.75, 10, cols[i]!, 'z', cols[i]!, r0 - 0.09, 0, SURFACES.fabric);
    }
    this.boxCollider(x, y + 3.5, z, 0.3, 7, 0.3);
  }

  // ---- vegetation -----------------------------------------------------------------

  private palms(): void {
    const spots: Vector3[] = [];
    for (let x = -120; x < 160; x += 17) {
      if (x > 28 && x < 52) continue;
      const z = 202.6;
      spots.push(new Vector3(x, this.ground(x, z), z));
    }
    // around the square and the lighthouse road
    for (const z of [56, 70, 100, 114]) for (const x of [6, 34]) spots.push(new Vector3(x, this.ground(x, z), z));
    for (let z = 120; z < 200; z += 22) spots.push(new Vector3(-218, this.ground(-218, z), z));
    // A palm three ways: full detail near her (316 triangles), a far shape
    // with a coarser trunk and two-part fronds (144), and a shadow stand-in (102).
    const g = new GeoBuilder();
    const far = new GeoBuilder();
    const shadow = new ShadowShape();
    const segs = 7;
    const topY = segs * 1.15;
    // the trunk leans a little more with every section: x at height i sections
    const lean = (i: number) => 0.027 * i * (i + 1);
    const trunk = (b: GeoBuilder, n: number, sides: number) => {
      for (let j = 0; j < n; j++) {
        const i0 = (j / n) * segs;
        const i1 = ((j + 1) / n) * segs;
        const r0 = 0.32 - (i0 / segs) * 0.12;
        const r1 = 0.32 - (i1 / segs) * 0.12;
        const len = (i1 - i0) * 1.15;
        b.cylinder((lean(i0) + lean(i1)) / 2, (i0 + i1) * 0.575, 0, r0, len + 0.05, sides, 0x8a7158, 'y', 0x8a7158, r1, 0, SURFACES.wood);
        if (b === far) shadow.prism((lean(i0) + lean(i1)) / 2, 0, i0 * 1.15, i1 * 1.15, r0, r1, 5);
      }
    };
    trunk(g, 7, 7);
    trunk(far, 3, 5);
    const px = lean(segs);
    // each frond is a drooping blade in parts: [z, y, half-width] along it
    const near: [number, number, number][] = [[0, 0, 0.12], [1.6, 0.35, 0.55], [3.1, -0.5, 0.35], [4.0, -1.4, 0.05]];
    const coarse: [number, number, number][] = [[0, 0, 0.12], [1.6, 0.35, 0.55], [4.0, -1.4, 0.05]];
    const frond = (b: GeoBuilder | null, pts: [number, number, number][], m: Matrix4) => {
      for (let i = 0; i + 1 < pts.length; i++) {
        const [z0, y0, w0] = pts[i]!;
        const [z1, y1, w1] = pts[i + 1]!;
        const a = new Vector3(-w0, y0, z0);
        const bb = new Vector3(w0, y0, z0);
        const c = new Vector3(w1, y1, z1);
        const d = new Vector3(-w1, y1, z1);
        if (b) {
          b.push(m);
          b.quad(a, bb, c, d, 0x4f8a3a, 0, false, SURFACES.grass);
          b.quad(d, c, bb, a, 0x3f7a30, 0, false, SURFACES.grass);
          b.pop();
        } else {
          shadow.blade(a.applyMatrix4(m), bb.applyMatrix4(m), c.applyMatrix4(m), d.applyMatrix4(m));
        }
      }
    };
    for (let k = 0; k < 9; k++) {
      const m = new Matrix4().compose(_p.set(px, topY, 0), _q.setFromAxisAngle(_y, (k / 9) * Math.PI * 2), _s);
      frond(g, near, m);
      frond(far, coarse, m);
      frond(null, coarse, m);
    }
    for (const b of [g, far]) b.box(px, topY - 0.1, 0, 0.6, 0.5, 0.6, 0x6a5a3a, { surf: SURFACES.wood });
    const rng = new Rng(SEED ^ 0x9a1);
    const matrices = spots.map((s) => {
      _q.setFromAxisAngle(_y, rng.range(0, Math.PI * 2));
      const sc = rng.range(0.85, 1.2);
      this.physics.world.createCollider(
        RAPIER.ColliderDesc.cylinder(2, 0.3).setTranslation(s.x, s.y + 2, s.z).setCollisionGroups(GROUPS.static),
        this.body,
      );
      return new Matrix4().compose(_p.copy(s).setY(s.y - 0.1), _q, new Vector3(sc, sc, sc));
    });
    this.palmLod = new InstancedLod({ name: 'palms', near: g.build(), far: far.build(), shadow: shadow.build(), material: worldMaterial(), matrices, range: TREE_DETAIL_RANGE });
    this.root.add(this.palmLod.root);
    this.trees();
  }

  private trees(): void {
    // round trees on the hill gardens and verges
    const spots: Vector3[] = [];
    const rng = new Rng(SEED ^ 0x7733);
    for (let i = 0; i < 900 && spots.length < 140; i++) {
      const x = rng.range(-280, 280);
      const z = rng.range(-230, 190);
      const clear = this.roads.lotClearance(x, z);
      if (clear < 2 || clear > 30) continue;
      if (this.terrain.coastDistance(x, z) < 8) continue;
      const y = this.ground(x, z);
      if (y < 1.5) continue;
      if (x > 135 && z > -80) continue;
      spots.push(new Vector3(x, y, z));
    }
    // hedgerow trees and copses on the Downs, from their own dice (the town's stay put)
    const downs = new Rng(SEED ^ 0xd075);
    const town = spots.length;
    for (let i = 0; i < 900 && spots.length < town + 80; i++) {
      const x = downs.range(-280, 280);
      const z = downs.range(-650, -300);
      const clear = this.roads.lotClearance(x, z);
      if (clear < 3 || clear > 45) continue;
      if (this.terrain.coastDistance(x, z) < 10) continue;
      if (ZONES.some((zn) => zn.reserve && x > zn.x0 - 14 && x < zn.x1 + 14 && z > zn.z0 - 14 && z < zn.z1 + 14)) continue;
      // (the farm plants its own, round its fields, and the Drop Zone's target is open grass)
      if (Math.hypot(x - DROP_ZONE.x, z - DROP_ZONE.z) < DROP_ZONE.clear) continue;
      if (x > FARM_BOUNDS.x0 - 3 && x < FARM_BOUNDS.x1 + 3 && z > FARM_BOUNDS.z0 - 3 && z < FARM_BOUNDS.z1 + 3) continue;
      // not on the ridges' rock faces
      const slope = Math.abs(this.ground(x + 2, z) - this.ground(x - 2, z)) + Math.abs(this.ground(x, z + 2) - this.ground(x, z - 2));
      if (slope > 2.2) continue;
      spots.push(new Vector3(x, this.ground(x, z), z));
    }
    const g = new GeoBuilder();
    g.cylinder(0, 1.4, 0, 0.22, 2.8, 7, 0x6a5038, 'y', 0x6a5038, 0.16, 0, SURFACES.wood);
    const ico = new IcosahedronGeometry(1, 1);
    const pos = ico.getAttribute('position');
    const jit = new Rng(5);
    const blob = (cx: number, cy: number, cz: number, r: number, col: number) => {
      const v: Vector3[] = [];
      for (let i = 0; i < pos.count; i++) {
        const k = 1 + jit.range(-0.12, 0.12);
        v.push(new Vector3(cx + pos.getX(i) * r * k, cy + pos.getY(i) * r * 0.85 * k, cz + pos.getZ(i) * r * k));
      }
      for (let i = 0; i < v.length; i += 3) g.tri(v[i]!, v[i + 1]!, v[i + 2]!, col, 0, undefined, undefined, SURFACES.grass);
    };
    const crowns: [number, number, number, number, number][] = [
      [0, 3.6, 0, 1.9, 0x5f8f3e],
      [0.9, 4.4, 0.3, 1.3, 0x6fa04a],
      [-0.8, 4.2, -0.4, 1.2, 0x55833a],
    ];
    for (const [x, y, z, r, col] of crowns) blob(x, y, z, r, col);
    // far away: the same crowns with twenty faces each, and a five-sided trunk
    const far = new GeoBuilder();
    far.cylinder(0, 1.4, 0, 0.22, 2.8, 5, 0x6a5038, 'y', 0x6a5038, 0.16, 0, SURFACES.wood);
    const ico0 = new IcosahedronGeometry(1, 0).getAttribute('position');
    for (const [x, y, z, r, col] of crowns) {
      const v: Vector3[] = [];
      for (let i = 0; i < ico0.count; i++) v.push(new Vector3(x + ico0.getX(i) * r, y + ico0.getY(i) * r * 0.85, z + ico0.getZ(i) * r));
      for (let i = 0; i < v.length; i += 3) far.tri(v[i]!, v[i + 1]!, v[i + 2]!, col, 0, undefined, undefined, SURFACES.grass);
    }
    // the shadow: those crowns a little inside the real ones (so a crown's
    // lit side never shadows itself) and an open trunk, position only
    const shadow = new ShadowShape().prism(0, 0, 0, 2.9, 0.22, 0.16, 5);
    for (const [x, y, z, r] of crowns) shadow.blob(x, y, z, r * 0.92, r * 0.85 * 0.92, r * 0.92);
    const matrices: Matrix4[] = [];
    spots.forEach((s) => {
      _q.setFromAxisAngle(_y, rng.range(0, Math.PI * 2));
      const sc = rng.range(0.8, 1.35);
      matrices.push(new Matrix4().compose(_p.copy(s).setY(s.y - 0.15), _q, new Vector3(sc, sc, sc)));
      this.physics.world.createCollider(
        RAPIER.ColliderDesc.cylinder(1.5, 0.25).setTranslation(s.x, s.y + 1.5, s.z).setCollisionGroups(GROUPS.static),
        this.body,
      );
    });
    this.treeLod = new InstancedLod({
      name: 'trees',
      near: g.build(),
      far: far.build(),
      shadow: shadow.build(),
      material: worldMaterial(),
      matrices,
      range: TREE_DETAIL_RANGE,
    });
    this.root.add(this.treeLod.root);
  }

  // ---- street lamps ---------------------------------------------------------------

  private lamps(): void {
    const spots: { p: Vector3; yaw: number }[] = [];
    for (const r of this.roads.roads) {
      if (r.def.kind === 'pier' || r.def.kind === 'plaza' || r.def.kind === 'yard') continue;
      const spacing = r.pavement > 0 ? 26 : 38;
      const step = r.pts.length > 1 ? r.pts[1]!.s : 2;
      let side = 1;
      for (let s = 10; s < r.length - 4; s += spacing) {
        const i = Math.min(r.pts.length - 1, Math.round(s / step));
        const p = r.pts[i]!;
        if (p.inJunction) continue;
        side = -side;
        const off = r.pavement > 0 ? r.half + 0.55 : r.half + 1.3;
        const x = p.x - p.tz * off * side;
        const z = p.z + p.tx * off * side;
        if (this.roads.clearance(x, z, r.index) < 1) continue;
        if (this.terrain.coastDistance(x, z) < 1.5) continue;
        const gy = r.pavement > 0 ? p.y + 0.12 : this.ground(x, z);
        // arm reaches over the road
        const yaw = Math.atan2(p.tz * side, -p.tx * side);
        spots.push({ p: new Vector3(x, gy, z), yaw });
      }
    }
    const g = new GeoBuilder();
    g.cylinder(0, 0.3, 0, 0.2, 0.6, 6, PALETTE.ink, 'y', PALETTE.ink, 0.16, 0, SURFACES.metal);
    g.cylinder(0, 3.3, 0, 0.09, 6, 6, PALETTE.ink, 'y', PALETTE.ink, 0.07, 0, SURFACES.metal);
    g.box(0, 6.25, 0.6, 0.1, 0.1, 1.3, PALETTE.ink, { surf: SURFACES.metal });
    g.box(0, 6.15, 1.25, 0.42, 0.18, 0.7, PALETTE.ink, { surf: SURFACES.metal });
    g.box(0, 6.03, 1.25, 0.34, 0.06, 0.56, 0xffe2a8, { surf: SURFACES.lamp, glow: -0.22 });
    const mesh = new InstancedMesh(g.build(), worldMaterial(), spots.length);
    spots.forEach((s, i) => {
      _q.setFromAxisAngle(_y, s.yaw);
      mesh.setMatrixAt(i, _m.compose(s.p, _q, _s));
      const collider = this.physics.world.createCollider(
        RAPIER.ColliderDesc.cylinder(3, 0.12).setTranslation(s.p.x, s.p.y + 3, s.p.z).setCollisionGroups(GROUPS.static),
        this.body,
      );
      this.streetLamps.push({ base: s.p.clone(), yaw: s.yaw, collider, pool: this.lampPositions.length });
      this.lampPositions.push(new Vector3(s.p.x + Math.sin(s.yaw) * 1.25, s.p.y, s.p.z + Math.cos(s.yaw) * 1.25));
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.lampMesh = mesh;
    this.root.add(mesh);

    // pools of light on the ground
    this.poolMat = new ShaderMaterial({
      uniforms: { uNight: NIGHT, uColor: { value: new Color(1.0, 0.7, 0.38) } },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -8,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uNight; uniform vec3 uColor;
        varying vec2 vUv;
        void main() {
          float d = length(vUv - 0.5) * 2.0;
          float a = pow(max(0.0, 1.0 - d), 2.2) * uNight * 0.55;
          gl_FragColor = vec4(uColor * a, 1.0);
        }`,
    });
    const plane = new PlaneGeometry(15, 15);
    plane.rotateX(-Math.PI / 2);
    const pools = new InstancedMesh(plane, this.poolMat, this.lampPositions.length);
    this.lampPositions.forEach((p, i) => {
      const y = Math.max(p.y, this.ground(p.x, p.z)) + 0.15;
      pools.setMatrixAt(i, _m.makeTranslation(p.x, y, p.z));
    });
    pools.frustumCulled = false;
    pools.renderOrder = 2;
    this.poolMesh = pools;
    this.root.add(pools);
  }

  /** `x`, `z`, `zoom`: the camera (the trees swap shapes round it). */
  update(dt: number, x: number, z: number, zoom = 1): void {
    this.treeLod?.update(x, z, zoom);
    this.palmLod?.update(x, z, zoom);
    this.updateWheel(dt);
    if (this.beam && this.beamMat) {
      this.beam.rotation.y += dt * 0.6;
      (this.beamMat.uniforms.uOpacity as { value: number }).value = NIGHT.value * 0.5;
      this.beam.visible = NIGHT.value > 0.05;
    }
    if (this.poolMat) this.root.children.forEach((c) => c.renderOrder === 2 && (c.visible = NIGHT.value > 0.02));
  }
}
