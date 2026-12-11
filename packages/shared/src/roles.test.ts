import { describe, expect, it } from 'vitest';
import { playsRole } from './roles.ts';

// Index = position (0 unused).
const g = (p1: number, p2: number, p3: number, p4: number, p5: number) => [0, p1, p2, p3, p4, p5];

describe('playsRole', () => {
  it('qualifies a role above 35% of games', () => {
    expect(playsRole(g(40, 0, 30, 15, 15), 1)).toBe(true);
    expect(playsRole(g(40, 0, 30, 15, 15), 3)).toBe(false); // 30%, not the top role
  });
  it('qualifies the most-played role even below 35%', () => {
    expect(playsRole(g(30, 25, 25, 10, 10), 1)).toBe(true);
    expect(playsRole(g(30, 25, 25, 10, 10), 2)).toBe(false);
  });
  it('pools the two supports', () => {
    // 20% + 20% = 40% support: both support positions qualify, though neither alone would.
    expect(playsRole(g(30, 0, 30, 20, 20), 4)).toBe(true);
    expect(playsRole(g(30, 0, 30, 20, 20), 5)).toBe(true);
    // Pooled support is the top role (34%) but under 35%.
    expect(playsRole(g(33, 0, 33, 17, 17), 5)).toBe(true);
    expect(playsRole(g(33, 0, 33, 17, 17), 3)).toBe(false);
  });
  it('counts ties for the top role', () => {
    expect(playsRole(g(25, 25, 25, 15, 10), 2)).toBe(true);
  });
  it('never qualifies a role without games', () => {
    expect(playsRole(g(0, 0, 0, 0, 0), 1)).toBe(false);
    expect(playsRole(g(100, 0, 0, 0, 0), 4)).toBe(false);
  });
});
