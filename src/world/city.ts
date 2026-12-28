// Gullhaven: terrain, roads, buildings, the sea and the landmarks, built
// from layout.ts in stages so the loading bar keeps moving.

import { Group } from 'three';
import type { Physics } from '../core/physics';
import { Rng } from '../core/rng';
import type { Pose, VehicleSpawn, WorldLike } from '../core/types';
import type { VehicleKind } from '../config/tuning';
import { Buildings, type Lot } from './buildings';
import { Highwater } from './highwater';
import { Ship } from './ship';
import { Landmarks } from './landmarks';
import { AIRFIELD, CAMP, HELIPADS, LANDMARKS, MAP, MOORINGS, SEED, SHIP } from './layout';
import { Smashables } from './props';
import { RoadNetwork } from './roads';
import { SignAtlas } from './signs';
import { baseHeight, Terrain } from './terrain';
import { surfaceTextures } from './textures';
import { Water } from './water';
import { Zoo } from './zoo';
import { Farm } from './farm';
import { BALES } from './farmPlan';

type Progress = (f: number, msg: string) => void;

const CAR_COLOURS = [0xd8412f, 0x2f6fb0, 0xf2b84a, 0xf6f1e4, 0x1c2b45, 0x5fb8a5, 0x8a2a4a, 0x3a3a3a, 0xe8e8e8, 0x6a8a3a];

export class City implements WorldLike {
  readonly name = 'city';
  readonly root = new Group();
  readonly spawn: Pose;
  readonly vehicleSpawns: VehicleSpawn[] = [];
  readonly bounds = { ...MAP.bounds };
  readonly seaLevel = 0;
  readonly landmarks: Record<string, Pose> = {};
  readonly terrain: Terrain;
  readonly roads: RoadNetwork;
  readonly buildings: Buildings;
  setDetailShadows(on: boolean): void {
    this.props.setShadows(on);
    if (this.features.lampMesh) this.features.lampMesh.castShadow = on;
  }

  /** Every footprint for the maps: the town's houses, Highwater's towers and the camp's huts. */
  readonly lots: Lot[];

  get ramps() {
    return this.features.ramps;
  }

  get shops() {
    return this.buildings.shops;
  }
  readonly water: Water;
  readonly features: Landmarks;
  readonly signs: SignAtlas;
  readonly props: Smashables;
  readonly highwater: Highwater;
  readonly ship: Ship;
  readonly zoo: Zoo;
  readonly farm: Farm;

  private constructor(parts: {
    terrain: Terrain;
    roads: RoadNetwork;
    buildings: Buildings;
    water: Water;
    features: Landmarks;
    signs: SignAtlas;
    props: Smashables;
    highwater: Highwater;
    ship: Ship;
    zoo: Zoo;
    farm: Farm;
  }) {
    this.terrain = parts.terrain;
    this.roads = parts.roads;
    this.buildings = parts.buildings;
    this.water = parts.water;
    this.features = parts.features;
    this.signs = parts.signs;
    this.props = parts.props;
    this.highwater = parts.highwater;
    this.ship = parts.ship;
    this.zoo = parts.zoo;
    this.farm = parts.farm;
    this.lots = [...this.buildings.lots, ...this.highwater.lots, ...this.ship.lots, ...this.zoo.lots, ...this.farm.lots];
    this.root.add(this.terrain.root, this.water.mesh, this.buildings.root, this.features.root, this.props.root, this.highwater.root, this.ship.root, this.zoo.root, this.farm.root);

    for (const [id, l] of Object.entries(LANDMARKS)) {
      this.landmarks[id] = { x: l.x, y: this.heightAt(l.x, l.z), z: l.z, yaw: l.yaw };
    }
    const sp = LANDMARKS.spawn;
    this.spawn = { x: sp.x, y: this.heightAt(sp.x, sp.z) + 0.12, z: sp.z, yaw: sp.yaw };
    this.parkCars();
  }

  static async create(physics: Physics, progress: Progress = () => {}): Promise<City> {
    const step = async (f: number, msg: string) => {
      progress(f, msg);
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    };
    await step(0.02, 'Painting the textures');
    surfaceTextures();
    await step(0.15, 'Laying out the streets');
    const roads = new RoadNetwork(baseHeight);
    await step(0.3, 'Shaping the hills');
    const terrain = new Terrain(physics, roads);
    await step(0.45, 'Paving the roads');
    terrain.root.add(roads.buildMeshes(terrain, physics));
    await step(0.55, 'Painting the signs');
    await waitForFonts();
    const signs = new SignAtlas();
    await step(0.62, 'Building the town');
    const buildings = new Buildings(physics, terrain, roads, signs, Landmarks.exclusions);
    await step(0.82, 'Raising the lighthouse');
    const features = new Landmarks(physics, terrain, roads);
    await step(0.88, 'Building Highwater');
    const highwater = new Highwater(physics, terrain, roads);
    const ship = new Ship(physics, terrain.heightAt(SHIP.ramp.x, (SHIP.ramp.z0 + SHIP.ramp.z1) / 2), signs);
    await step(0.91, 'Opening the zoo');
    const zoo = new Zoo(physics, terrain, roads);
    await step(0.925, 'Planting the farm');
    const farm = new Farm(physics, terrain);
    await step(0.94, 'Filling the sea');
    const water = new Water(terrain);
    // ray casts only see colliders after a step: let the static town register
    // so props and gulls can find the ground, decks and rooftops
    physics.world.step();
    const props = new Smashables(physics, roads.walkways, buildings.shops, features, BALES.map((b) => ({ kind: 'bale' as const, ...b })));
    const city = new City({ terrain, roads, buildings, water, features, signs, props, highwater, ship, zoo, farm });
    progress(1, 'Done');
    return city;
  }

  private parkCars(): void {
    // A line-up on the Front, just ahead of where she wakes up.
    const front: VehicleKind[] = ['swift', 'pip', 'brannigan', 'loaf', 'drizzle', 'wasp'];
    const loop = this.roads.roads[0]!;
    const sp = LANDMARKS.spawn;
    let start = 0;
    let bd = Infinity;
    loop.pts.forEach((p, i) => {
      const d = (p.x - sp.x) ** 2 + (p.z - sp.z) ** 2;
      if (d < bd) {
        bd = d;
        start = i;
      }
    });
    // the spawn faces along the loop; walk the way she is facing
    const s0 = loop.pts[start]!;
    const dir = Math.sin(sp.yaw) * s0.tx + Math.cos(sp.yaw) * s0.tz >= 0 ? 1 : -1;
    let k = start + dir * 3;
    for (const kind of front) {
      const len = kind === 'loaf' || kind === 'drizzle' ? 6 : 5;
      // find a stretch clear of junctions
      for (let guard = 0; guard < 200; guard++) {
        const m = loop.pts.length;
        const a = loop.pts[(k + m) % m]!;
        const b = loop.pts[(k + dir * len + m) % m]!;
        const clear = (q: { x: number; z: number }) =>
          this.roads.junctions.every((j) => Math.hypot(q.x - j.x, q.z - j.z) > j.radius + 3);
        if (clear(a) && clear(b)) break;
        k += dir;
      }
      const m = loop.pts.length;
      const p = loop.pts[(k + dir * Math.floor(len / 2) + m) % m]!;
      const tx = p.tx * dir;
      const tz = p.tz * dir;
      const off = loop.half - 1.4;
      this.vehicleSpawns.push({ kind, pose: { x: p.x + tz * off, y: p.y, z: p.z - tx * off, yaw: Math.atan2(tx, tz) } });
      k += dir * (len + 1);
    }
    // Cars parked along the streets, free to borrow.
    const rng = new Rng(SEED ^ 0xca75);
    const kinds: VehicleKind[] = ['pip', 'pip', 'brannigan', 'swift', 'loaf', 'pip', 'brannigan'];
    let count = 0;
    for (const r of this.roads.roads) {
      if (r.def.kind !== 'street') continue;
      const step = r.pts.length > 1 ? r.pts[1]!.s : 2;
      for (let s = 20; s < r.length - 20 && count < 12; s += 34) {
        if (!rng.chance(0.35)) continue;
        const i = Math.round(s / step);
        const p = r.pts[i];
        if (!p || p.inJunction) continue;
        const dir = rng.chance(0.5) ? 1 : -1;
        const tx = p.tx * dir;
        const tz = p.tz * dir;
        const off = r.half - 1.25;
        const px = p.x + tz * off;
        const pz = p.z - tx * off;
        if (this.roads.clearance(px, pz, r.index) < 2) continue;
        if (Math.hypot(px - LANDMARKS.spawn.x, pz - LANDMARKS.spawn.z) < 30) continue;
        this.vehicleSpawns.push({
          kind: rng.pick(kinds),
          pose: { x: px, y: p.y, z: pz, yaw: Math.atan2(tx, tz) },
          color: rng.pick(CAR_COLOURS),
        });
        count++;
      }
    }
    // speedboats at their moorings, a helicopter on each pad, and the plane at the end of the runway
    for (const m of MOORINGS) this.vehicleSpawns.push({ kind: 'skipjack', pose: { x: m.x, y: this.seaLevel - 0.3, z: m.z, yaw: m.yaw } });
    for (const h of HELIPADS) {
      this.vehicleSpawns.push({ kind: 'kestrel', pose: { x: h.x, y: this.terrain.heightAt(h.x, h.z) + 0.05, z: h.z, yaw: h.yaw } });
    }
    // army trucks and a staff car in the camp's shed (world/highwater builds it), nose out
    const shedX = CAMP.x0 + 70;
    const shedZ = CAMP.z1 - 14;
    (['loaf', 'brannigan', 'loaf'] as VehicleKind[]).forEach((kind, k) => {
      const x = shedX - 14 + k * 14;
      this.vehicleSpawns.push({ kind, pose: { x, y: this.terrain.heightAt(x, shedZ) + 0.1, z: shedZ, yaw: Math.PI }, color: 0x55613a });
    });
    // cars in the zoo's car park, free to borrow
    const zooCars: VehicleKind[] = ['pip', 'swift', 'loaf', 'brannigan', 'pip'];
    this.zoo.parking.forEach((p, k) => {
      if (k % 2 === 1 || k >= 10) return;
      this.vehicleSpawns.push({ kind: zooCars[(k / 2) % zooCars.length]!, pose: { x: p.x, y: this.terrain.heightAt(p.x, p.z) + 0.12, z: p.z, yaw: p.yaw }, color: CAR_COLOURS[(k * 3 + 1) % CAR_COLOURS.length] });
    });
    // a van that came aboard the container ship by its stern ramp, pointing at the bow
    this.vehicleSpawns.push({ kind: 'loaf', pose: { x: 292, y: SHIP.deck + 0.1, z: 75, yaw: Math.PI / 2 }, color: 0xf2932e });
    const pl = AIRFIELD.plane;
    this.vehicleSpawns.push({ kind: 'puffin', pose: { x: pl.x, y: this.terrain.heightAt(pl.x, pl.z) + 0.12, z: pl.z, yaw: pl.yaw } });
  }

  heightAt(x: number, z: number): number {
    return this.terrain.heightAt(x, z);
  }

  nearestRoad(x: number, z: number): Pose {
    return this.roads.nearestPose(x, z) ?? { ...this.spawn };
  }

  /** Fog's far distance: flat things wholly past it are not drawn. */
  private viewDistance = Infinity;
  setViewDistance(d: number): void {
    this.viewDistance = d;
    this.zoo.setViewDistance(d);
    this.farm.setViewDistance(d);
    this.props.setViewDistance(d);
  }

  update(dt: number, _time: number, focusX: number, focusZ: number, zoom = 1): void {
    this.water.update(dt);
    // roads past the fog go; the ground stays (in coarse groups), or lit towers
    // seen across the water at night would stand on nothing
    this.terrain.updateLod(focusX, focusZ, zoom);
    this.roads.cullFar(focusX, focusZ, this.viewDistance + 20);
    this.features.update(dt, focusX, focusZ, zoom);
    this.highwater.update(dt, focusX, focusZ);
    this.zoo.update(dt, focusX, focusZ, zoom);
    this.farm.update(dt, focusX, focusZ, zoom);
    this.ship.update(dt);
    this.signs.update();
  }
}

/** Canvas text needs the web fonts loaded first; give up after a second. */
async function waitForFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  const load = Promise.all([document.fonts.load("64px 'Anton'"), document.fonts.load("62px 'Oswald Variable'")]);
  await Promise.race([load, new Promise((r) => setTimeout(r, 1000))]).catch(() => {});
}
