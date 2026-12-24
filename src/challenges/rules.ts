// Challenge rules that need no world: medals, rewards and how results read.
// Kept free of three.js so the unit tests can run them directly.

export type ChallengeKind = 'race' | 'smash' | 'getaway' | 'jump';

/** Medal thresholds, bronze to gold. Races and getaways: seconds (less is better). Smash: points. Jump: metres. */
export type Medals = readonly [bronze: number, silver: number, gold: number];

export const MEDAL_NAMES = ['No medal', 'Bronze', 'Silver', 'Gold'] as const;

/** Points per thing smashed in a smash challenge. */
export function smashPoints(kind: string): number {
  if (kind === 'lamp') return 3;
  if (kind === 'gull') return 2;
  return 1;
}

/** Higher is better for smash scores and jump distances; lower is better for times. */
export function higherIsBetter(kind: ChallengeKind): boolean {
  return kind === 'smash' || kind === 'jump';
}

/** Races and the stunt need a vehicle. */
export function needsWheels(kind: ChallengeKind): boolean {
  return kind === 'race' || kind === 'jump';
}

/** 0 none, 1 bronze, 2 silver, 3 gold. */
export function medalFor(kind: ChallengeKind, value: number, medals: Medals): number {
  if (!Number.isFinite(value)) return 0;
  let m = 0;
  for (let i = 0; i < 3; i++) {
    const ok = higherIsBetter(kind) ? value >= medals[i]! : value <= medals[i]!;
    if (ok) m = i + 1;
  }
  return m;
}

/** Is `value` an improvement on the previous best (or the first result)? */
export function isBetter(kind: ChallengeKind, value: number, previous: number | undefined): boolean {
  if (previous === undefined) return true;
  return higherIsBetter(kind) ? value > previous : value < previous;
}

/**
 * Cash for a result: the value of the new medal less what the old one already
 * paid, so each medal pays once. Finishing without a medal pays nothing.
 */
export function rewardFor(previousMedal: number, medal: number, rewards: readonly [number, number, number]): number {
  const worth = (m: number) => (m <= 0 ? 0 : rewards[Math.min(3, m) - 1]!);
  return Math.max(0, worth(medal) - worth(previousMedal));
}

/** 64.25 -> "1:04.2"; 9.5 -> "9.5 s". */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '-';
  const tenths = Math.floor(seconds * 10);
  const m = Math.floor(tenths / 600);
  const s = (tenths % 600) / 10;
  if (m === 0) return `${s.toFixed(1)} s`;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

/** A result as she would say it: a time, or so many points. */
export function formatResult(kind: ChallengeKind, value: number): string {
  if (kind === 'smash') return `${Math.round(value)} point${Math.round(value) === 1 ? '' : 's'}`;
  if (kind === 'jump') return `${value.toFixed(1)} m`;
  return formatTime(value);
}
