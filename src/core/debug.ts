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
        hero: { x: h.pos.x, y: h.pos.y - h.footOffset, z: h.pos.z, state: h.state, grounded: h.grounded },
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
        smashed: game.save.smashed,
        chips: game.life?.chips.count ?? 0,
        chipsTotal: game.life?.chips.total ?? 0,
        photo: game.photoMode,
        map: game.mapMode,
        gulls: game.life?.gulls?.count ?? 0,
        gullsFlying: game.life?.gulls?.flying ?? 0,
        health: h.health,
        bodies: game.physics.bodyCount(),
        drawCalls: info.render.calls,
        wheelsDrawn: wheelPool.drawn,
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
  };
  (window as unknown as { __game: DebugApi }).__game = api;
}
