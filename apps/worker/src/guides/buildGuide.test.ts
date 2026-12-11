import { describe, expect, it } from 'vitest';
import { buildGuide, type GuideInput } from './buildGuide.ts';

const hero = { games: 200, wins: 100, parsedGames: 180, laneGames: 150, laneWins: 60, laneDraws: 30, bans: 40 };

function input(over: Partial<GuideInput> = {}): GuideInput {
  return {
    patch: '7.42', grp: 'divine_plus', heroId: 1, position: 0, hero, heroAll: hero, groupMatches: 2000,
    durations: [{ bucket: 4, games: 100, wins: 60 }, { bucket: 8, games: 100, wins: 40 }],
    items: [
      { slot: 'early', itemId: 10, games: 150, wins: 80, medianTimeS: 400 },
      { slot: 'mid', itemId: 10, games: 20, wins: 10, medianTimeS: 1000 }, // same item, less common slot → dropped
      { slot: 'mid', itemId: 11, games: 90, wins: 50, medianTimeS: 1500 },
      { slot: 'late', itemId: 12, games: 2, wins: 2, medianTimeS: 2500 }, // below minimum games
    ],
    startSets: [{ items: [1, 2], games: 120, wins: 60 }, { items: [3], games: 30, wins: 20 }, { items: [4], games: 5, wins: 1 }],
    builds: [{ build: [1, 2, 1, 3], games: 80, wins: 44 }, { build: [2, 1, 1, 3], games: 40, wins: 18 }],
    abilityPoints: [{ abilityId: 2, avgPointsAt12: 1.2 }, { abilityId: 1, avgPointsAt12: 3.9 }, { abilityId: 9, avgPointsAt12: 0.05 }],
    talents: [{ abilityId: 100, games: 150, wins: 80 }, { abilityId: 101, games: 50, wins: 20 }],
    talentTiers: [{ abilityId: 100, tier: 1 }, { abilityId: 101, tier: 1 }, { abilityId: 102, tier: 2 }],
    pairs: [
      { otherHeroId: 2, relation: 'ally', games: 100, wins: 70 },
      { otherHeroId: 3, relation: 'ally', games: 100, wins: 30 },
      { otherHeroId: 4, relation: 'ally', games: 5, wins: 5 }, // too few games
      { otherHeroId: 2, relation: 'enemy', games: 100, wins: 35 },
    ],
    heroWinRates: new Map([[1, 0.5], [2, 0.5], [3, 0.5], [4, 0.5]]),
    lane: [{ oppHeroId: 2, games: 40, laneWins: 30, laneDraws: 5 }, { oppHeroId: 3, games: 40, laneWins: 5, laneDraws: 5 }],
    ...over,
  };
}

describe('buildGuide', () => {
  const g = buildGuide(input());

  it('computes rates', () => {
    expect(g.winRate).toBe(0.5);
    expect(g.pickRate).toBe(0.1);
    expect(g.banRate).toBe(0.02);
  });

  it('shows each item once, in its most common slot, ranked by popularity', () => {
    expect(g.items.early.map((i) => i.itemId)).toEqual([10]);
    expect(g.items.mid.map((i) => i.itemId)).toEqual([11]);
    expect(g.items.late).toEqual([]);
    expect(g.items.early[0]!.share).toBeCloseTo(150 / 180);
  });

  it('keeps rarer items past the per-slot cap (1%+ of games) for situational picks', () => {
    const late = Array.from({ length: 7 }, (_, i) => ({ slot: 'late' as const, itemId: 20 + i, games: 30 - i, wins: 15, medianTimeS: 2400 }));
    const r = buildGuide(input({ items: [...input().items, ...late, { slot: 'late', itemId: 133, games: 3, wins: 2, medianTimeS: 2700 }] }));
    expect(r.items.late.map((i) => i.itemId)).toEqual([20, 21, 22, 23, 24, 25]);
    expect(r.items.rare?.map((i) => i.itemId)).toEqual([26, 133]); // 12 (2 games) stays out
  });

  it('compares item win rate with games of similar length', () => {
    // Item 11 bought at 25:00 → baseline uses only games of 25+ min (bucket 8: 40% win rate).
    expect(g.items.mid[0]!.winRateDelta).toBeGreaterThan(0.1);
  });

  it('skills: top build, alternatives, max order, talents', () => {
    expect(g.skills.top?.build).toEqual([1, 2, 1, 3]);
    expect(g.skills.alternatives).toHaveLength(1);
    expect(g.skills.maxOrder.map((a) => a.abilityId)).toEqual([1, 2]);
    expect(g.skills.talents[0]!.options.map((o) => o.pickRate)).toEqual([0.75, 0.25]);
    expect(g.skills.talents[1]!.options[0]!.games).toBe(0);
  });

  it('ranks allies and enemies against what their win rates predict', () => {
    expect(g.allies.best.map((p) => p.heroId)).toEqual([2]);
    expect(g.allies.worst.map((p) => p.heroId)).toEqual([3]);
    expect(g.enemies.worst.map((p) => p.heroId)).toEqual([2]);
  });

  it('lane: easiest and hardest opponents', () => {
    expect(g.lane?.laneScore).toBeCloseTo(0.5);
    expect(g.lane?.easiest.map((o) => o.heroId)).toEqual([2]);
    expect(g.lane?.hardest.map((o) => o.heroId)).toEqual([3]);
  });

  it('position guides report the share of the hero played there', () => {
    const p = buildGuide(input({ position: 1, hero: { ...hero, games: 50 } }));
    expect(p.pickRate).toBe(0.25);
    expect(p.banRate).toBeNull();
  });
});

describe('skill path', () => {
  it('continues the top build', () => {
    const g = buildGuide(input({ skillPath: { build: [1, 2, 1, 3, 1, 1], games: 30, wins: 18, eligible: 60 } }));
    expect(g.skills.path).toEqual({ build: [1, 2, 1, 3, 1, 1], games: 30, share: 0.5, winRate: 0.6 });
  });
  it('is dropped when it does not start with the top build', () => {
    expect(buildGuide(input({ skillPath: { build: [2, 1, 1, 3, 1], games: 30, wins: 18, eligible: 60 } })).skills.path).toBeNull();
  });
});
