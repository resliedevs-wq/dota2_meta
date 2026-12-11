import { describe, expect, it } from 'vitest';
import { computeProfiles, percentile, profileStats, type ProfileRow } from './profiles.ts';

const row = (heroId: number, over: Partial<ProfileRow> = {}): ProfileRow => ({
  grp: 'divine_plus', heroId, position: 0, games: 100, minutes: 4000, castGames: 100, castMinutes: 4000,
  kills: 300, deaths: 600, assists: 1200, heroDamage: 2_000_000, towerDamage: 100_000,
  peakIdx: 100, dpmIdx: 100, disableValue: 400, hardDisableS: 800, ...over,
});

describe('profileStats', () => {
  it('averages the damage indices per game and normalizes per 10 minutes', () => {
    const s = profileStats(row(1, { peakIdx: 150, castMinutes: 2000 }), [
      { grp: 'divine_plus', heroId: 1, position: 0, abilityId: 10, kind: 'stun', value: 300 },
      { grp: 'divine_plus', heroId: 1, position: 0, abilityId: 11, kind: 'slow', value: 100 },
    ]);
    expect(s.peakMinuteIdx).toBe(1.5);
    expect(s.perMinuteIdx).toBe(1);
    expect(s.disableValuePer10).toBe(2); // 400 × 10 / 2000 cast minutes
    expect(s.kda).toBe(1.5);
    expect(s.heroDamagePer10).toBe(5000);
    expect(s.topDisables).toEqual([{ abilityId: 10, kind: 'stun', share: 0.75 }, { abilityId: 11, kind: 'slow', share: 0.25 }]);
  });
});

describe('percentile', () => {
  it('excludes itself from its own pool and counts ties half', () => {
    expect(percentile(3, [1, 2, 3], true)).toBe(100);
    expect(percentile(2, [1, 2, 2, 3], true)).toBe(50);
    expect(percentile(5, [1, 2, 3], false)).toBe(100);
    expect(percentile(2, [1, 2, 3], false)).toBe(50);
  });
});

describe('computeProfiles', () => {
  const rows = [
    row(1, { peakIdx: 200, dpmIdx: 150 }), // nuker
    row(2, { disableValue: 3000 }), // disabler
    row(3, { kills: 900, deaths: 300, heroDamage: 4_000_000, towerDamage: 600_000, peakIdx: 50, dpmIdx: 50 }), // carry
    row(4, { games: 10, disableValue: 9999 }), // too few games: not scored, not compared
    row(3, { position: 1, kills: 900, deaths: 300, heroDamage: 4_000_000, towerDamage: 600_000 }), // a position row
    row(5, { castGames: 5 }), // too few games with cast data: no disabler score
  ];
  const p = computeProfiles(rows);
  it('ranks against all heroes', () => {
    expect(p.get('divine_plus|1|0')!.nuker).toBe(100);
    expect(p.get('divine_plus|2|0')!.disabler).toBe(100);
    expect(p.get('divine_plus|3|0')!.carry).toBe(100);
    expect(p.get('divine_plus|3|0')!.nuker).toBe(0);
    expect(p.get('divine_plus|1|0')!.compared).toBe(4);
  });
  it('compares a position row with the all-positions pool', () => {
    expect(p.get('divine_plus|3|1')!.carry).toBeGreaterThan(80);
    expect(p.get('divine_plus|3|1')!.compared).toBe(4);
  });
  it('skips heroes with too few games', () => expect(p.has('divine_plus|4|0')).toBe(false));
  it('leaves the disabler score out without cast data', () => expect(p.get('divine_plus|5|0')!.disabler).toBeNull());
});
