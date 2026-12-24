import { describe, expect, it } from 'vitest';
import { hashString, Rng } from '../../src/core/rng';
import { defaultSave, loadSave } from '../../src/core/save';

describe('rng', () => {
  it('is deterministic for a seed', () => {
    const a = new Rng(1234);
    const b = new Rng(1234);
    for (let i = 0; i < 100; i++) expect(a.next()).toBe(b.next());
  });
  it('stays in range', () => {
    const r = new Rng(9);
    for (let i = 0; i < 1000; i++) {
      const v = r.range(-3, 5);
      expect(v).toBeGreaterThanOrEqual(-3);
      expect(v).toBeLessThan(5);
      const n = r.int(1, 6);
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(6);
    }
  });
  it('hashes strings stably', () => {
    expect(hashString('gullhaven')).toBe(hashString('gullhaven'));
    expect(hashString('gullhaven')).not.toBe(hashString('gullhavem'));
  });
});

describe('save', () => {
  it('falls back to defaults without localStorage', () => {
    expect(loadSave()).toEqual(defaultSave());
  });
  it('survives corrupt storage', () => {
    const g = globalThis as unknown as { localStorage?: unknown };
    g.localStorage = { getItem: () => '{not json', setItem: () => { throw new Error('full'); } };
    expect(loadSave()).toEqual(defaultSave());
    delete g.localStorage;
  });
});
