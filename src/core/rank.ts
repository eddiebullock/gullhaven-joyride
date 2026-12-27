// Her level: XP for everything she gets up to, fifty levels in ten ranks,
// and stars past the top. XP comes off the typed event bus (and distance
// driven, counted each frame), so nothing else in the game has to know about
// it. Each level up pays cash; each new rank unlocks an outfit at Sandy
// Bottoms. The rank names and badges are Gullhaven's own.

import type { EventBus } from './events';
import type { SaveData, Stats } from './save';

export const MAX_LEVEL = 50;
/** XP for each star once she is at the top. */
export const STAR_XP = 6000;

/** XP from one level to the next. */
export function xpToNext(level: number): number {
  return 150 + 50 * (Math.max(1, Math.min(MAX_LEVEL, level)) - 1);
}

/** Total XP at the start of a level. */
export function xpAt(level: number): number {
  const l = Math.max(1, Math.min(MAX_LEVEL, Math.floor(level)));
  // sum of xpToNext(1 .. l-1)
  const n = l - 1;
  return 150 * n + 25 * n * (n - 1);
}

export interface LevelInfo {
  level: number;
  /** XP into this level, and needed for the next (into a star at the top). */
  into: number;
  need: number;
  /** Stars earned past the top level. */
  stars: number;
}

export function levelOf(xp: number): LevelInfo {
  const x = Math.max(0, Number.isFinite(xp) ? xp : 0);
  const top = xpAt(MAX_LEVEL);
  if (x >= top) {
    const past = x - top;
    return { level: MAX_LEVEL, into: past % STAR_XP, need: STAR_XP, stars: Math.min(99, Math.floor(past / STAR_XP)) };
  }
  // solve 25 n^2 + 125 n - x = 0 for n = level - 1, then settle any rounding
  let level = Math.floor((-125 + Math.sqrt(125 * 125 + 100 * x)) / 50) + 1;
  while (level < MAX_LEVEL && xpAt(level + 1) <= x) level++;
  while (level > 1 && xpAt(level) > x) level--;
  return { level, into: x - xpAt(level), need: xpToNext(level), stars: 0 };
}

export interface RankDef {
  /** First level of the rank. */
  from: number;
  name: string;
  /** Badge colour. */
  colour: string;
}

export const RANKS: readonly RankDef[] = [
  { from: 1, name: 'Pebble', colour: '#a9b4bf' },
  { from: 5, name: 'Rockpool', colour: '#5fb8a5' },
  { from: 10, name: 'Deckhand', colour: '#4f8fd8' },
  { from: 15, name: 'Tearaway', colour: '#e88fb0' },
  { from: 20, name: 'Joyrider', colour: '#d8732a' },
  { from: 25, name: 'Pier Menace', colour: '#d8412f' },
  { from: 30, name: 'Gull Botherer', colour: '#f6f1e8' },
  { from: 35, name: 'Harbour Terror', colour: '#8a5cd8' },
  { from: 40, name: 'Big Wheel', colour: '#2fd8c8' },
  { from: 45, name: 'Town Legend', colour: '#c0c8d8' },
  { from: 50, name: 'Smasher', colour: '#f2c14e' },
];

export function rankOf(level: number): RankDef {
  let r = RANKS[0]!;
  for (const x of RANKS) if (level >= x.from) r = x;
  return r;
}

/** Cash for reaching a level. */
export function levelReward(level: number): number {
  return 100 * level;
}

/**
 * The badge: a skewed plate in the rank colour with one stripe per level of
 * the rank (five to a rank), and a star for each star past the top. SVG, so it
 * is sharp at any size and costs nothing to draw.
 */
export function badgeSvg(level: number, stars = 0, size = 34): string {
  const r = rankOf(level);
  const within = level >= MAX_LEVEL ? 5 : ((level - r.from) % 5) + 1;
  const stripes: string[] = [];
  for (let i = 0; i < within; i++) {
    const y = 30 - i * 5;
    stripes.push(`<path d="M9 ${y} L20 ${y - 4} L31 ${y} L31 ${y + 2.6} L20 ${y - 1.4} L9 ${y + 2.6} Z" fill="#1c2b45"/>`);
  }
  const star =
    level >= MAX_LEVEL
      ? `<path d="M20 3.5 L22.2 8.3 L27.3 8.6 L23.3 11.8 L24.7 16.8 L20 14 L15.3 16.8 L16.7 11.8 L12.7 8.6 L17.8 8.3 Z" fill="#1c2b45"/>`
      : '';
  const count = stars > 0 ? `<text x="34" y="39" font-size="11" font-weight="800" text-anchor="end" fill="#f6f1e8" stroke="#1c2b45" stroke-width="2.5" paint-order="stroke">${stars}</text>` : '';
  return (
    `<svg class="badge" viewBox="0 0 40 40" width="${size}" height="${size}" aria-hidden="true">` +
    `<path d="M8 3 L32 3 L35 9 L35 27 L20 38 L5 27 L5 9 Z" fill="${r.colour}" stroke="#1c2b45" stroke-width="2.5" stroke-linejoin="round"/>` +
    stripes.join('') +
    star +
    count +
    `</svg>`
  );
}

/**
 * XP for a save from before levels existed, from what its stats show she has
 * already done, so nobody starts again at the bottom.
 */
export function backPay(save: Pick<SaveData, 'chips' | 'challenges'> & { stats: Stats }): number {
  const s = save.stats;
  let medals = 0;
  for (const c of Object.values(save.challenges)) medals += c.medal;
  const xp =
    save.chips.length * XP.chip +
    s.challengesDone * XP.challenge +
    medals * XP.medal +
    s.carjacks * XP.carjack +
    s.robberies * XP.robbery +
    s.knockouts * XP.knockout +
    s.carsWrecked * XP.wreck +
    s.jumps * 20 +
    s.chuteJumps * XP.chute +
    Math.floor(s.distanceDriven / DRIVE_CHUNK) * XP.drive +
    Math.floor(s.playTime / 60) * 5;
  return Math.max(0, Math.round(xp));
}

/** What each thing is worth. */
export const XP = {
  carjack: 40,
  policeCar: 60,
  robbery: 60,
  knockout: 15,
  copDown: 30,
  wreck: 25,
  chip: 150,
  chute: 25,
  /** A challenge finished, plus this per medal. */
  challenge: 100,
  medal: 100,
  challengeBest: 50,
  challengeTried: 10,
  /** Per level of heat she got away from. */
  escape: 100,
  smash: 3,
  lamp: 5,
  gull: 10,
  /** The first pet of each cat and dog. */
  friend: 50,
  drive: 20,
} as const;
/** Metres driven per drive award. */
export const DRIVE_CHUNK = 1000;

export interface RankHost {
  /** "+40 Carjack" in the XP feed. */
  popup(amount: number, label: string): void;
  /** She went up a level (and perhaps a rank). */
  levelUp(info: LevelInfo, rank: RankDef, newRank: boolean, reward: number): void;
}

/** Same-label awards this close together merge into one line in the feed. */
const MERGE_MS = 1500;

export class RankTracker {
  private driveAcc = 0;
  private pending = new Map<string, { amount: number; count: number; at: number }>();
  private clock = 0;

  constructor(
    private save: SaveData,
    events: EventBus,
    private host: RankHost,
  ) {
    events.on('player:carjack', () => this.award(XP.carjack, 'Carjack'));
    events.on('crime', (e) => {
      if (e.kind === 'robbery') this.award(XP.robbery, 'Robbery');
      else if (e.kind === 'knockout') this.award(XP.knockout, 'Knockout');
      else if (e.kind === 'copDown') this.award(XP.copDown, 'Cop floored');
      else if (e.kind === 'carDestroyed') this.award(XP.wreck, 'Wrecked');
      else if (e.kind === 'policeCar') this.award(XP.policeCar, 'Police car');
    });
    events.on('wanted:lost', (e) => this.award(XP.escape * e.level, 'Lost the police'));
    events.on('chip:collected', () => this.award(XP.chip, 'Golden chip'));
    events.on('player:chute', (e) => {
      if (e.open) this.award(XP.chute, 'Parachute');
    });
    events.on('stunt:land', (e) => {
      const xp = Math.min(250, Math.round(10 + e.distance));
      this.award(xp, 'Jump');
      if (e.best) this.award(XP.challengeBest * 2, 'Best jump');
    });
    events.on('smash', (e) => {
      if (!e.byPlayer) return;
      if (e.kind === 'gull') this.award(XP.gull, 'Gull');
      else if (e.kind === 'lamp') this.award(XP.lamp, 'Lamp post');
      else this.award(XP.smash, 'Smash');
    });
    events.on('challenge:end', (e) => {
      if (!e.finished) {
        this.award(XP.challengeTried, 'Good try');
        return;
      }
      this.award(XP.challenge + XP.medal * e.medal, e.medal === 3 ? 'Gold' : e.medal === 2 ? 'Silver' : e.medal === 1 ? 'Bronze' : 'Finished');
      if (e.best) this.award(XP.challengeBest, 'Personal best');
    });
  }

  get info(): LevelInfo {
    return levelOf(this.save.xp);
  }

  /** Add XP, show it, and level her up if it is enough. */
  award(amount: number, label: string): void {
    if (!(amount > 0)) return;
    const before = levelOf(this.save.xp);
    this.save.xp = Math.min(Number.MAX_SAFE_INTEGER, this.save.xp + Math.round(amount));
    this.queue(Math.round(amount), label);
    const after = levelOf(this.save.xp);
    if (after.level > before.level || after.stars > before.stars) {
      // one fanfare however many levels at once, but every level's cash
      let reward = 0;
      for (let l = before.level + 1; l <= after.level; l++) reward += levelReward(l);
      if (after.stars > before.stars) reward += levelReward(MAX_LEVEL) * (after.stars - before.stars);
      this.save.money += reward;
      const rank = rankOf(after.level);
      this.host.levelUp(after, rank, rankOf(before.level) !== rank, reward);
    }
  }

  /** Each frame: metres driven earn XP a chunk at a time; the feed flushes. */
  frame(dt: number, drivenMetres: number): void {
    this.clock += dt * 1000;
    if (drivenMetres > 0 && drivenMetres < 200) {
      this.driveAcc += drivenMetres;
      if (this.driveAcc >= DRIVE_CHUNK) {
        this.driveAcc -= DRIVE_CHUNK;
        this.award(XP.drive, 'On the road');
      }
    }
    for (const [label, p] of this.pending) {
      if (this.clock - p.at < MERGE_MS) continue;
      this.pending.delete(label);
      if (p.count > 0) this.host.popup(p.amount, p.count > 1 ? `${label} x${p.count}` : label);
    }
  }

  private queue(amount: number, label: string): void {
    const p = this.pending.get(label);
    if (p) {
      p.amount += amount;
      p.count++;
      return;
    }
    // the first of a kind shows at once; repeats close behind it gather up
    this.host.popup(amount, label);
    this.pending.set(label, { amount: 0, count: 0, at: this.clock });
  }
}
