import { describe, expect, it } from 'vitest';
import { Quality } from '../../src/core/quality';

/** Feed `seconds` of frames at a steady interval. */
function feed(q: Quality, frameDt: number, seconds: number, playing: boolean): void {
  for (let t = 0; t < seconds; t += frameDt) q.sample(frameDt, playing);
}

describe('auto quality', () => {
  it('steps down when slow, then draws fewer pixels once on Low', () => {
    const q = new Quality('auto');
    expect(q.tier).toBe('medium');
    feed(q, 1 / 20, 12, true);
    expect(q.tier).toBe('low');
    feed(q, 1 / 20, 30, true);
    expect(q.resScale).toBe(0.6);
  });

  it('gives pixels back first, and never turns shadows on mid-game', () => {
    const q = new Quality('auto');
    feed(q, 1 / 20, 40, true);
    expect([q.tier, q.resScale]).toEqual(['low', 0.6]);
    feed(q, 1 / 60, 90, true);
    expect(q.resScale).toBe(1);
    expect(q.tier).toBe('low');
    // on the title screen it may climb
    feed(q, 1 / 60, 60, false);
    expect(q.tier).not.toBe('low');
  });

  it('phones start on Low and stop at Medium', () => {
    const q = new Quality('auto', true);
    expect(q.tier).toBe('low');
    feed(q, 1 / 60, 200, false);
    expect(q.tier).toBe('medium');
    expect(q.preset.shadowMap).toBeLessThanOrEqual(1024);
  });

  it('a manual choice is left alone', () => {
    const q = new Quality('high');
    feed(q, 1 / 15, 30, true);
    expect([q.tier, q.resScale]).toEqual(['high', 1]);
  });
});
