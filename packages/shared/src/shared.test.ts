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
