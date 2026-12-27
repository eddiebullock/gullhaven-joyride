import { afterEach, describe, expect, it } from 'vitest';
import { EventBus } from '../../src/core/events';
import { defaultSave, exportCode, importCode, loadSave, migrate, sanitize, SAVE_KEY, SAVE_KEY_V1, writeSave } from '../../src/core/save';
import { formatDistance, formatDuration, statGroups, StatsTracker } from '../../src/core/stats';

/** A Map-backed localStorage stand-in. */
function fakeStorage(seed: Record<string, string> = {}) {
  const m = new Map(Object.entries(seed));
  const st = {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    map: m,
  };
  (globalThis as unknown as { localStorage?: unknown }).localStorage = st;
  return st;
}

afterEach(() => {
  delete (globalThis as unknown as { localStorage?: unknown }).localStorage;
});

describe('save v2', () => {
  it('migrates a version 1 save and keeps everything it had', () => {
    const v1 = {
      version: 1,
      settings: { masterVolume: 0.3, musicVolume: 0.2, sfxVolume: 1, quality: 'low', wardens: false, radioStation: 2, mouseLook: false },
      chips: [3, 7, 7, 12],
      bestJump: { distance: 61.5, airtime: 2.4 },
      hintsSeen: true,
      money: 4321,
      smashed: 88,
    };
    const st = fakeStorage({ [SAVE_KEY_V1]: JSON.stringify(v1) });
    const s = loadSave();
    expect(s.version).toBe(2);
    expect(s.money).toBe(4321);
    expect(s.smashed).toBe(88);
    expect(s.chips).toEqual([3, 7, 12]);
    expect(s.bestJump).toEqual({ distance: 61.5, airtime: 2.4 });
    expect(s.settings.quality).toBe('low');
    expect(s.settings.wardens).toBe(false);
    expect(s.stats).toEqual(defaultSave().stats);
    expect(s.resume).toBeNull();
    // writing goes to the v2 key and leaves v1 alone for any old cached page
    writeSave(s);
    expect(st.map.has(SAVE_KEY)).toBe(true);
    expect(JSON.parse(st.map.get(SAVE_KEY_V1)!)).toEqual(v1);
  });

  it('prefers v2 over v1', () => {
    const v2 = { ...defaultSave(), money: 50 };
    fakeStorage({ [SAVE_KEY]: JSON.stringify(v2), [SAVE_KEY_V1]: JSON.stringify({ version: 1, money: 999 }) });
    expect(loadSave().money).toBe(50);
  });

  it('round-trips through storage', () => {
    fakeStorage();
    const s = defaultSave();
    s.money = 77;
    s.stats.distanceDriven = 12345.6;
    s.stats.carsTaken = 9;
    s.resume = { x: 10, z: -20, facing: 1.2, time: 18.5, vehicle: 'swift' };
    expect(writeSave(s)).toBe(true);
    const back = loadSave();
    expect(back.money).toBe(77);
    expect(back.stats.distanceDriven).toBeCloseTo(12345.6);
    expect(back.stats.carsTaken).toBe(9);
    expect(back.resume).toEqual(s.resume);
    expect(back.savedAt).toBeGreaterThan(0);
  });

  it('sanitises hostile and broken values', () => {
    const s = sanitize({
      version: 2,
      money: -5,
      smashed: 'lots',
      chips: [1, 1.5, -2, 'x', 4, 4, 1e9],
      friends: [3, 3, -1, 'cat', 2.5, 7],
      settings: { masterVolume: 9, quality: 'ultra', wardens: 'yes' },
      bestJump: { distance: Infinity, airtime: NaN },
      stats: { playTime: -10, topSpeed: 1e6, highestHeat: 99, carsTaken: 3.7, sessions: null },
      resume: { x: 1e9, z: 2, facing: 0, time: 40, vehicle: '<script>' },
      __proto__: { evil: true },
    });
    expect(s.money).toBe(0);
    expect(s.smashed).toBe(0);
    expect(s.chips).toEqual([1, 4]);
    expect(s.friends).toEqual([3, 7]);
    expect(s.settings.masterVolume).toBe(1);
    expect(s.settings.quality).toBe('auto');
    expect(s.settings.wardens).toBe(true);
    expect(s.bestJump).toEqual({ distance: 0, airtime: 0 });
    expect(s.stats.playTime).toBe(0);
    expect(s.stats.topSpeed).toBe(200);
    expect(s.stats.highestHeat).toBe(5);
    expect(s.stats.carsTaken).toBe(3);
    expect(s.stats.sessions).toBe(0);
    expect(s.resume).toEqual({ x: 5000, z: 2, facing: 0, time: 24, vehicle: null });
    expect((s as unknown as { evil?: boolean }).evil).toBeUndefined();
  });

  it('rejects unknown versions and junk', () => {
    expect(migrate(null)).toBeNull();
    expect(migrate('hello')).toBeNull();
    expect(migrate({ version: 3 })).toBeNull();
    fakeStorage({ [SAVE_KEY]: '{not json', [SAVE_KEY_V1]: '[]' });
    expect(loadSave()).toEqual(defaultSave());
  });

  it('never throws when storage refuses writes', () => {
    (globalThis as unknown as { localStorage?: unknown }).localStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(writeSave(defaultSave())).toBe(false);
  });
});

describe('save codes', () => {
  it('carries progress but not settings', () => {
    const a = defaultSave();
    a.money = 1234;
    a.chips = [1, 2, 3];
    a.friends = [4, 9];
    a.stats.jumps = 17;
    a.settings.quality = 'high';
    const code = exportCode(a);
    expect(code.startsWith('SMAL2.')).toBe(true);
    const mine = { ...defaultSave().settings, quality: 'low' as const };
    const b = importCode(`  ${code}\n`, mine);
    expect(b).not.toBeNull();
    expect(b!.money).toBe(1234);
    expect(b!.chips).toEqual([1, 2, 3]);
    expect(b!.friends).toEqual([4, 9]);
    expect(b!.stats.jumps).toBe(17);
    expect(b!.settings.quality).toBe('low');
  });

  it('rejects altered, truncated and foreign codes', () => {
    const code = exportCode({ ...defaultSave(), money: 10 });
    const [p, body, sum] = code.split('.');
    const s = defaultSave().settings;
    expect(importCode(`${p}.${body!.slice(0, -4)}.${sum}`, s)).toBeNull();
    expect(importCode(`${p}.${body}.zzzz`, s)).toBeNull();
    expect(importCode(`OTHER.${body}.${sum}`, s)).toBeNull();
    expect(importCode('', s)).toBeNull();
    expect(importCode('SMAL2.!!!.1', s)).toBeNull();
  });
});

describe('stats', () => {
  it('counts events and measures movement', () => {
    const save = defaultSave();
    const events = new EventBus();
    const t = new StatsTracker(save, events);
    t.beginSession(1000);
    expect(save.stats.sessions).toBe(1);
    expect(save.stats.firstPlayed).toBe(1000);
    events.emit('player:enter', { vehicleId: 1 });
    events.emit('crime', { kind: 'robbery', x: 0, z: 0 });
    events.emit('crime', { kind: 'knockout', x: 0, z: 0 });
    events.emit('shot', { x: 0, y: 0, z: 0, byPlayer: true });
    events.emit('shot', { x: 0, y: 0, z: 0, byPlayer: false });
    events.emit('wanted:level', { level: 3, previous: 2 });
    events.emit('wanted:level', { level: 1, previous: 3 });
    events.emit('money', { amount: 50, total: 50 });
    events.emit('money', { amount: -20, total: 30 });
    events.emit('smash', { kind: 'gull', byPlayer: true });
    events.emit('smash', { kind: 'lamp', byPlayer: true });
    events.emit('smash', { kind: 'lamp', byPlayer: false });
    events.emit('stunt:land', { distance: 30, airtime: 1.5, best: true });
    // one crash is many contact events
    events.emit('vehicle:impact', { vehicleId: 1, position: null as never, intensity: 9, isPlayer: true });
    events.emit('vehicle:impact', { vehicleId: 1, position: null as never, intensity: 9, isPlayer: true });
    const s = save.stats;
    expect([s.carsTaken, s.robberies, s.knockouts, s.shotsFired]).toEqual([1, 1, 1, 1]);
    expect(s.highestHeat).toBe(3);
    expect([s.cashEarned, s.cashLost]).toEqual([50, 20]);
    expect([s.gullsClipped, s.lampsSnapped]).toEqual([1, 1]);
    expect([s.jumps, s.totalAirtime, s.bigCrashes]).toEqual([1, 1.5, 1]);

    for (let i = 0; i < 60; i++) t.frame(1 / 60, { mode: 'drive', speed: 20 });
    expect(s.distanceDriven).toBeCloseTo(20, 5);
    expect(s.topSpeed).toBe(20);
    expect(s.playTime).toBeCloseTo(1, 5);
    // a physics glitch adds no distance or speed; a stalled frame adds nothing at all
    t.frame(1 / 60, { mode: 'drive', speed: 5000 });
    t.frame(3, { mode: 'drive', speed: 20 });
    expect(s.topSpeed).toBe(20);
    expect(s.distanceDriven).toBeCloseTo(20, 5);
    expect(s.playTime).toBeCloseTo(1 + 1 / 60, 5);
  });

  it('formats for a British reader', () => {
    expect(formatDuration(42)).toBe('42 s');
    expect(formatDuration(125)).toBe('2 min 5 s');
    expect(formatDuration(3 * 3600 + 7 * 60)).toBe('3 h 7 min');
    expect(formatDistance(100)).toBe('109 yards');
    expect(formatDistance(1609.344 * 12.34)).toBe('12.3 miles');
    const pals = defaultSave();
    pals.friends = [0, 5, 6];
    const groups = statGroups(pals, { count: 2, total: 20 }, 0, 25);
    const rows = groups.flatMap((g) => g.rows);
    expect(rows.find(([k]) => k === 'Golden chips')?.[1]).toBe('2 of 20');
    expect(rows.find(([k]) => k === 'Strays befriended')?.[1]).toBe('3 of 25');
    expect(rows.find(([k]) => k === 'Top speed')?.[1]).toBe('0 mph');
    expect(rows.length).toBeGreaterThan(20);
  });
});
