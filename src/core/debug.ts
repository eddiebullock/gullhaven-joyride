// window.__game: test and debugging hooks. Installed in development and when
// the URL has ?debug=1.

import type { VehicleKind } from '../config/tuning';
import type { Game } from '../game';
import { wheelPool } from '../vehicles/vehicle';

export interface DebugApi {
  teleport(x: number, z: number, y?: number): void;
  teleportTo(landmark: string): void;
  spawn(kind: VehicleKind, color?: number): number;
  enterNearest(): boolean;
  exit(): void;
  setTime(t: number): void;
  pauseTime(paused: boolean): void;
  setQuality(level: 'low' | 'medium' | 'high' | 'auto'): void;
  autopilot(on: boolean): void;
  camera(pos: [number, number, number] | null, look?: [number, number, number]): void;
  state(): Record<string, unknown>;
  landmarks(): string[];
  /** Set the heat level (tests). */
  wanted(level: number): void;
  play(): Promise<void>;
  /** Write the save now. */
  persist(reason?: string): boolean;
  /** Every challenge: id, kind, start, checkpoints, medals. */
  challenges(): {
    id: string;
    kind: string;
    start: { x: number; y: number; z: number; yaw: number };
    checkpoints: { x: number; y: number; z: number }[];
    medals: readonly number[];
    limit: number;
    length: number;
  }[];
  /** Start one where she is (tests; skips the countdown unless asked). */
  startChallenge(id: string, countdown?: boolean): void;
  /** Move her vehicle (or her) to a point, stopped, facing yaw. */
  moveTo(x: number, z: number, yaw?: number): void;
  /** Set the challenge clock (tests). */
  challengeTime(t: number): void;
  /** Drive races along the line by themselves (calibration). */
  raceBot(on: boolean): void;
  /** Cash in her pocket, set outright (tests). */
  setMoney(n: number): void;
  /** The shops: id, name and where their rings are. */
  stores(): { id: string; name: string; x: number; y: number; z: number }[];
  game: Game;
}

export function installDebug(game: Game): void {
  const api: DebugApi = {
    game,
    teleport(x, z, y) {
      const gy = y ?? game.world.heightAt(x, z);
      const h = game.physics.groundHeight(x, z, gy + 60) ?? gy;
      game.hero.placeFeet(x, h + 0.1, z);
    },
    teleportTo(name) {
      const p = game.world.landmarks[name];
      if (!p) throw new Error(`no landmark ${name}`);
      api.teleport(p.x, p.z);
      game.hero.facing = p.yaw;
      game.cam.snapBehind(p.yaw);
    },
    spawn(kind, color) {
      const h = game.hero;
      const yaw = h.facing;
      const x = h.pos.x + Math.sin(yaw) * 6;
      const z = h.pos.z + Math.cos(yaw) * 6;
      const y = game.physics.groundHeight(x, z, h.pos.y + 20) ?? game.world.heightAt(x, z);
      return game.spawnVehicle(kind, x, y + 0.2, z, yaw, color).id;
    },
    enterNearest() {
      const c = game.hero.enterCandidate();
      if (!c) return false;
      game.input.inject('enter');
      return true;
    },
    exit() {
      if (game.hero.vehicle) game.input.inject('enter');
    },
    setTime(t) {
      game.sky.setTime(t);
    },
    pauseTime(p) {
      game.sky.paused = p;
    },
    setQuality(level) {
      game.save.settings.quality = level;
      game.quality.set(level);
    },
    autopilot(on) {
      game.autopilot = on;
    },
    camera(pos, look) {
      game.cam.override = pos && look ? { pos, look } : null;
    },
    state() {
      const h = game.hero;
      const v = h.vehicle;
      const info = game.renderer.info;
      return {
        playing: game.playing,
        hero: { x: h.pos.x, y: h.pos.y - h.footOffset, z: h.pos.z, state: h.state, grounded: h.grounded, chute: h.chute, chuteReady: h.chuteReady, vy: h.vel.y, health: h.health },
        vehicle: v
          ? {
              id: v.id,
              kind: v.kind,
              speed: v.phys.speed,
              x: v.phys.pos.x,
              y: v.phys.pos.y,
              z: v.phys.pos.z,
              up: v.phys.up.y,
            }
          : null,
        vehicles: game.vehicles.length,
        activeVehicles: game.vehicles.filter((x) => x.active).length,
        traffic: game.life?.traffic?.active ?? 0,
        peds: game.life?.peds?.activeCount ?? 0,
        police: game.life?.police?.responding ?? 0,
        heat: game.life?.wanted.level ?? 0,
        money: game.save.money,
        shop: JSON.parse(JSON.stringify(game.save.shop)) as unknown,
        myCar: game.myCar
          ? { kind: game.myCar.kind, owned: game.myCar.owned, active: game.myCar.active, accel: game.myCar.spec.accel, armour: game.myCar.armour, color: game.myCar.color }
          : null,
        jacket: game.heroModel.look.jacket,
        storePrompt: game.stores?.prompt ?? '',
        smashed: game.save.smashed,
        chips: game.life?.chips.count ?? 0,
        chipsTotal: game.life?.chips.total ?? 0,
        photo: game.photoMode,
        map: game.mapMode,
        gulls: game.life?.gulls?.count ?? 0,
        gullsFlying: game.life?.gulls?.flying ?? 0,
        strays: game.strays?.count ?? 0,
        straysDrawn: game.strays?.drawn ?? 0,
        zooAnimals: game.zooAnimals?.count ?? 0,
        zooDrawn: game.zooAnimals?.drawn ?? 0,
        zooSpecies: game.zooAnimals?.speciesCount ?? 0,
        friends: game.save.friends.length,
        scout: game.scout
          ? { free: game.scout.free, visible: game.scout.root.visible, x: game.scout.pos.x, y: game.scout.pos.y, z: game.scout.pos.z, gap: Math.hypot(game.scout.pos.x - h.pos.x, game.scout.pos.z - h.pos.z) }
          : null,
        health: h.health,
        bodies: game.physics.bodyCount(),
        drawCalls: info.render.calls,
        wheelsDrawn: wheelPool.drawn,
        wheelsFar: wheelPool.drawnFar,
        triangles: info.render.triangles,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
        time: game.sky.time,
        simTime: game.simTime,
        frameMs: game.loop.frameTimeMs,
        quality: game.quality.tier,
        pixelRatio: game.renderer.getPixelRatio(),
        camYaw: game.cam.yaw,
        touch: game.touch.active,
        touchMode: game.touch.root.dataset.mode ?? 'off',
        paused: game.pause.open,
        stats: { ...game.save.stats },
        challenge: game.challenges
          ? {
              id: game.challenges.active?.id ?? null,
              phase: game.challenges.phase,
              t: game.challenges.t,
              cp: game.challenges.cp,
              points: game.challenges.points,
              prompt: game.challenges.prompt,
            }
          : null,
        challenges: JSON.parse(JSON.stringify(game.save.challenges)) as unknown,
        waypoint: game.waypoint,
        minimap: game.minimap ? game.minimap.root.style.display !== 'none' : false,
        resume: game.save.resume ? { ...game.save.resume } : null,
        savedAt: game.save.savedAt,
        input: { moveX: game.input.moveX, moveY: game.input.moveY, throttle: game.input.throttle, brake: game.input.brake },
        heap: (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0,
        nan:
          !Number.isFinite(h.pos.x + h.pos.y + h.pos.z) ||
          game.vehicles.some((x) => x.active && !Number.isFinite(x.phys.pos.x + x.phys.pos.y + x.phys.pos.z)) ||
          (game.life?.peds?.list.some((p) => p.active && !Number.isFinite(p.pos.x + p.pos.y + p.pos.z)) ?? false),
      };
    },
    wanted(level) {
      const w = game.life.wanted;
      w.heat = Math.max(0, Math.min(5.99, level));
      w.unseen = 0;
    },
    landmarks() {
      return Object.keys(game.world.landmarks);
    },
    play() {
      return game.play();
    },
    persist(reason = 'test') {
      return game.persist(reason);
    },
    challenges() {
      return game.challenges.list.map((c) => ({
        id: c.id,
        kind: c.kind,
        start: { ...c.start },
        checkpoints: c.checkpoints.map((p) => ({ x: p.x, y: p.y, z: p.z })),
        medals: [...c.medals],
        limit: c.limit,
        length: c.length,
      }));
    },
    startChallenge(id, countdown = false) {
      const c = game.challenges.list.find((x) => x.id === id);
      if (!c) throw new Error(`no challenge ${id}`);
      game.challenges.begin(c, !countdown);
    },
    moveTo(x, z, yaw) {
      const h = game.hero;
      const v = h.state === 'driving' ? h.vehicle : null;
      const y = game.physics.groundHeight(x, z, game.world.heightAt(x, z) + 30) ?? game.world.heightAt(x, z);
      if (v) v.place(x, y + 0.3, z, yaw ?? Math.atan2(v.phys.fwd.x, v.phys.fwd.z));
      else h.placeFeet(x, y + 0.1, z);
    },
    challengeTime(t) {
      game.challenges.t = t;
    },
    raceBot(on) {
      game.challenges.bot = on;
    },
    setMoney(n) {
      game.save.money = Math.max(0, Math.round(n));
    },
    stores() {
      return game.stores.list.map((s) => ({ id: s.id, name: s.name, x: s.x, y: s.y, z: s.z }));
    },
  };
  (window as unknown as { __game: DebugApi }).__game = api;
}
