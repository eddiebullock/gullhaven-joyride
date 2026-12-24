// Settings and progress in localStorage. Every access is wrapped: private
// browsing, storage quotas or a disabled storage API must never break the game.

export type QualityLevel = 'low' | 'medium' | 'high' | 'auto';

export interface SaveData {
  version: 1;
  settings: {
    masterVolume: number;
    musicVolume: number;
    sfxVolume: number;
    quality: QualityLevel;
    wardens: boolean;
    radioStation: number;
    mouseLook: boolean;
  };
  chips: number[];
  bestJump: { distance: number; airtime: number };
  hintsSeen: boolean;
  /** Cash in pocket. */
  money: number;
  /** Things smashed, ever. */
  smashed: number;
}

const KEY = 'gullhaven-joyride/v1';

export function defaultSave(): SaveData {
  return {
    version: 1,
    settings: {
      masterVolume: 0.8,
      musicVolume: 0.7,
      sfxVolume: 0.9,
      quality: 'auto',
      wardens: true,
      radioStation: 0,
      mouseLook: true,
    },
    chips: [],
    bestJump: { distance: 0, airtime: 0 },
    hintsSeen: false,
    money: 0,
    smashed: 0,
  };
}

export function loadSave(): SaveData {
  const fallback = defaultSave();
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    if (!parsed || parsed.version !== 1) return fallback;
    return {
      ...fallback,
      ...parsed,
      settings: { ...fallback.settings, ...(parsed.settings ?? {}) },
      bestJump: { ...fallback.bestJump, ...(parsed.bestJump ?? {}) },
      chips: Array.isArray(parsed.chips) ? parsed.chips.filter((n) => typeof n === 'number') : [],
      smashed: typeof parsed.smashed === 'number' && Number.isFinite(parsed.smashed) ? Math.max(0, Math.floor(parsed.smashed)) : 0,
      money: typeof parsed.money === 'number' && Number.isFinite(parsed.money) ? Math.max(0, Math.floor(parsed.money)) : 0,
    };
  } catch {
    return fallback;
  }
}

export function writeSave(data: SaveData): void {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(data));
  } catch {
    // Storage unavailable or full: progress just will not persist.
  }
}
