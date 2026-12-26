// What Smal can buy, and what she owns. Guns and body armour at Bang Bang
// Bargains, outfits at Sandy Bottoms, cars and their upgrades at Gullhaven
// Motors. Everything here is plain data and pure functions, so the rules are
// unit-tested and a hostile save can never hand her something odd.

import type { Look } from '../characters/rig';
import { VEHICLES, type VehicleKind, type VehicleSpec } from '../config/tuning';
import { levelOf } from '../core/rank';

// ---- guns ----------------------------------------------------------------------

export interface Gun {
  id: string;
  name: string;
  price: number;
  blurb: string;
  /** Seconds between shots, on foot and from a car window. */
  cooldown: number;
  carCooldown: number;
  /** Bullets per shot, and how far they stray. */
  pellets: number;
  spread: number;
  /** Metres it reaches, on foot and from a car. */
  range: number;
  carRange: number;
  /** How far round she will turn to aim on foot (a cosine: higher is narrower). */
  cone: number;
  /** Per bullet: what it does to a person and to a car. */
  damage: number;
  carDamage: number;
  /** How hard a hit pushes, times the pistol's. */
  push: number;
  /** Keeps firing while Shoot is held. */
  auto: boolean;
  tracer: number;
  pitch: number;
  /** The gun in her hand: length, depth and colour. */
  model: { length: number; height: number; colour: number };
  /** Throws or fires something that explodes instead of bullets. */
  projectile?: 'grenade' | 'rocket';
}

export const GUNS: readonly Gun[] = [
  {
    id: 'pea',
    name: 'Pea Shooter',
    price: 0,
    blurb: 'Her trusty pistol. It aims itself at whoever is in front of her.',
    cooldown: 0.24,
    carCooldown: 0.3,
    pellets: 1,
    spread: 0.03,
    range: 42,
    carRange: 32,
    cone: 0.55,
    damage: 55,
    carDamage: 9,
    push: 1,
    auto: false,
    tracer: 0xffd98a,
    pitch: 1,
    model: { length: 0.2, height: 0.11, colour: 0x2b2f3a },
  },
  {
    id: 'rattler',
    name: 'The Rattler',
    price: 2500,
    blurb: 'Hold Shoot and it keeps going. Weaker shots, and lots of them.',
    cooldown: 0.09,
    carCooldown: 0.11,
    pellets: 1,
    spread: 0.07,
    range: 36,
    carRange: 30,
    cone: 0.5,
    damage: 30,
    carDamage: 5,
    push: 0.7,
    auto: true,
    tracer: 0xfff2a8,
    pitch: 1.35,
    model: { length: 0.34, height: 0.13, colour: 0x3a5a7a },
  },
  {
    id: 'thunderclap',
    name: 'Thunderclap',
    price: 4000,
    blurb: 'A fistful of pellets at close range. Sends people flying and dents cars badly.',
    cooldown: 0.8,
    carCooldown: 0.9,
    pellets: 7,
    spread: 0.14,
    range: 20,
    carRange: 18,
    cone: 0.45,
    damage: 38,
    carDamage: 7,
    push: 2.2,
    auto: false,
    tracer: 0xff9a5a,
    pitch: 0.6,
    model: { length: 0.5, height: 0.12, colour: 0x6a4a32 },
  },
  {
    id: 'longtom',
    name: 'Long Tom',
    price: 6000,
    blurb: 'Reaches right down the street. One shot puts anyone down, and three stop a car.',
    cooldown: 0.7,
    carCooldown: 0.8,
    pellets: 1,
    spread: 0.004,
    range: 90,
    carRange: 70,
    cone: 0.8,
    damage: 140,
    carDamage: 34,
    push: 1.6,
    auto: false,
    tracer: 0x9fe8ff,
    pitch: 0.75,
    model: { length: 0.66, height: 0.1, colour: 0x4a6a4a },
  },
  {
    id: 'grenades',
    name: 'Grenades',
    price: 5000,
    blurb: 'Lobbed in an arc at whoever is in front of her. They bounce, then go bang. Stand well back.',
    cooldown: 0.9,
    carCooldown: 1.1,
    pellets: 1,
    spread: 0,
    range: 30,
    carRange: 26,
    cone: 0.5,
    damage: 0,
    carDamage: 0,
    push: 1,
    auto: false,
    tracer: 0,
    pitch: 1,
    model: { length: 0.13, height: 0.13, colour: 0x3c5a2e },
    projectile: 'grenade',
  },
  {
    id: 'rocket',
    name: 'Rocket Launcher',
    price: 12000,
    blurb: 'A rocket that flies straight at whatever she aims at. A direct hit blows a car sky high.',
    cooldown: 1.5,
    carCooldown: 1.7,
    pellets: 1,
    spread: 0,
    range: 80,
    carRange: 70,
    cone: 0.7,
    damage: 0,
    carDamage: 0,
    push: 1,
    auto: false,
    tracer: 0,
    pitch: 1,
    model: { length: 0.9, height: 0.17, colour: 0x4a5a3a },
    projectile: 'rocket',
  },
];

/** Body armour: what is left of every hit she takes. */
export const VEST = { price: 2000, scale: 0.65, name: 'Body armour', blurb: 'Takes a third off every hit she takes, from cars, fists and bullets.' };

// ---- outfits -------------------------------------------------------------------

export interface Outfit {
  id: string;
  name: string;
  price: number;
  blurb: string;
  /** What changes from her usual look. */
  look: Partial<Look>;
  /** Incognito: the police lose track of her quicker. */
  perk?: 'incognito';
  /** On sale only from this level (a new rank's reward). */
  level?: number;
}

export const OUTFITS: readonly Outfit[] = [
  { id: 'marmalade', name: 'Marmalade', price: 0, blurb: 'Her marmalade bomber jacket, a white tee and navy jeans.', look: {} },
  {
    id: 'beach',
    name: 'Beach Day',
    price: 300,
    blurb: 'A pink tee, sky-blue shorts, white trainers and shades.',
    look: { jacket: 0, top: 0xe88fb0, bottom: 0x7fc8d8, legs: 'shorts', shoes: 0xf0f0ea, extra: 'shades' },
  },
  {
    id: 'night',
    name: 'Night Out',
    price: 600,
    blurb: 'A black jacket, a red top and shades, even after dark.',
    look: { jacket: 0x1f2128, top: 0xe24b3b, bottom: 0x1f2128, shoes: 0xf0f0ea, extra: 'shades' },
  },
  {
    id: 'sunday',
    name: 'Sunday Best',
    price: 700,
    blurb: 'A mint jacket, a navy skirt and her hair up in a bun.',
    look: { jacket: 0x7fc8d8, top: 0xf6f1e8, bottom: 0x2f4a7a, legs: 'skirt', shoes: 0xf0f0ea, hairStyle: 'bun' },
  },
  {
    id: 'rally',
    name: 'Rally Team',
    price: 900,
    blurb: 'Racing red from head to toe, and a cap.',
    look: { jacket: 0xc8302a, top: 0xf6f1e8, bottom: 0x2b2f3a, shoes: 0xc84a3a, hairStyle: 'cap' },
  },
  {
    id: 'incognito',
    name: 'Incognito',
    price: 2500,
    blurb: 'Grey from top to toe, a cap and shades. The police lose track of her much quicker.',
    look: { jacket: 0x6a7078, top: 0x3a3f4a, bottom: 0x3a3f4a, shoes: 0x2b2f3a, hairStyle: 'cap', extra: 'shades' },
    perk: 'incognito',
  },
  {
    id: 'golden',
    name: 'Solid Gold',
    price: 8000,
    blurb: 'A gold jacket and gold boots. Pure showing off.',
    look: { jacket: 0xf2c14e, top: 0xf6f1e8, bottom: 0x1f2128, shoes: 0xf2c14e },
  },
  // the rank outfits: each new rank from Deckhand up puts one on sale
  {
    id: 'deckhand',
    name: 'Deckhand',
    price: 400,
    level: 10,
    blurb: 'A navy pea jacket, a cream jumper and a cap, for the rank of Deckhand.',
    look: { jacket: 0x23355a, top: 0xf6f1e8, bottom: 0x2b2f3a, shoes: 0xf0f0ea, hairStyle: 'cap' },
  },
  {
    id: 'surplus',
    name: 'Army Surplus',
    price: 800,
    level: 20,
    blurb: 'Olive drab and sturdy boots, for the rank of Joyrider.',
    look: { jacket: 0x5d6b3a, top: 0x8a8a5a, bottom: 0x4a5230, shoes: 0x3a3226 },
  },
  {
    id: 'gullwing',
    name: 'Gull Botherer',
    price: 1200,
    level: 30,
    blurb: 'Gull white and grey with yellow trainers, for the rank of Gull Botherer.',
    look: { jacket: 0xf6f1e8, top: 0xa9b4bf, bottom: 0x6a7078, shoes: 0xf2c14e, extra: 'shades' },
  },
  {
    id: 'bigwheel',
    name: 'Big Wheel',
    price: 2000,
    level: 40,
    blurb: 'A sea-glass jacket over black, and shades, for the rank of Big Wheel.',
    look: { jacket: 0x2fd8c8, top: 0x1f2128, bottom: 0x1f2128, shoes: 0x2fd8c8, extra: 'shades' },
  },
  {
    id: 'smasher',
    name: 'Smasher',
    price: 5000,
    level: 50,
    blurb: 'Black, marmalade and gold. Only for a Smasher.',
    look: { jacket: 0x16181d, top: 0xd8732a, bottom: 0x16181d, shoes: 0xf2c14e, extra: 'shades' },
  },
];

/** How much quicker the police give up on her in the Incognito outfit. */
export const INCOGNITO_LOSE = 0.55;

// ---- cars ----------------------------------------------------------------------

export interface CarOffer {
  kind: VehicleKind;
  price: number;
  blurb: string;
}

export const CARS: readonly CarOffer[] = [
  { kind: 'pip', price: 1500, blurb: 'Tiny, nippy and easy to park.' },
  { kind: 'wasp', price: 2000, blurb: 'A scooter that squeezes through anything.' },
  { kind: 'loaf', price: 2500, blurb: 'A delivery van: heavy, sturdy and hard to stop.' },
  { kind: 'brannigan', price: 3000, blurb: 'A big comfy saloon.' },
  { kind: 'drizzle', price: 4000, blurb: 'Her very own ice-cream van, chimes and all.' },
  { kind: 'swift', price: 9000, blurb: 'The fastest thing in Gullhaven.' },
];

export const PAINTS: readonly number[] = [0xe24b3b, 0xf08a3c, 0xf2c14e, 0x3c8a5e, 0x2f6db5, 0xe88fb0, 0x9a7fd0, 0xf6f1e8, 0x1f2128];

/** The most cars she can keep. */
export const GARAGE_SIZE = 8;

export type UpgradeId = 'engine' | 'grip' | 'armour' | 'nitro';

export interface Upgrade {
  id: UpgradeId;
  name: string;
  blurb: string;
  /** Price of each level in turn. */
  prices: readonly number[];
}

export const UPGRADES: readonly Upgrade[] = [
  { id: 'engine', name: 'Engine tune', blurb: 'Quicker off the line and faster flat out, at every level.', prices: [1500, 3000, 5000] },
  { id: 'grip', name: 'Sticky tyres', blurb: 'More grip in the corners.', prices: [1200, 2500] },
  { id: 'armour', name: 'Armour plating', blurb: 'Takes a quarter off every knock, then half.', prices: [1500, 3500] },
  { id: 'nitro', name: 'Nitro', blurb: 'Boost pushes half as hard again.', prices: [2500] },
];

// ---- what she owns ---------------------------------------------------------------

export interface OwnedCar {
  kind: VehicleKind;
  color: number;
}

export interface ShopData {
  guns: string[];
  gun: string;
  outfits: string[];
  outfit: string;
  cars: OwnedCar[];
  upgrades: Record<UpgradeId, number>;
  vest: boolean;
}

export function defaultShop(): ShopData {
  return { guns: ['pea'], gun: 'pea', outfits: ['marmalade'], outfit: 'marmalade', cars: [], upgrades: { engine: 0, grip: 0, armour: 0, nitro: 0 }, vest: false };
}

type Loose = Record<string, unknown>;
const obj = (v: unknown): Loose => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Loose) : {});

function ids(v: unknown, known: readonly { id: string }[], always: string): string[] {
  const list = Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && known.some((k) => k.id === x)) : [];
  return [...new Set([always, ...list])];
}

/** Anything at all into valid shop data: unknown items dropped, levels in range. */
export function sanitizeShop(raw: unknown): ShopData {
  const p = obj(raw);
  const d = defaultShop();
  const guns = ids(p.guns, GUNS, 'pea');
  const outfits = ids(p.outfits, OUTFITS, 'marmalade');
  const cars: OwnedCar[] = [];
  if (Array.isArray(p.cars)) {
    for (const c of p.cars.slice(0, GARAGE_SIZE)) {
      const o = obj(c);
      if (!CARS.some((x) => x.kind === o.kind)) continue;
      const color = typeof o.color === 'number' && Number.isInteger(o.color) && o.color >= 0 && o.color <= 0xffffff ? o.color : PAINTS[0]!;
      cars.push({ kind: o.kind as VehicleKind, color });
    }
  }
  const u = obj(p.upgrades);
  const upgrades = { ...d.upgrades };
  for (const up of UPGRADES) {
    const n = u[up.id];
    upgrades[up.id] = typeof n === 'number' && Number.isInteger(n) ? Math.max(0, Math.min(up.prices.length, n)) : 0;
  }
  return {
    guns,
    gun: typeof p.gun === 'string' && guns.includes(p.gun) ? p.gun : 'pea',
    outfits,
    outfit: typeof p.outfit === 'string' && outfits.includes(p.outfit) ? p.outfit : 'marmalade',
    cars,
    upgrades,
    vest: p.vest === true,
  };
}

// ---- buying ----------------------------------------------------------------------

export type Purchase =
  | { kind: 'gun'; id: string }
  | { kind: 'vest' }
  | { kind: 'outfit'; id: string }
  | { kind: 'car'; car: VehicleKind; color: number }
  | { kind: 'upgrade'; id: UpgradeId };

/** What it costs, or why it cannot be bought. */
export function priceOf(shop: ShopData, p: Purchase, level = Infinity): number | string {
  switch (p.kind) {
    case 'gun': {
      const g = GUNS.find((x) => x.id === p.id);
      if (!g) return 'Not sold here';
      return shop.guns.includes(g.id) ? 'Owned' : g.price;
    }
    case 'vest':
      return shop.vest ? 'Owned' : VEST.price;
    case 'outfit': {
      const o = OUTFITS.find((x) => x.id === p.id);
      if (!o) return 'Not sold here';
      if (shop.outfits.includes(o.id)) return 'Owned';
      return o.level && level < o.level ? `Level ${o.level}` : o.price;
    }
    case 'car': {
      const c = CARS.find((x) => x.kind === p.car);
      if (!c) return 'Not sold here';
      if (shop.cars.length >= GARAGE_SIZE) return 'Garage full';
      return c.price;
    }
    case 'upgrade': {
      const u = UPGRADES.find((x) => x.id === p.id);
      if (!u) return 'Not sold here';
      const lvl = shop.upgrades[u.id];
      return lvl >= u.prices.length ? 'Fully upgraded' : u.prices[lvl]!;
    }
  }
}

/**
 * Buy something: takes the money and adds it to what she owns. Guns and
 * outfits are equipped at once. Returns the price paid, or why not.
 */
export function buy(save: { money: number; shop: ShopData; xp?: number }, p: Purchase): { ok: true; price: number } | { ok: false; reason: string } {
  const price = priceOf(save.shop, p, save.xp === undefined ? Infinity : levelOf(save.xp).level);
  if (typeof price === 'string') return { ok: false, reason: price };
  if (save.money < price) return { ok: false, reason: `Needs $${(price - save.money).toLocaleString('en-GB')} more` };
  const s = save.shop;
  save.money -= price;
  if (p.kind === 'gun') {
    s.guns.push(p.id);
    s.gun = p.id;
  } else if (p.kind === 'vest') s.vest = true;
  else if (p.kind === 'outfit') {
    s.outfits.push(p.id);
    s.outfit = p.id;
  } else if (p.kind === 'car') s.cars.push({ kind: p.car, color: PAINTS.includes(p.color) ? p.color : PAINTS[0]! });
  else s.upgrades[p.id]++;
  return { ok: true, price };
}

// ---- what it all does --------------------------------------------------------------

export function gunById(id: string): Gun {
  return GUNS.find((g) => g.id === id) ?? GUNS[0]!;
}

export function outfitById(id: string): Outfit {
  return OUTFITS.find((o) => o.id === id) ?? OUTFITS[0]!;
}

/** Her look in an outfit. */
export function outfitLook(base: Look, id: string): Look {
  return { ...base, ...outfitById(id).look };
}

/** The guns she owns, in shop order (for swapping). */
export function ownedGuns(shop: ShopData): Gun[] {
  return GUNS.filter((g) => shop.guns.includes(g.id));
}

/** The next gun she owns after the one in her hand. */
export function nextGun(shop: ShopData): string {
  const own = ownedGuns(shop);
  const i = own.findIndex((g) => g.id === shop.gun);
  return own[(i + 1) % own.length]!.id;
}

/** Her own car's handling with the upgrades fitted: a copy, never the shared spec. */
export function tunedSpec(kind: VehicleKind, up: Record<UpgradeId, number>): VehicleSpec {
  const b = VEHICLES[kind];
  const e = 1 + 0.1 * up.engine;
  const g = 1 + 0.08 * up.grip;
  return {
    ...b,
    accel: b.accel * e,
    topSpeed: b.topSpeed * (1 + 0.06 * up.engine),
    gripFront: b.gripFront * g,
    gripRear: b.gripRear * g,
    slideGripRear: b.slideGripRear * g,
    boostAccel: b.boostAccel * (up.nitro > 0 ? 1.5 : 1),
  };
}

/** What is left of every knock her own car takes. */
export function armourScale(up: Record<UpgradeId, number>): number {
  return 1 - 0.25 * up.armour;
}
