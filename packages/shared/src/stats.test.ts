import { describe, expect, it } from 'vitest';
import { benjaminiHochberg, fisherExact, normalCdf, twoProportionTest } from './stats.ts';

describe('significance helpers', () => {
  it('normalCdf matches known values', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 6);
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 3);
    expect(normalCdf(-2.576)).toBeCloseTo(0.005, 3);
  });

  it('two-proportion test: 60/100 vs 40/100 is significant, 52/100 vs 48/100 is not', () => {
    const a = twoProportionTest(60, 100, 40, 100);
    expect(a.diff).toBeCloseTo(0.2);
    expect(a.z).toBeCloseTo(2.83, 1);
    expect(a.p).toBeLessThan(0.01);
    expect(twoProportionTest(52, 100, 48, 100).p).toBeGreaterThan(0.5);
  });

  it('Benjamini–Hochberg keeps the step-up set', () => {
    // m = 5, q = 0.05: thresholds 0.01, 0.02, 0.03, 0.04, 0.05 → the largest p under its threshold is 0.03 (rank 3).
    expect(benjaminiHochberg([0.03, 0.001, 0.2, 0.025, 0.9])).toEqual([true, true, false, true, false]);
    expect(benjaminiHochberg([0.5, 0.6])).toEqual([false, false]);
  });

  it('Fisher exact test matches reference values', () => {
    // R: fisher.test(matrix(c(3,1,1,3),2))$p.value = 0.4857
    expect(fisherExact(3, 4, 1, 4).p).toBeCloseTo(0.4857, 3);
    // R: fisher.test(matrix(c(8,2,1,9),2))$p.value = 0.005477
    expect(fisherExact(8, 10, 1, 10).p).toBeCloseTo(0.005477, 4);
    // 1/1 vs 0/400 is exactly p = 1/401 — which is why a hero also needs enough games from several players.
    expect(fisherExact(1, 1, 0, 400).p).toBeCloseTo(1 / 401, 4);
    expect(fisherExact(1, 1, 200, 400).p).toBeCloseTo(1, 6);
  });
});
