// Settings, statistics and progress in localStorage. Every access is wrapped:
// private browsing, storage quotas or a disabled storage API must never break
// the game, and a corrupt or hostile save must load as defaults, never throw.
//
// Version 2 lives under its own key. Version 1 is read once to migrate and is
// left untouched, so an old cached copy of the page can never overwrite a new
// save with defaults.

import { defaultShop, sanitizeShop, type ShopData } from '../shop/catalogue';
import { backPay } from './rank';
import { hashString } from './rng';

export type QualityLevel = 'low' | 'medium' | 'high' | 'auto';

/** Everything she has done, ever. Distances in metres, speeds in m/s, times in seconds. */
export interface Stats {
  playTime: number;
  sessions: number;
  /** Epoch milliseconds; 0 until the first play. */
  firstPlayed: number;
  lastPlayed: number;
  distanceDriven: number;
  distanceOnFoot: number;
  topSpeed: number;
  carsTaken: number;
  carjacks: number;
  carsWrecked: number;
  bigCrashes: number;
  jumps: number;
  totalAirtime: number;
  knockouts: number;
  robberies: number;
  shotsFired: number;
  highestHeat: number;
  timesNicked: number;
  timesKnockedOut: number;
  gullsClipped: number;
  lampsSnapped: number;
  cashEarned: number;
  cashLost: number;
  /** Spent in the shops. */
  cashSpent: number;
  photos: number;
  /** Challenges finished (any result but a failure). */
  challengesDone: number;
  /** Parachutes opened. */
  chuteJumps: number;
}

/** Her best at one challenge: a time in seconds or a score, and the medal it earned. */
export interface ChallengeRecord {
  best: number;
  /** 0 none, 1 bronze, 2 silver, 3 gold. */
  medal: number;
}

/** Where she was, so the next session carries on from there. */
export interface Resume {
  x: number;
  z: number;
  facing: number;
  /** Time of day, hours 0..24. */
  time: number;
  /** The vehicle she was driving, if any. */
  vehicle: string | null;
  /** It was one of her own cars (bought at Gullhaven Motors). */
  own?: boolean;
}

export interface SaveData {
  version: 2;
  settings: {
    masterVolume: number;
    musicVolume: number;
    sfxVolume: number;
    quality: QualityLevel;
    wardens: boolean;
    radioStation: number;
    mouseLook: boolean;
    minimap: boolean;
  };
  chips: number[];
  /** Strays she has made friends with (ids from world/strays). */
  friends: number[];
  bestJump: { distance: number; airtime: number };
  hintsSeen: boolean;
  /** Cash in pocket. */
  money: number;
  /** Things smashed, ever. */
  smashed: number;
  stats: Stats;
  resume: Resume | null;
  /** Best result per challenge id. */
  challenges: Record<string, ChallengeRecord>;
  /** Guns, outfits, cars and upgrades she has bought, and what she has on. */
  shop: ShopData;
  /** Experience, ever: her level comes from it (core/rank). */
  xp: number;
  /** She has been told her level (a save from before levels gets back pay). */
  rankSeen: boolean;
  /** Epoch milliseconds of the last write. */
  savedAt: number;
}

export const SAVE_KEY = 'gullhaven-joyride/v2';
export const SAVE_KEY_V1 = 'gullhaven-joyride/v1';
const QUALITIES: QualityLevel[] = ['low', 'medium', 'high', 'auto'];

export function defaultStats(): Stats {
  return {
    playTime: 0,
    sessions: 0,
    firstPlayed: 0,
    lastPlayed: 0,
    distanceDriven: 0,
    distanceOnFoot: 0,
    topSpeed: 0,
    carsTaken: 0,
    carjacks: 0,
    carsWrecked: 0,
    bigCrashes: 0,
    jumps: 0,
    totalAirtime: 0,
    knockouts: 0,
    robberies: 0,
    shotsFired: 0,
    highestHeat: 0,
    timesNicked: 0,
    timesKnockedOut: 0,
    gullsClipped: 0,
    lampsSnapped: 0,
    cashEarned: 0,
    cashLost: 0,
    cashSpent: 0,
    photos: 0,
    challengesDone: 0,
    chuteJumps: 0,
  };
}

export function defaultSave(): SaveData {
  return {
    version: 2,
    settings: {
      masterVolume: 0.8,
      musicVolume: 0.7,
      sfxVolume: 0.9,
      quality: 'auto',
      wardens: true,
      radioStation: 0,
      mouseLook: true,
      minimap: true,
    },
    chips: [],
    friends: [],
    bestJump: { distance: 0, airtime: 0 },
    hintsSeen: false,
    money: 0,
    smashed: 0,
    stats: defaultStats(),
    resume: null,
    challenges: {},
    shop: defaultShop(),
    xp: 0,
    rankSeen: false,
    savedAt: 0,
  };
}

// ---- sanitising ------------------------------------------------------------

type Loose = Record<string, unknown>;

function obj(v: unknown): Loose {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Loose) : {};
}

/** A finite number clamped to [min, max], or the fallback. */
function num(v: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

function int(v: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  return Math.floor(num(v, fallback, min, max));
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

const INT_STATS: (keyof Stats)[] = [
  'sessions',
  'carsTaken',
  'carjacks',
  'carsWrecked',
  'bigCrashes',
  'jumps',
  'knockouts',
  'robberies',
  'shotsFired',
  'timesNicked',
  'timesKnockedOut',
  'gullsClipped',
  'lampsSnapped',
  'cashEarned',
  'cashLost',
  'cashSpent',
  'photos',
  'challengesDone',
  'chuteJumps',
];

/**
 * Turn anything at all into valid save data. Unknown fields are dropped,
 * missing or invalid ones take their defaults, numbers are finite and in range.
 */
export function sanitize(input: unknown): SaveData {
  const d = defaultSave();
  const p = obj(input);
  const s = obj(p.settings);
  const ds = d.settings;
  const settings: SaveData['settings'] = {
    masterVolume: num(s.masterVolume, ds.masterVolume, 0, 1),
    musicVolume: num(s.musicVolume, ds.musicVolume, 0, 1),
    sfxVolume: num(s.sfxVolume, ds.sfxVolume, 0, 1),
    quality: QUALITIES.includes(s.quality as QualityLevel) ? (s.quality as QualityLevel) : ds.quality,
    wardens: bool(s.wardens, ds.wardens),
    radioStation: int(s.radioStation, ds.radioStation, 0, 99),
    mouseLook: bool(s.mouseLook, ds.mouseLook),
    minimap: bool(s.minimap, ds.minimap),
  };
  const friends = Array.isArray(p.friends)
    ? [...new Set(p.friends.filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 1000))].slice(0, 1000)
    : [];
  const chips = Array.isArray(p.chips)
    ? [...new Set(p.chips.filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 1000))].slice(0, 1000)
    : [];
  const bj = obj(p.bestJump);
  const st = obj(p.stats);
  const ds2 = d.stats;
  const stats: Stats = { ...ds2 };
  for (const k of INT_STATS) stats[k] = int(st[k], ds2[k]);
  stats.playTime = num(st.playTime, 0);
  stats.firstPlayed = num(st.firstPlayed, 0);
  stats.lastPlayed = num(st.lastPlayed, 0);
  stats.distanceDriven = num(st.distanceDriven, 0);
  stats.distanceOnFoot = num(st.distanceOnFoot, 0);
  stats.topSpeed = num(st.topSpeed, 0, 0, 200);
  stats.totalAirtime = num(st.totalAirtime, 0);
  stats.highestHeat = int(st.highestHeat, 0, 0, 5);

  let resume: Resume | null = null;
  const r = obj(p.resume);
  if (typeof r.x === 'number' && typeof r.z === 'number' && Number.isFinite(r.x) && Number.isFinite(r.z)) {
    resume = {
      x: num(r.x, 0, -5000, 5000),
      z: num(r.z, 0, -5000, 5000),
      facing: num(r.facing, 0, -100, 100),
      time: num(r.time, 10, 0, 24),
      vehicle: typeof r.vehicle === 'string' && /^[a-z]{1,16}$/.test(r.vehicle) ? r.vehicle : null,
      ...(r.own === true ? { own: true } : {}),
    };
  }

  // challenge ids are short slugs; anything else is dropped
  const challenges: Record<string, ChallengeRecord> = {};
  const ch = obj(p.challenges);
  for (const id of Object.keys(ch).slice(0, 64)) {
    if (!/^[a-z0-9-]{1,32}$/.test(id)) continue;
    const c = obj(ch[id]);
    if (typeof c.best !== 'number' || !Number.isFinite(c.best)) continue;
    challenges[id] = { best: num(c.best, 0, 0, 1e6), medal: int(c.medal, 0, 0, 3) };
  }

  return {
    version: 2,
    settings,
    chips,
    friends,
    bestJump: { distance: num(bj.distance, 0, 0, 10000), airtime: num(bj.airtime, 0, 0, 600) },
    hintsSeen: bool(p.hintsSeen, false),
    money: int(p.money, 0, 0, 1e12),
    smashed: int(p.smashed, 0),
    stats,
    resume,
    challenges,
    shop: sanitizeShop(p.shop),
    // a save from before levels: back pay for what she has already done
    xp: typeof p.xp === 'number' ? int(p.xp, 0, 0, 1e12) : backPay({ stats, chips, challenges }),
    rankSeen: bool(p.rankSeen, false),
    savedAt: num(p.savedAt, 0),
  };
}

/** Version 1 had no stats or resume; everything it did have carries over. */
export function migrate(raw: unknown): SaveData | null {
  const p = obj(raw);
  if (p.version === 2) return sanitize(p);
  if (p.version === 1) return sanitize({ ...p, version: 2, stats: undefined, resume: undefined });
  return null;
}

// ---- storage -----------------------------------------------------------------

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function readKey(key: string): unknown {
  try {
    const raw = storage()?.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function loadSave(): SaveData {
  return migrate(readKey(SAVE_KEY)) ?? migrate(readKey(SAVE_KEY_V1)) ?? defaultSave();
}

/** Returns false when the browser refused (quota, private mode, disabled). */
export function writeSave(data: SaveData): boolean {
  try {
    data.savedAt = Date.now();
    const st = storage();
    if (!st) return false;
    st.setItem(SAVE_KEY, JSON.stringify(data));
    return true;
  } catch {
    // Storage unavailable or full: progress just will not persist.
    return false;
  }
}

/** Ask the browser not to evict our storage (Safari otherwise may after 7 idle days). */
export function requestPersistence(): void {
  try {
    void navigator.storage?.persist?.().catch(() => undefined);
  } catch {
    /* not supported */
  }
}

// ---- save codes: carry progress between devices ----------------------------------

const CODE_PREFIX = 'SMAL2';

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(code: string): string {
  const b64 = code.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/** Progress (not settings, which belong to each device) as a copyable code. */
export function exportCode(data: SaveData): string {
  const { settings: _settings, ...progress } = sanitize(data);
  const json = JSON.stringify(progress);
  return `${CODE_PREFIX}.${toBase64Url(json)}.${hashString(json).toString(36)}`;
}

/**
 * Read a save code. Returns the progress merged with the given device
 * settings, or null if the code is not one of ours or has been altered.
 */
export function importCode(code: string, settings: SaveData['settings']): SaveData | null {
  try {
    const parts = code.trim().replace(/\s+/g, '').split('.');
    if (parts.length !== 3 || parts[0] !== CODE_PREFIX) return null;
    const json = fromBase64Url(parts[1]!);
    if (hashString(json).toString(36) !== parts[2]) return null;
    const parsed = obj(JSON.parse(json));
    if (parsed.version !== 2) return null;
    return sanitize({ ...parsed, settings });
  } catch {
    return null;
  }
}
