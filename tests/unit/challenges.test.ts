import { describe, expect, it } from 'vitest';
import { followsLine, formatResult, formatTarget, formatTime, higherIsBetter, isBetter, medalFor, needsAircraft, needsPolice, needsWheels, rewardFor, smashPoints } from '../../src/challenges/rules';
import { tourLength } from '../../src/challenges/challenges';
import { defaultSave, exportCode, importCode, sanitize } from '../../src/core/save';
import { statGroups } from '../../src/core/stats';

describe('challenge rules', () => {
  it('awards medals by time for races and by points for smash sprees', () => {
    const times = [30, 24, 20] as const; // bronze, silver, gold
    expect(medalFor('race', 19.9, times)).toBe(3);
    expect(medalFor('race', 20, times)).toBe(3);
    expect(medalFor('race', 22, times)).toBe(2);
    expect(medalFor('race', 29, times)).toBe(1);
    expect(medalFor('race', 31, times)).toBe(0);
    expect(medalFor('getaway', 25, times)).toBe(1);
    const points = [10, 20, 30] as const;
    expect(medalFor('smash', 9, points)).toBe(0);
    expect(medalFor('smash', 10, points)).toBe(1);
    expect(medalFor('smash', 29, points)).toBe(2);
    expect(medalFor('smash', 45, points)).toBe(3);
    expect(medalFor('race', Number.NaN, times)).toBe(0);
    const metres = [45, 58, 70] as const;
    expect(medalFor('jump', 44, metres)).toBe(0);
    expect(medalFor('jump', 58, metres)).toBe(2);
    expect(medalFor('jump', 72.6, metres)).toBe(3);
    expect(isBetter('jump', 60, 58)).toBe(true);
    expect(needsWheels('race')).toBe(true);
    expect(needsWheels('jump')).toBe(true);
    expect(needsWheels('smash')).toBe(false);
  });

  it('scores the foot race by time and drifting and big air upwards', () => {
    expect(medalFor('run', 20, [35, 25, 21])).toBe(3);
    expect(medalFor('run', 30, [35, 25, 21])).toBe(1);
    expect(medalFor('drift', 250, [120, 240, 360])).toBe(2);
    expect(medalFor('drift', 100, [120, 240, 360])).toBe(0);
    expect(medalFor('air', 15.2, [5, 10, 15])).toBe(3);
    expect(isBetter('run', 20, 21)).toBe(true);
    expect(isBetter('drift', 300, 250)).toBe(true);
    expect(isBetter('air', 9, 9.5)).toBe(false);
    // the foot race is the one race without wheels
    expect(needsWheels('run')).toBe(false);
    expect(needsWheels('drift')).toBe(true);
    expect(needsWheels('air')).toBe(true);
    expect(followsLine('run')).toBe(true);
    expect(followsLine('race')).toBe(true);
    expect(followsLine('jump')).toBe(true);
    expect(followsLine('drift')).toBe(false);
    expect(followsLine('air')).toBe(false);
    expect(formatResult('run', 21.37)).toBe('21.3 s');
    expect(formatResult('drift', 251.6)).toBe('252 m sideways');
    expect(formatResult('air', 12.34)).toBe('12.3 s of air');
    expect(formatTarget('drift', 240)).toBe('240 m');
    expect(formatTarget('air', 10)).toBe('10 s');
    expect(formatTarget('smash', 30)).toBe('30');
    expect(formatTarget('jump', 58)).toBe('58 m');
    expect(formatTarget('run', 64.25)).toBe('1:04.2');
  });

  it('times the beacon hunt, on foot or on wheels, along the nearest-first tour', () => {
    expect(medalFor('hunt', 40, [57, 44, 36])).toBe(2);
    expect(isBetter('hunt', 40, 41)).toBe(true);
    expect(needsWheels('hunt')).toBe(false);
    expect(followsLine('hunt')).toBe(false);
    expect(formatTarget('hunt', 57)).toBe('57.0 s');
    // nearest first: (0,0) to (10,0) to (10,10), then back across to (-5,10)
    expect(tourLength({ x: 0, z: 0 }, [{ x: -5, z: 10 }, { x: 10, z: 10 }, { x: 10, z: 0 }])).toBeCloseTo(35);
    expect(tourLength({ x: 3, z: 4 }, [])).toBe(0);
  });

  it('scores the speed trap in mph, wrecking in cars and holding out in time, all upwards', () => {
    expect(medalFor('speed', 86, [70, 85, 98])).toBe(2);
    expect(medalFor('speed', 69.9, [70, 85, 98])).toBe(0);
    expect(medalFor('wreck', 10, [3, 6, 10])).toBe(3);
    expect(medalFor('survive', 41, [40, 75, 120])).toBe(1);
    expect(isBetter('speed', 90, 88)).toBe(true);
    expect(isBetter('survive', 30, 40)).toBe(false);
    expect(needsWheels('speed')).toBe(true);
    expect(needsWheels('wreck')).toBe(false);
    expect(needsWheels('survive')).toBe(false);
    expect(needsPolice('survive')).toBe(true);
    expect(needsPolice('getaway')).toBe(true);
    expect(needsPolice('wreck')).toBe(false);
    expect(followsLine('speed')).toBe(false);
    expect(formatTarget('speed', 98)).toBe('98 mph');
    expect(formatTarget('wreck', 6)).toBe('6');
    expect(formatTarget('survive', 75)).toBe('1:15.0');
    expect(formatResult('speed', 97.6)).toBe('98 mph');
    expect(formatResult('wreck', 1)).toBe('1 car wrecked');
    expect(formatResult('wreck', 4)).toBe('4 cars wrecked');
    expect(formatResult('survive', 120)).toBe('2:00.0 on the run');
  });

  it('sends the flying courses to the aircraft, timed', () => {
    expect(needsAircraft('sky')).toBe(true);
    expect(needsWheels('sky')).toBe(false);
    expect(higherIsBetter('sky')).toBe(false);
    expect(formatResult('sky', 75.4)).toBe(formatTime(75.4));
  });

  it('scores the Drop Zone in metres from the middle, less is better', () => {
    expect(needsAircraft('drop')).toBe(true);
    expect(needsWheels('drop')).toBe(false);
    expect(higherIsBetter('drop')).toBe(false);
    expect(medalFor('drop', 2.4, [25, 10, 3])).toBe(3);
    expect(medalFor('drop', 9.9, [25, 10, 3])).toBe(2);
    expect(medalFor('drop', 30, [25, 10, 3])).toBe(0);
    expect(formatResult('drop', 4.24)).toBe('4.2 m from the middle');
    expect(formatTarget('drop', 10)).toBe('10 m');
  });

  it('knows which way is better', () => {
    expect(isBetter('race', 20, undefined)).toBe(true);
    expect(isBetter('race', 20, 21)).toBe(true);
    expect(isBetter('race', 22, 21)).toBe(false);
    expect(isBetter('smash', 22, 21)).toBe(true);
    expect(isBetter('smash', 21, 21)).toBe(false);
  });

  it('pays each medal once, topping up on an upgrade', () => {
    const r = [100, 250, 500] as const;
    expect(rewardFor(0, 0, r)).toBe(0);
    expect(rewardFor(0, 1, r)).toBe(100);
    expect(rewardFor(1, 3, r)).toBe(400);
    expect(rewardFor(3, 3, r)).toBe(0);
    expect(rewardFor(3, 1, r)).toBe(0);
  });

  it('scores smashes and words results', () => {
    expect(smashPoints('bin')).toBe(1);
    expect(smashPoints('gull')).toBe(2);
    expect(smashPoints('lamp')).toBe(3);
    expect(formatTime(9.56)).toBe('9.5 s');
    expect(formatTime(64.25)).toBe('1:04.2');
    expect(formatTime(600)).toBe('10:00.0');
    expect(formatTime(-1)).toBe('-');
    expect(formatResult('smash', 1)).toBe('1 point');
    expect(formatResult('smash', 31)).toBe('31 points');
    expect(formatResult('race', 46)).toBe('46.0 s');
    expect(formatResult('jump', 72.61)).toBe('72.6 m');
  });
});

describe('challenge records in the save', () => {
  it('keeps good records and drops anything odd', () => {
    const s = sanitize({
      version: 2,
      challenges: {
        harbour: { best: 18.4, medal: 3 },
        'market-smash': { best: 31, medal: 9 },
        loop: { best: 'fast', medal: 2 },
        __proto__: { best: 1, medal: 3 },
        'Bad Id!': { best: 1, medal: 1 },
        hill: { best: -4, medal: -1 },
      },
    });
    expect(s.challenges).toEqual({ harbour: { best: 18.4, medal: 3 }, 'market-smash': { best: 31, medal: 3 }, hill: { best: 0, medal: 0 } });
    expect(Object.getPrototypeOf(s.challenges)).toBe(Object.prototype);
    // a hostile save straight from JSON, where __proto__ is an ordinary key
    const hostile = sanitize(JSON.parse('{"version":2,"challenges":{"__proto__":{"best":1,"medal":3},"cones":{"best":12,"medal":1}}}'));
    expect(hostile.challenges).toEqual({ cones: { best: 12, medal: 1 } });
    expect(Object.getPrototypeOf(hostile.challenges)).toBe(Object.prototype);
  });

  it('defaults the minimap on and the records empty', () => {
    const d = defaultSave();
    expect(d.settings.minimap).toBe(true);
    expect(d.challenges).toEqual({});
    expect(sanitize({ settings: { minimap: false } }).settings.minimap).toBe(false);
    expect(sanitize({ settings: { minimap: 'no' } }).settings.minimap).toBe(true);
  });

  it('travel in a save code', () => {
    const d = defaultSave();
    d.challenges.harbour = { best: 18.4, medal: 3 };
    d.stats.challengesDone = 4;
    const back = importCode(exportCode(d), d.settings);
    expect(back?.challenges.harbour).toEqual({ best: 18.4, medal: 3 });
    expect(back?.stats.challengesDone).toBe(4);
  });

  it('show on the Progress screen', () => {
    const d = defaultSave();
    d.challenges.harbour = { best: 18.4, medal: 3 };
    d.challenges.loop = { best: 70, medal: 1 };
    d.stats.challengesDone = 5;
    const g = statGroups(d, { count: 0, total: 20 }, 9).find((x) => x.title === 'Challenges')!;
    expect(g.rows).toContainEqual(['Challenges tried', '2 of 9']);
    expect(g.rows).toContainEqual(['Gold medals', '1']);
    expect(g.rows).toContainEqual(['Bronze medals', '1']);
    expect(g.rows).toContainEqual(['Finished', '5']);
  });
});
