import { describe, expect, it } from 'vitest';
import { classifyMatch, itemSlotFor, isEuRegion } from './index.ts';

describe('classifyMatch', () => {
  const ranks = (...r: (number | null)[]) => [...r, ...Array(10 - r.length).fill(null)];

  it('flags Divine+ from rank tier', () => {
    expect(classifyMatch({ rankTier: 71, leaderboardRanks: ranks() }).divinePlus).toBe(true);
    expect(classifyMatch({ rankTier: 65, leaderboardRanks: ranks() }).divinePlus).toBe(false);
    expect(classifyMatch({ rankTier: null, leaderboardRanks: ranks() }).divinePlus).toBe(false);
  });

  it('top1000 needs at least 5 known players inside the top 1000', () => {
    expect(classifyMatch({ rankTier: 80, leaderboardRanks: ranks(10, 200, 999, 1000, 4000) }).top1000).toBe(false);
    const f = classifyMatch({ rankTier: 80, leaderboardRanks: ranks(10, 200, 999, 1000, 1) });
    expect(f.top1000).toBe(true);
    expect(f.top1000Players).toBe(5);
    expect(f.strictTop1000).toBe(false);
  });

  it('strict rules', () => {
    const all = Array.from({ length: 10 }, (_, i) => (i + 1) * 50); // 50..500
    const f = classifyMatch({ rankTier: 80, leaderboardRanks: all });
    expect(f.strictTop500).toBe(true);
    expect(f.strictTop1000).toBe(true);
  });
});

describe('itemSlotFor', () => {
  it('buckets purchase times', () => {
    expect(itemSlotFor(-89)).toBe('opening');
    expect(itemSlotFor(0)).toBe('opening');
    expect(itemSlotFor(1)).toBe('early');
    expect(itemSlotFor(900)).toBe('early');
    expect(itemSlotFor(901)).toBe('mid');
    expect(itemSlotFor(1801)).toBe('late');
  });
});

describe('isEuRegion', () => {
  it('knows EU regions', () => {
    expect(isEuRegion(3)).toBe(true);
    expect(isEuRegion(28)).toBe(true);
    expect(isEuRegion(2)).toBe(false);
    expect(isEuRegion(null)).toBe(false);
  });
});

import { isCoreItem } from './index.ts';
describe('isCoreItem', () => {
  it('keeps finished items and big components only', () => {
    expect(isCoreItem({ name: 'black_king_bar', qual: 'epic', cost: 4050 })).toBe(true);
    expect(isCoreItem({ name: 'power_treads', qual: 'common', cost: 1400 })).toBe(true);
    expect(isCoreItem({ name: 'blink', qual: 'component', cost: 2250 })).toBe(true);
    expect(isCoreItem({ name: 'boots', qual: 'component', cost: 500 })).toBe(false);
    expect(isCoreItem({ name: 'ward_sentry', qual: 'consumable', cost: 50 })).toBe(false);
    expect(isCoreItem({ name: 'recipe_magic_wand', qual: null, cost: 150 })).toBe(false);
    expect(isCoreItem({ name: 'berserkers_sabatons', qual: null, cost: 5950, components: ['phase_boots', 'armlet'] })).toBe(true);
    expect(isCoreItem({ name: 'trinket', qual: null, cost: 0, components: null })).toBe(false);
  });
});

import { expectedPairWinRate, shrink, wilsonLower } from './index.ts';
describe('stats', () => {
  it('expected pair win rate', () => {
    expect(expectedPairWinRate(0.5, 0.5, 'ally')).toBeCloseTo(0.5);
    expect(expectedPairWinRate(0.55, 0.5, 'enemy')).toBeCloseTo(0.55);
    expect(expectedPairWinRate(0.55, 0.55, 'ally')).toBeGreaterThan(0.55);
    expect(expectedPairWinRate(0.55, 0.55, 'enemy')).toBeCloseTo(0.5);
  });
  it('shrink and wilson', () => {
    expect(shrink(10, 10, 0.5, 10)).toBeCloseTo(0.75);
    expect(shrink(0, 0, 0.5, 10)).toBe(0.5);
    expect(wilsonLower(50, 100)).toBeLessThan(0.5);
    expect(wilsonLower(0, 0)).toBe(0);
  });
});

describe('lowSampleThreshold', () => {
  it('starts at the floor with little data and tightens to the cap', async () => {
    const { lowSampleThreshold } = await import('./guide.ts');
    expect(lowSampleThreshold('divine_plus', 0)).toBe(100);
    expect(lowSampleThreshold('divine_plus', 1425)).toBe(100);
    expect(lowSampleThreshold('divine_plus', 3810)).toBe(150);
    expect(lowSampleThreshold('divine_plus', 100_000)).toBe(200);
    expect(lowSampleThreshold('top1000', 10)).toBe(50);
  });
});
