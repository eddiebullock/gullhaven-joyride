// Shared interfaces between modules. Keep this file small and stable.

import type { Object3D } from 'three';
import type { VehicleKind } from '../config/tuning';
import type { ShopSpot } from '../world/buildings';
import type { RampInfo } from '../world/landmarks';
import type { Smashables } from '../world/props';
import type { RoadNetwork } from '../world/roads';

export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface VehicleSpawn {
  kind: VehicleKind;
  pose: Pose;
  color?: number;
}

/** Anything the game can be played in: the city or the test ground. */
export interface WorldLike {
  readonly name: string;
  readonly root: Object3D;
  readonly spawn: Pose;
  readonly vehicleSpawns: VehicleSpawn[];
  readonly bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Sea level, or null if there is no water. */
  readonly seaLevel: number | null;
  /** Terrain height (ignores buildings and props). */
  heightAt(x: number, z: number): number;
  /** Nearest drivable pose, for resetting cars and spawning. */
  nearestRoad(x: number, z: number): Pose;
  /**
   * Per-frame visual updates (water, flags, lamps). The focus is the camera,
   * and `zoom` how much it magnifies (core/lod.ts), for the distance shapes.
   */
  update(dt: number, time: number, focusX: number, focusZ: number, zoom?: number): void;
  /** Named teleport points for debugging and tests. */
  readonly landmarks: Record<string, Pose>;
  /** Streets for traffic and pavements for people (the city only). */
  readonly roads?: RoadNetwork;
  /** Shop doors that can be robbed. */
  readonly shops?: readonly ShopSpot[];
  /** Bins, benches, lamps and the like that can be knocked flying. */
  readonly props?: Smashables;
  /** Jump ramps (the city only). */
  readonly ramps?: readonly RampInfo[];
  /** Building footprints, for the map. */
  readonly lots?: readonly { x: number; z: number; yaw: number; w: number; d: number }[];
  /** The container ship at the docks (the city only): its wheelhouse has a horn. */
  readonly ship?: { inWheelhouse(x: number, y: number, z: number): boolean; onDeck(x: number, y: number, z: number): boolean };
  /** Small things (props, lamp posts) cast shadows only on the top tier. */
  setDetailShadows?(on: boolean): void;
  /** The fog's far distance, past which flat ground need not be drawn. */
  setViewDistance?(d: number): void;
}
