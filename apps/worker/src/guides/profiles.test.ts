import { describe, expect, it } from 'vitest';
import { computeProfiles, profileStats, type ProfileRow } from './profiles.ts';

const row = (heroId: number, over: Partial<ProfileRow> = {}): ProfileRow => ({
  grp: 'divine_plus', heroId, position: 4, games: 100, minutes: 4000, kills: 300, deaths: 600, assists: 1200,
  heroDamage: 2_000_000, towerDamage: 100_000, abilityDamage: 1_000_000, spellBurst: 200_000,
  stunS: 800, shortStunS: 0, disableS: 0, slowS: 400, ...over,
});

describe('profileStats', () => {
  it('normalizes per 10 minutes and weights disables', () => {
    const s = profileStats(row(1, { shortStunS: 400, disableS: 100 }));
    expect(s.abilityDamagePer10).toBe(2500);
    expect(s.stunSPer10).toBe(2);
    // (400 long × 1 + 400 short × 0.5 + 100 × 0.8 + 400 × 0.2) × 10 / 4000
    expect(s.weightedDisableSPer10).toBeCloseTo(1.9);
    expect(s.kda).toBe(1.5);
    expect(s.spellBurst).toBe(2000);
  });
});

describe('computeProfiles', () => {
  const rows = [
    row(1, { abilityDamage: 3_000_000, spellBurst: 400_000 }), // nuker
    row(2, { stunS: 3000 }), // disabler
    row(3, { kills: 900, deaths: 300, heroDamage: 4_000_000, towerDamage: 600_000, abilityDamage: 200_000, spellBurst: 20_000, stunS: 100 }), // carry
    row(4, { games: 10, stunS: 9999 }), // too few games: not scored, not compared
    row(5, { position: 1 }), // other position: compared separately
  ];
  const p = computeProfiles(rows);
  it('ranks within the position', () => {
    expect(p.get('divine_plus|1|4')!.nuker).toBe(100);
    expect(p.get('divine_plus|2|4')!.disabler).toBe(100);
    expect(p.get('divine_plus|3|4')!.carry).toBe(100);
    expect(p.get('divine_plus|3|4')!.nuker).toBe(0);
    expect(p.get('divine_plus|1|4')!.compared).toBe(3);
  });
  it('skips heroes with too few games', () => expect(p.has('divine_plus|4|4')).toBe(false));
  it('gives a lone hero the middle', () => expect(p.get('divine_plus|5|1')!.nuker).toBe(50));
});
