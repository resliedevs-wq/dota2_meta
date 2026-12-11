/** A hero counts as playing a role when more than this share of its games are in it, or it is its most-played role. */
export const ROLE_MIN_SHARE = 0.35;

/** Role group of a position (1–5): the two supports count as one role. */
const roleGroup = (position: number) => (position >= 4 ? 4 : position);

/**
 * Whether a hero qualifies for `position` (1–5), given its games per position (index 1–5; other
 * indices ignored). Positions 4 and 5 are pooled into one support role for both tests: more than
 * ROLE_MIN_SHARE of the hero's games, or its most-played role (ties count for each).
 */
export function playsRole(gamesByPosition: ArrayLike<number>, position: number): boolean {
  const byGroup = new Map<number, number>();
  let total = 0;
  for (let p = 1; p <= 5; p++) {
    const n = gamesByPosition[p] ?? 0;
    byGroup.set(roleGroup(p), (byGroup.get(roleGroup(p)) ?? 0) + n);
    total += n;
  }
  const mine = byGroup.get(roleGroup(position)) ?? 0;
  if (total <= 0 || mine <= 0) return false;
  return mine / total > ROLE_MIN_SHARE || mine >= Math.max(...byGroup.values());
}
