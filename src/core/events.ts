// Typed event bus. Add a payload type here before emitting a new event.

import type { Vector3 } from 'three';

export interface GameEvents {
  toast: { text: string; ms?: number; tone?: 'info' | 'good' | 'warn' };
  'player:enter': { vehicleId: number };
  'player:exit': { vehicleId: number; dive: boolean };
  'player:tumble': { intensity: number };
  'player:jump': Record<string, never>;
  'player:land': { speed: number };
  'player:splash': { position: Vector3; size: number };
  'vehicle:impact': { vehicleId: number; position: Vector3; intensity: number; isPlayer: boolean };
  'vehicle:reset': { vehicleId: number };
  'vehicle:horn': { vehicleId: number; on: boolean };
  /** Mischief feeds the Bother meter. */
  mischief: { amount: number; kind: string };
  'stunt:start': Record<string, never>;
  'stunt:land': { distance: number; airtime: number; best: boolean };
  'chip:collected': { id: number; total: number };
  'bother:stage': { stage: number };
  'bother:caught': Record<string, never>;
  'time:skip': { time: number };
  'settings:changed': Record<string, never>;
}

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
