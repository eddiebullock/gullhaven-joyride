// Lifetime statistics: counted from the typed event bus, plus distance, top
// speed and play time measured each frame. Everything lands in save.stats,
// which the game writes on its autosave cadence.

import type { EventBus } from './events';
import type { SaveData, Stats } from './save';

/** Physics glitches can fling a car; nothing she drives honestly goes this fast. */
const MAX_SANE_SPEED = 120;

export type Moving = { mode: 'drive' | 'foot'; speed: number } | null;

export class StatsTracker {
  private crashAt = -1e9;

  constructor(
    private save: SaveData,
    events: EventBus,
  ) {
    const s = (): Stats => this.save.stats;
    events.on('player:enter', () => s().carsTaken++);
    events.on('player:carjack', () => s().carjacks++);
    events.on('crime', (e) => {
      if (e.kind === 'knockout' || e.kind === 'copDown') s().knockouts++;
      else if (e.kind === 'robbery') s().robberies++;
      else if (e.kind === 'carDestroyed') s().carsWrecked++;
    });
    events.on('shot', (e) => {
      if (e.byPlayer) s().shotsFired++;
    });
    events.on('wanted:level', (e) => {
      s().highestHeat = Math.max(s().highestHeat, Math.min(5, e.level));
    });
    events.on('player:nicked', () => s().timesNicked++);
    events.on('player:chute', (e) => {
      if (e.open) s().chuteJumps++;
    });
    events.on('player:knockedOut', () => s().timesKnockedOut++);
    events.on('stunt:land', (e) => {
      s().jumps++;
      s().totalAirtime += e.airtime;
    });
    events.on('money', (e) => {
      if (e.amount > 0) s().cashEarned += Math.round(e.amount);
      else s().cashLost += Math.round(-e.amount);
    });
    events.on('smash', (e) => {
      if (!e.byPlayer) return;
      if (e.kind === 'gull') s().gullsClipped++;
      else if (e.kind === 'lamp') s().lampsSnapped++;
    });
    events.on('vehicle:impact', (e) => {
      if (!e.isPlayer || e.intensity < 6) return;
      const now = performance.now();
      // one crash is a burst of contact events: count it once
      if (now - this.crashAt > 1500) s().bigCrashes++;
      this.crashAt = now;
    });
  }

  /** Play pressed: a new session. */
  beginSession(now = Date.now()): void {
    const s = this.save.stats;
    s.sessions++;
    if (!s.firstPlayed) s.firstPlayed = now;
    s.lastPlayed = now;
  }

  /**
   * Once per rendered frame while she is playing and the world is running.
   * `dt` is game time (already scaled by slow motion).
   */
  frame(dt: number, moving: Moving): void {
    if (dt <= 0 || dt > 0.5) return; // stalls and background tabs
    const s = this.save.stats;
    s.playTime += dt;
    s.lastPlayed = Date.now();
    if (!moving) return;
    const sp = moving.speed;
    if (!Number.isFinite(sp) || sp < 0.3 || sp > MAX_SANE_SPEED) return;
    if (moving.mode === 'drive') {
      s.distanceDriven += sp * dt;
      if (sp > s.topSpeed) s.topSpeed = sp;
    } else if (sp < 15) {
      s.distanceOnFoot += sp * dt;
    }
  }
}

// ---- formatting for the Progress screen ------------------------------------------

const M_PER_MILE = 1609.344;
const MPS_TO_MPH = 2.23694;

export function formatDuration(seconds: number): string {
  const t = Math.max(0, Math.floor(seconds));
  if (t < 60) return `${t} s`;
  const m = Math.floor(t / 60);
  if (m < 60) return `${m} min ${t % 60} s`;
  const h = Math.floor(m / 60);
  return `${h} h ${m % 60} min`;
}

export function formatDistance(metres: number): string {
  const m = Math.max(0, metres);
  if (m < M_PER_MILE / 4) return `${Math.round(m * 1.09361).toLocaleString('en-GB')} yards`;
  const miles = m / M_PER_MILE;
  return `${miles < 100 ? miles.toFixed(1) : Math.round(miles).toLocaleString('en-GB')} miles`;
}

export function formatCash(n: number): string {
  return `$${Math.round(n).toLocaleString('en-GB')}`;
}

function count(n: number): string {
  return Math.round(n).toLocaleString('en-GB');
}

function date(ms: number): string {
  if (!ms) return 'Not yet';
  return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export interface StatGroup {
  title: string;
  rows: [string, string][];
}

/** Every stat, grouped and worded for a British reader. */
export function statGroups(save: SaveData, chips: { count: number; total: number }, challengeTotal = 0, strayTotal = 0): StatGroup[] {
  const s = save.stats;
  const bj = save.bestJump;
  const medals = [0, 0, 0, 0];
  for (const r of Object.values(save.challenges)) medals[r.medal] = (medals[r.medal] ?? 0) + 1;
  const tried = Object.keys(save.challenges).length;
  return [
    {
      title: 'Overall',
      rows: [
        ['Cash in pocket', formatCash(save.money)],
        ['Golden chips', `${chips.count} of ${chips.total}`],
        ['Strays befriended', strayTotal ? `${save.friends.length} of ${strayTotal}` : count(save.friends.length)],
        ['Best jump', bj.distance > 0 ? `${bj.distance.toFixed(0)} m, ${bj.airtime.toFixed(1)} s in the air` : 'None yet'],
        ['Time played', formatDuration(s.playTime)],
        ['Sessions', count(s.sessions)],
        ['First played', date(s.firstPlayed)],
      ],
    },
    {
      title: 'On the road',
      rows: [
        ['Distance driven', formatDistance(s.distanceDriven)],
        ['Top speed', `${Math.round(s.topSpeed * MPS_TO_MPH)} mph`],
        ['Vehicles taken', count(s.carsTaken)],
        ['Drivers pulled out', count(s.carjacks)],
        ['Jumps landed', count(s.jumps)],
        ['Total airtime', formatDuration(s.totalAirtime)],
        ['Parachute jumps', count(s.chuteJumps)],
        ['Big crashes', count(s.bigCrashes)],
        ['Vehicles wrecked', count(s.carsWrecked)],
      ],
    },
    {
      title: 'Challenges',
      rows: [
        ['Challenges tried', challengeTotal ? `${tried} of ${challengeTotal}` : count(tried)],
        ['Finished', count(s.challengesDone)],
        ['Gold medals', count(medals[3]!)],
        ['Silver medals', count(medals[2]!)],
        ['Bronze medals', count(medals[1]!)],
      ],
    },
    {
      title: 'Smashing',
      rows: [
        ['Things smashed', count(save.smashed)],
        ['Lamp posts snapped', count(s.lampsSnapped)],
        ['Gulls clipped', count(s.gullsClipped)],
      ],
    },
    {
      title: 'Trouble',
      rows: [
        ['Distance on foot', formatDistance(s.distanceOnFoot)],
        ['People knocked out', count(s.knockouts)],
        ['Shops robbed', count(s.robberies)],
        ['Shots fired', count(s.shotsFired)],
        ['Highest heat', `${s.highestHeat} of 5`],
        ['Times nicked', count(s.timesNicked)],
        ['Times knocked out', count(s.timesKnockedOut)],
        ['Cash earned', formatCash(s.cashEarned)],
        ['Cash lost to fines and bills', formatCash(s.cashLost)],
        ['Cash spent in the shops', formatCash(s.cashSpent)],
        ['Photos saved', count(s.photos)],
      ],
    },
  ];
}
