import { describe, expect, it } from 'vitest';
import { playsRole } from './roles.ts';

// Index = position (0 unused).
const g = (p1: number, p2: number, p3: number, p4: number, p5: number) => [0, p1, p2, p3, p4, p5];
// Enough matches that the 1% rule stays out of the way (1% = 1,000 games).
const M = 100_000;

describe('playsRole', () => {
  it('qualifies a role above 25% of games', () => {
    expect(playsRole(g(40, 0, 30, 15, 15), 3, M)).toBe(true);
    expect(playsRole(g(50, 0, 20, 15, 15), 3, M)).toBe(false); // 20%, not the top role
  });
  it('qualifies the most-played role at exactly 25% (four roles: the top one never has less)', () => {
    expect(playsRole(g(25, 25, 25, 13, 12), 1, M)).toBe(true);
    expect(playsRole(g(26, 25, 25, 12, 12), 2, M)).toBe(false);
  });
  it('qualifies a role with games in at least 1% of matches when it is at least 15% of the hero\'s games', () => {
    expect(playsRole(g(8000, 0, 2000, 0, 0), 3, M)).toBe(true); // 20%, 2,000 games ≥ 1,000
    expect(playsRole(g(800, 0, 200, 0, 0), 3, M)).toBe(false); // 20%, 200 games
    expect(playsRole(g(9000, 0, 1000, 0, 0), 3, M)).toBe(false); // 1,000 games but 10%
  });
  it('pools the two supports', () => {
    // 14% + 14% = 28% support: both support positions qualify, though neither alone would.
    expect(playsRole(g(36, 0, 36, 14, 14), 4, M)).toBe(true);
    expect(playsRole(g(36, 0, 36, 14, 14), 5, M)).toBe(true);
  });
  it('counts ties for the top role', () => {
    expect(playsRole(g(25, 25, 25, 15, 10), 2, M)).toBe(true);
  });
  it('never qualifies a role without games', () => {
    expect(playsRole(g(0, 0, 0, 0, 0), 1, M)).toBe(false);
    expect(playsRole(g(100, 0, 0, 0, 0), 4, M)).toBe(false);
  });
});
