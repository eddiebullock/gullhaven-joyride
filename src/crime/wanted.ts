// Heat: how badly the police want her. Crimes add heat; each whole point is a
// level (0 to 5). Out of sight of every officer for long enough, they give up.

import type { CrimeKind, EventBus } from '../core/events';

const HEAT: Record<CrimeKind, number> = {
  shove: 0.04,
  assault: 0.22,
  knockout: 0.45,
  hitPerson: 0.4,
  carjack: 0.55,
  gunfire: 0.3,
  shootPerson: 0.55,
  copAssault: 0.9,
  copDown: 1.1,
  robbery: 1.6,
  mugging: 0.45,
  carDestroyed: 0.6,
  policeCar: 0.8,
};

export const MAX_LEVEL = 5;

export class Wanted {
  heat = 0;
  /** Seconds since any officer last had eyes on her. */
  unseen = 0;
  enabled = true;
  /** Short pulse for the HUD when heat rises. */
  flash = 0;
  /** Times the usual time to lose them (the Incognito outfit shortens it). */
  loseScale = 1;

  constructor(private events: EventBus) {}

  get level(): number {
    return Math.min(MAX_LEVEL, Math.floor(this.heat));
  }

  /** Seconds out of sight before the police give up at the current level. */
  get loseTime(): number {
    return (14 + this.level * 5) * this.loseScale;
  }

  commit(kind: CrimeKind): void {
    if (!this.enabled) return;
    const before = this.level;
    this.heat = Math.min(MAX_LEVEL + 0.99, this.heat + HEAT[kind]);
    if (this.level > 0) this.unseen = 0;
    this.flash = 1;
    if (this.level !== before) this.events.emit('wanted:level', { level: this.level, previous: before });
  }

  /** Straight to at least `level` (a getaway challenge). */
  raise(level: number): void {
    if (!this.enabled) return;
    const before = this.level;
    this.heat = Math.max(this.heat, Math.min(MAX_LEVEL, level) + 0.5);
    this.unseen = 0;
    this.flash = 1;
    if (this.level !== before) this.events.emit('wanted:level', { level: this.level, previous: before });
  }

  clear(): void {
    const before = this.level;
    this.heat = 0;
    this.unseen = 0;
    if (before !== 0) this.events.emit('wanted:level', { level: 0, previous: before });
  }

  update(dt: number, seen: boolean): void {
    this.flash = Math.max(0, this.flash - dt * 1.5);
    if (!this.enabled) {
      if (this.heat > 0) this.clear();
      return;
    }
    if (this.level === 0) {
      // suspicion fades
      this.heat = Math.max(0, this.heat - dt * 0.03);
      return;
    }
    this.unseen = seen ? 0 : this.unseen + dt;
    if (this.unseen > this.loseTime) {
      this.events.emit('wanted:lost', { level: this.level });
      this.clear();
      this.events.emit('toast', { text: 'You lost them', ms: 2400, tone: 'good' });
    }
  }
}
