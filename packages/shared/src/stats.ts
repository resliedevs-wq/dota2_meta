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
