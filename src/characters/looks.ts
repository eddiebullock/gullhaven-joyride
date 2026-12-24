// Random looks for the people of Gullhaven, and the police uniform.

import { PALETTE } from '../config/palette';
import type { HairStyle, Look } from './rig';

const HAIR = [0x2a1d14, 0x5a3a22, 0x8a5a2e, 0xc9a25e, 0xe2dccd, 0x1a1a1a, 0xa8482a, 0xf0d28a, 0x6b6b6b];
const STYLES: [HairStyle, number][] = [
  ['short', 4],
  ['bob', 2],
  ['ponytail', 1.5],
  ['bun', 1.2],
  ['cap', 1.5],
  ['bald', 1],
];
const TOPS = [0xf6f1e8, 0xe24b3b, 0x2f6db5, 0xf2c14e, 0x3c8a5e, 0xe88fb0, 0x7fc8d8, 0x2b2f3a, 0xf08a3c, 0x9a7fd0, 0xd8d0b8, 0x5b8a3c];
const JACKETS = [0, 0, 0, 0x2b2f3a, 0x6a4a32, 0x3a5a7a, 0x8a2f2f, 0x4a6a4a, 0xc8b48a];
const BOTTOMS = [0x2f4a7a, 0x3a3f4a, 0x1f2128, 0xc8b48a, 0x6a7078, 0x4a5a3a, 0x7a2f3a, 0x2a3a5a];
const SHOES = [0x2b2f3a, 0xf0f0ea, 0x6a4a32, 0xc84a3a, 0x1a1a1a, 0x3a6a9a];

function pick<T>(a: readonly T[], r: () => number): T {
  return a[Math.floor(r() * a.length)]!;
}

function weighted<T>(a: [T, number][], r: () => number): T {
  const total = a.reduce((s, x) => s + x[1], 0);
  let t = r() * total;
  for (const [v, w] of a) if ((t -= w) <= 0) return v;
  return a[0]![0];
}

export function randomLook(r: () => number = Math.random): Look {
  const legsRoll = r();
  return {
    skin: pick(PALETTE.skin, r),
    hair: pick(HAIR, r),
    hairStyle: weighted(STYLES, r),
    top: pick(TOPS, r),
    jacket: pick(JACKETS, r),
    bottom: pick(BOTTOMS, r),
    shoes: pick(SHOES, r),
    height: 0.9 + r() * 0.18,
    build: 0.85 + r() * 0.35,
    legs: legsRoll < 0.62 ? 'trousers' : legsRoll < 0.86 ? 'shorts' : 'skirt',
    extra: r() < 0.14 ? 'shades' : 'none',
  };
}

export function policeLook(r: () => number = Math.random): Look {
  return {
    skin: pick(PALETTE.skin, r),
    hair: pick(HAIR.slice(0, 7), r),
    hairStyle: r() < 0.5 ? 'short' : 'bun',
    top: 0xf2f2ee,
    jacket: 0x1d2a44,
    bottom: 0x1a2236,
    shoes: 0x14161c,
    height: 0.98 + r() * 0.1,
    build: 1.0 + r() * 0.15,
    legs: 'trousers',
    extra: 'police',
  };
}
