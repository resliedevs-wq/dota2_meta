/**
 * Rank groups used across the site.
 *
 * Rank tier encoding (Valve / STRATZ `actualRank`): tens = medal, ones = stars.
 * 1x Herald … 7x Divine, 80 = Immortal. Divine 1 = 71.
 *
 * The "top" group (option (a), chosen after the Phase 0 spike): a match counts when at least
 * 5 of its 10 players are known to be inside the EU leaderboard top 1000. The user's original
 * stricter rules are kept as labels so we can report how often they occur.
 */
export const DIVINE_MIN_RANK_TIER = 71;
export const IMMORTAL_RANK_TIER = 80;

export const TOP_GROUP = { maxLeaderboardRank: 1000, minPlayers: 5 } as const;
export const STRICT_TOP500 = { maxLeaderboardRank: 500, minPlayers: 8 } as const;
export const STRICT_TOP1000 = { maxLeaderboardRank: 1000, minPlayers: 10 } as const;

export type RankGroup = 'divine_plus' | 'top1000';
export const RANK_GROUPS: { id: RankGroup; label: string; description: string }[] = [
  { id: 'divine_plus', label: 'Divine+', description: 'Match average rank Divine 1 or higher' },
  { id: 'top1000', label: 'Top 1000', description: 'At least 5 of 10 players in the EU leaderboard top 1000' },
];
/**
 * Groups the site shows and builds guides for. Top 1000 is hidden: too few players' EU leaderboard
 * ranks are known (OpenDota rarely has them), so almost no match qualifies. Still aggregated.
 */
export const SHOWN_RANK_GROUPS = RANK_GROUPS.filter((g) => g.id !== 'top1000');

export interface MatchRankInfo {
  /** Match rank tier, e.g. 75 = Divine 5, 80 = Immortal. Null when unknown. */
  rankTier: number | null;
  /** EU leaderboard rank per player (null = not on leaderboard or unknown). */
  leaderboardRanks: (number | null)[];
}

export interface MatchRankFlags {
  divinePlus: boolean;
  top1000: boolean;
  strictTop500: boolean;
  strictTop1000: boolean;
  /** How many players are known to be in the top 1000 (stored so the rule can be re-tuned later). */
  top1000Players: number;
}

function countWithin(ranks: (number | null)[], max: number): number {
  return ranks.filter((r) => r != null && r > 0 && r <= max).length;
}

export function classifyMatch({ rankTier, leaderboardRanks }: MatchRankInfo): MatchRankFlags {
  const top1000Players = countWithin(leaderboardRanks, 1000);
  return {
    divinePlus: rankTier != null && rankTier >= DIVINE_MIN_RANK_TIER,
    top1000: countWithin(leaderboardRanks, TOP_GROUP.maxLeaderboardRank) >= TOP_GROUP.minPlayers,
    strictTop500: countWithin(leaderboardRanks, STRICT_TOP500.maxLeaderboardRank) >= STRICT_TOP500.minPlayers,
    strictTop1000: countWithin(leaderboardRanks, STRICT_TOP1000.maxLeaderboardRank) >= STRICT_TOP1000.minPlayers,
    top1000Players,
  };
}
