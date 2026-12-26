import { describe, expect, it } from 'vitest';
import { EventBus } from '../../src/core/events';
import { backPay, badgeSvg, levelOf, levelReward, MAX_LEVEL, RANKS, rankOf, RankTracker, STAR_XP, XP, xpAt, xpToNext, type LevelInfo } from '../../src/core/rank';
import { defaultSave, sanitize } from '../../src/core/save';

describe('levels', () => {
  it('start at level 1 and climb by a growing amount', () => {
    expect(levelOf(0)).toEqual({ level: 1, into: 0, need: 150, stars: 0 });
    expect(levelOf(149).level).toBe(1);
    expect(levelOf(150).level).toBe(2);
    expect(xpToNext(2)).toBe(200);
    expect(levelOf(350).level).toBe(3);
    for (let l = 1; l < MAX_LEVEL; l++) {
      expect(xpAt(l + 1) - xpAt(l)).toBe(xpToNext(l));
      expect(levelOf(xpAt(l)).level).toBe(l);
      expect(levelOf(xpAt(l + 1) - 1).level).toBe(l);
    }
  });

  it('stop at the top and count stars after it', () => {
    const top = xpAt(MAX_LEVEL);
    expect(levelOf(top)).toEqual({ level: MAX_LEVEL, into: 0, need: STAR_XP, stars: 0 });
    expect(levelOf(top + STAR_XP * 3 + 10)).toEqual({ level: MAX_LEVEL, into: 10, need: STAR_XP, stars: 3 });
    expect(levelOf(Number.NaN).level).toBe(1);
    expect(levelOf(-5).level).toBe(1);
  });

  it('take a fair while to reach the top', () => {
    // a couple of hours of steady play, not ten minutes and not a lifetime
    expect(xpAt(MAX_LEVEL)).toBeGreaterThan(50_000);
    expect(xpAt(MAX_LEVEL)).toBeLessThan(80_000);
  });

  it('name a rank every five levels, ending with Smasher', () => {
    expect(rankOf(1).name).toBe('Pebble');
    expect(rankOf(4).name).toBe('Pebble');
    expect(rankOf(5).name).toBe('Rockpool');
    expect(rankOf(MAX_LEVEL).name).toBe('Smasher');
    expect(new Set(RANKS.map((r) => r.name)).size).toBe(RANKS.length);
  });

  it('draw a badge with one stripe per level of the rank', () => {
    const stripes = (svg: string) => (svg.match(/fill="#1c2b45"\/>/g) ?? []).length;
    expect(stripes(badgeSvg(1))).toBe(1);
    expect(stripes(badgeSvg(7))).toBe(3);
    expect(badgeSvg(MAX_LEVEL, 4)).toContain('>4</text>');
  });
});

function tracker(xp = 0) {
  const save = defaultSave();
  save.xp = xp;
  const events = new EventBus();
  const popups: string[] = [];
  const ups: { info: LevelInfo; name: string; newRank: boolean; reward: number }[] = [];
  const t = new RankTracker(save, events, {
    popup: (n, label) => popups.push(`+${n} ${label}`),
    levelUp: (info, rank, newRank, reward) => ups.push({ info, name: rank.name, newRank, reward }),
  });
  return { save, events, popups, ups, t };
}

describe('the rank tracker', () => {
  it('pays XP for what she does and shows it', () => {
    const { save, events, popups } = tracker();
    events.emit('player:carjack', { vehicleId: 1 });
    events.emit('chip:collected', { id: 3, total: 1 });
    expect(save.xp).toBe(XP.carjack + XP.chip);
    expect(popups).toEqual([`+${XP.carjack} Carjack`, `+${XP.chip} Golden chip`]);
  });

  it('gathers a burst of the same thing into one line', () => {
    const { t, events, popups } = tracker();
    for (let i = 0; i < 5; i++) events.emit('smash', { kind: 'bin', byPlayer: true });
    events.emit('smash', { kind: 'bin', byPlayer: false });
    expect(popups).toEqual([`+${XP.smash} Smash`]);
    t.frame(2, 0);
    expect(popups).toEqual([`+${XP.smash} Smash`, `+${XP.smash * 4} Smash x4`]);
  });

  it('levels up with cash, and says when it is a new rank', () => {
    const { save, ups, t } = tracker(xpAt(4) + 100);
    const money = save.money;
    t.award(500, 'Test');
    expect(ups).toHaveLength(1);
    expect(ups[0]!.info.level).toBe(5);
    expect(ups[0]!.name).toBe('Rockpool');
    expect(ups[0]!.newRank).toBe(true);
    expect(save.money - money).toBe(levelReward(5));
  });

  it('pays every level passed at once, with one fanfare', () => {
    const { save, ups, t } = tracker(0);
    t.award(xpAt(4), 'Lots');
    expect(ups).toHaveLength(1);
    expect(ups[0]!.info.level).toBe(4);
    expect(save.money).toBe(levelReward(2) + levelReward(3) + levelReward(4));
  });

  it('pays for getting away from the police by how hot it was', () => {
    const { save, events } = tracker();
    events.emit('wanted:lost', { level: 3 });
    expect(save.xp).toBe(XP.escape * 3);
  });

  it('pays medals, best results and even a failed try', () => {
    const { save, events } = tracker();
    events.emit('challenge:end', { id: 'x', finished: true, medal: 3, value: 1, best: true });
    expect(save.xp).toBe(XP.challenge + 3 * XP.medal + XP.challengeBest);
    events.emit('challenge:end', { id: 'x', finished: false, medal: 0, value: 1, best: false });
    expect(save.xp).toBe(XP.challenge + 3 * XP.medal + XP.challengeBest + XP.challengeTried);
  });

  it('counts distance driven a kilometre at a time, ignoring glitches', () => {
    const { save, t } = tracker();
    for (let i = 0; i < 99; i++) t.frame(0.1, 10);
    expect(save.xp).toBe(0);
    t.frame(0.1, 10);
    expect(save.xp).toBe(XP.drive);
    t.frame(0.1, 5000);
    expect(save.xp).toBe(XP.drive);
  });
});

describe('saves', () => {
  it('keep XP, and give a save from before levels back pay', () => {
    expect(sanitize({ version: 2, xp: 1234 }).xp).toBe(1234);
    expect(sanitize({ version: 2, xp: 'lots' }).xp).toBe(0);
    const old = sanitize({ version: 2, chips: [1, 2], stats: { carjacks: 10, challengesDone: 3 }, challenges: { a: { best: 1, medal: 3 } } });
    expect(old.xp).toBe(2 * XP.chip + 10 * XP.carjack + 3 * XP.challenge + 3 * XP.medal);
    expect(old.rankSeen).toBe(false);
    expect(backPay(defaultSave())).toBe(0);
  });
});
