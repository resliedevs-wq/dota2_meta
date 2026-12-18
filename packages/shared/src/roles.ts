/**
 * A hero counts as playing a role when more than ROLE_MIN_SHARE of its games are in it, when it is its
 * most-played role, or when its games there reach ROLE_MIN_MATCH_SHARE of all matches and at least
 * ROLE_MIN_SHARE_COMMON of its games (a common pick in the role, even for a hero spread over several
 * roles; the second bound keeps very popular heroes out of roles they rarely play).
 */
export const ROLE_MIN_SHARE = 0.25;
export const ROLE_MIN_MATCH_SHARE = 0.01;
export const ROLE_MIN_SHARE_COMMON = 0.15;

/** Role group of a position (1–5): the two supports count as one role. */
const roleGroup = (position: number) => (position >= 4 ? 4 : position);

/**
 * Whether a hero qualifies for `position` (1–5), given its games per position (index 1–5; other
 * indices ignored) and the number of matches. Positions 4 and 5 are pooled into one support role for
 * every test: more than ROLE_MIN_SHARE of the hero's games, its most-played role (ties count for each),
 * or at least ROLE_MIN_MATCH_SHARE × matches games in the role that are also ROLE_MIN_SHARE_COMMON of its games.
 */
export function playsRole(gamesByPosition: ArrayLike<number>, position: number, matches: number): boolean {
  const byGroup = new Map<number, number>();
  let total = 0;
  for (let p = 1; p <= 5; p++) {
    const n = gamesByPosition[p] ?? 0;
    byGroup.set(roleGroup(p), (byGroup.get(roleGroup(p)) ?? 0) + n);
    total += n;
  }
  const mine = byGroup.get(roleGroup(position)) ?? 0;
  if (total <= 0 || mine <= 0) return false;
  return mine / total > ROLE_MIN_SHARE || mine >= Math.max(...byGroup.values()) || (matches > 0 && mine >= ROLE_MIN_MATCH_SHARE * matches && mine / total >= ROLE_MIN_SHARE_COMMON);
}
