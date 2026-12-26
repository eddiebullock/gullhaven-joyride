// Typed event bus. Add a payload type here before emitting a new event.

import type { Vector3 } from 'three';

export interface GameEvents {
  toast: { text: string; ms?: number; tone?: 'info' | 'good' | 'warn' };
  'player:enter': { vehicleId: number };
  'player:exit': { vehicleId: number; dive: boolean };
  'player:tumble': { intensity: number };
  'player:jump': Record<string, never>;
  'player:land': { speed: number };
  'player:chute': { open: boolean };
  'player:splash': { position: Vector3; size: number };
  'vehicle:impact': { vehicleId: number; position: Vector3; intensity: number; isPlayer: boolean };
  'vehicle:reset': { vehicleId: number };
  'vehicle:horn': { vehicleId: number; on: boolean };
  /** Mischief feeds the Bother meter. */
  mischief: { amount: number; kind: string };
  'stunt:start': Record<string, never>;
  'stunt:land': { distance: number; airtime: number; best: boolean };
  /** Photo mode opened or closed. */
  photo: { on: boolean };
  'chip:collected': { id: number; total: number };
  'bother:stage': { stage: number };
  'bother:caught': Record<string, never>;
  'time:skip': { time: number };
  /** Something the police would care about. */
  crime: { kind: CrimeKind; x: number; z: number };
  'player:shove': { x: number; z: number; facing: number; power: number };
  'player:hurt': { amount: number };
  'player:carjack': { vehicleId: number };
  money: { amount: number; total: number };
  /** A gun went off (scares people, traffic). */
  shot: { x: number; y: number; z: number; byPlayer: boolean };
  explosion: { x: number; y: number; z: number };
  /** A car caught fire (it goes up a few seconds later); byPlayer when she did it. */
  'car:alight': { vehicleId: number; byPlayer: boolean };
  'wanted:level': { level: number; previous: number };
  /** She got away: the heat she lost. */
  'wanted:lost': { level: number };
  'player:nicked': Record<string, never>;
  'player:knockedOut': Record<string, never>;
  'settings:changed': Record<string, never>;
  /** Something knocked over or clipped: a prop kind, 'lamp' or 'gull'. */
  smash: { kind: string; byPlayer: boolean };
  /** The game wrote its save. */
  saved: { reason: string; ok: boolean };
  /** A challenge began (after the countdown). */
  'challenge:start': { id: string };
  /** A challenge ended: finished (with any medal, 0 for none) or failed. */
  'challenge:end': { id: string; finished: boolean; medal: number; value: number; best: boolean };
}

export type CrimeKind =
  | 'shove'
  | 'assault'
  | 'knockout'
  | 'hitPerson'
  | 'carjack'
  | 'gunfire'
  | 'shootPerson'
  | 'copAssault'
  | 'copDown'
  | 'robbery'
  | 'mugging'
  | 'carDestroyed'
  | 'policeCar';

type Handler<T> = (payload: T) => void;

export class EventBus {
  private handlers: { [K in keyof GameEvents]?: Handler<GameEvents[K]>[] } = {};

  on<K extends keyof GameEvents>(name: K, fn: Handler<GameEvents[K]>): () => void {
    const list = (this.handlers[name] ??= []) as Handler<GameEvents[K]>[];
    list.push(fn);
    return () => {
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    };
  }

  emit<K extends keyof GameEvents>(name: K, payload: GameEvents[K]): void {
    const list = this.handlers[name] as Handler<GameEvents[K]>[] | undefined;
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      try {
        list[i]!(payload);
      } catch (err) {
        console.warn(`[events] handler for ${name} failed`, err);
      }
    }
  }
}
