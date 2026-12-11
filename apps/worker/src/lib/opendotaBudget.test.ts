import { describe, expect, it } from 'vitest';
import { leaderboardBudget } from './opendotaBudget.ts';

describe('leaderboardBudget', () => {
  it('defaults to 800 when unset or not a number', () => {
    expect(leaderboardBudget({})).toBe(800);
    expect(leaderboardBudget({ OPENDOTA_DAILY_BUDGET: '' })).toBe(800);
    expect(leaderboardBudget({ OPENDOTA_DAILY_BUDGET: 'lots' })).toBe(800);
  });
  it('accepts 0 (lookups off)', () => {
    expect(leaderboardBudget({ OPENDOTA_DAILY_BUDGET: '0' })).toBe(0);
  });
  it('reads other values', () => {
    expect(leaderboardBudget({ OPENDOTA_DAILY_BUDGET: '300' })).toBe(300);
  });
});
