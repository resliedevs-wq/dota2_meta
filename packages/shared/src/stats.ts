/** Small statistics helpers shared by the guide builder and the website. */

const clampP = (p: number) => Math.min(0.999, Math.max(0.001, p));
export const logit = (p: number) => Math.log(clampP(p) / (1 - clampP(p)));
export const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

/**
 * Pulls a small-sample rate toward a prior: (successes + k·prior) / (n + k).
 * With few games the result stays near the prior; with many it approaches the observed rate.
 */
export const shrink = (successes: number, n: number, prior: number, k: number) => (successes + k * prior) / (n + k);

/** Lower bound of the Wilson 95% interval: a conservative win rate for ranking. */
export function wilsonLower(successes: number, n: number, z = 1.96): number {
  if (n === 0) return 0;
  const p = successes / n;
  const z2 = z * z;
  return (p + z2 / (2 * n) - z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / (1 + z2 / n);
}

/**
 * Expected win rate when heroes A and B appear together (ally) or against each other (enemy),
 * if they didn't interact at all — the log-odds of each hero's own win rate added.
 */
export function expectedPairWinRate(wrA: number, wrB: number, relation: 'ally' | 'enemy'): number {
  return relation === 'ally' ? sigmoid(logit(wrA) + logit(wrB)) : sigmoid(logit(wrA) - logit(wrB));
}

/** Pseudo-games of "no interaction" used when scoring hero pairs (synergy / counter). */
export const PAIR_PRIOR_GAMES = 30;

/** Pair advantage: shrunk pair win rate minus the no-interaction expectation (−0.5…+0.5). */
export function pairAdvantage(wins: number, games: number, expected: number): number {
  return shrink(wins, games, expected, PAIR_PRIOR_GAMES) - expected;
}

/** Standard normal CDF (Abramowitz–Stegun 7.1.26, |error| < 1.5e-7). */
export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/** Two-sided two-proportion z-test (pooled). diff = x1/n1 − x2/n2. */
export function twoProportionTest(x1: number, n1: number, x2: number, n2: number): { diff: number; z: number; p: number } {
  const p1 = x1 / n1;
  const p2 = x2 / n2;
  const pool = (x1 + x2) / (n1 + n2);
  const se = Math.sqrt(pool * (1 - pool) * (1 / n1 + 1 / n2));
  const z = se > 0 ? (p1 - p2) / se : 0;
  return { diff: p1 - p2, z, p: 2 * (1 - normalCdf(Math.abs(z))) };
}

/**
 * Benjamini–Hochberg: which of many tests stay significant at false-discovery rate `q`
 * (guards against "significant" findings that are just luck among hundreds of comparisons).
 */
export function benjaminiHochberg(pValues: number[], q = 0.05): boolean[] {
  const order = pValues.map((p, i) => [p, i] as const).sort((a, b) => a[0] - b[0]);
  let cutoff = -1;
  order.forEach(([p], rank) => { if (p <= ((rank + 1) / order.length) * q) cutoff = rank; });
  const out = new Array<boolean>(pValues.length).fill(false);
  for (let r = 0; r <= cutoff; r++) out[order[r]![1]] = true;
  return out;
}

/** ln Γ(x) (Lanczos approximation, |rel. error| < 1e-13 for x > 0). */
function lnGamma(x: number): number {
  const g = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x);
  x -= 1;
  let a = 0.99999999999980993;
  const t = x + 7.5;
  for (let i = 0; i < 8; i++) a += g[i]! / (x + i + 1);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}
const lnChoose = (n: number, k: number) => lnGamma(n + 1) - lnGamma(k + 1) - lnGamma(n - k + 1);

/**
 * Two-sided Fisher's exact test for x1/n1 vs x2/n2 — valid for small samples, where the z-test
 * overstates significance. Sums the probabilities of all tables no more likely than the observed one.
 */
export function fisherExact(x1: number, n1: number, x2: number, n2: number): { diff: number; p: number } {
  const k = x1 + x2;
  const n = n1 + n2;
  const lnDenom = lnChoose(n, k);
  const prob = (a: number) => Math.exp(lnChoose(n1, a) + lnChoose(n2, k - a) - lnDenom);
  const observed = prob(x1);
  let p = 0;
  for (let a = Math.max(0, k - n2); a <= Math.min(n1, k); a++) {
    const q = prob(a);
    if (q <= observed * (1 + 1e-7)) p += q;
  }
  return { diff: x1 / n1 - x2 / n2, p: Math.min(1, p) };
}
