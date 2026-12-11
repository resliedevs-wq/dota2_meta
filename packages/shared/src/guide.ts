/** Shape of `guides.data` — produced by the worker's guide builder, rendered by the website. */
import type { GuideProfile } from './profile.ts';
import type { RankGroup } from './rankGroups.ts';

export const GUIDE_VERSION = 1;

export interface GuideItem {
  itemId: number;
  games: number;
  /** Share of this hero's parsed games where the item was first bought in this slot. */
  share: number;
  winRate: number;
  /** Win rate minus the hero's win rate in games that lasted at least this long. */
  winRateDelta: number;
  medianTimeS: number;
}

export interface GuideStartSet { items: number[]; games: number; share: number; winRate: number }
export interface GuideSkillBuild { build: number[]; games: number; share: number; winRate: number }
export interface GuidePair { heroId: number; games: number; winRate: number; expected: number; score: number }
export interface GuideLaneOpponent { heroId: number; games: number; laneScore: number }

export interface GuideData {
  version: typeof GUIDE_VERSION;
  patch: string;
  grp: RankGroup;
  heroId: number;
  position: number;
  games: number;
  parsedGames: number;
  winRate: number;
  /** Position 0: share of matches with this hero. Positions 1–5: share of the hero's games at that position. */
  pickRate: number;
  banRate: number | null;
  startingItems: GuideStartSet[];
  items: {
    early: GuideItem[]; mid: GuideItem[]; late: GuideItem[];
    /** Rarer items past the per-slot lists (1%+ of games), any slot: candidates for situational picks. */
    rare?: GuideItem[];
  };
  /** Games where the player ended holding a Gem of True Sight (bought or picked up); null when none. */
  gem?: { games: number; share: number; winRate: number } | null;
  skills: {
    /** The most common order of the first 10 skill points. */
    top: GuideSkillBuild | null;
    /**
     * `top` continued past point 10: at each further point, the most common next pick among games that
     * followed the order so far. games/share: games that followed all of it (share of those that got that
     * many points). Missing in guides built before it existed.
     */
    path?: GuideSkillBuild | null;
    alternatives: GuideSkillBuild[];
    /** Basic abilities ordered by points at hero level 12 (first = maxed first). */
    maxOrder: { abilityId: number; avgPointsAt12: number }[];
    talents: { tier: number; options: { abilityId: number; games: number; pickRate: number; winRate: number }[] }[];
  };
  allies: { best: GuidePair[]; worst: GuidePair[] };
  enemies: { best: GuidePair[]; worst: GuidePair[] };
  lane: { games: number; laneScore: number; drawRate: number; easiest: GuideLaneOpponent[]; hardest: GuideLaneOpponent[] } | null;
  /** Nuker / disabler / carry scores; null until the hero has enough games with combat stats. */
  profile?: GuideProfile | null;
}

/**
 * Minimum games before a guide is built. `lowSampleFloor`/`lowSample` bound the adaptive
 * "few games" threshold (see lowSampleThreshold).
 */
export const GUIDE_THRESHOLDS: Record<RankGroup, { minGames: number; lowSampleFloor: number; lowSample: number; minPairGames: number; minLaneGames: number }> = {
  divine_plus: { minGames: 50, lowSampleFloor: 100, lowSample: 200, minPairGames: 15, minLaneGames: 5 },
  top1000: { minGames: 20, lowSampleFloor: 50, lowSample: 100, minPairGames: 8, minLaneGames: 3 },
};

/**
 * Games below which a hero counts as "few games": half the average hero's game count in the group
 * (10 heroes per match over ~127 heroes), clamped to [lowSampleFloor, lowSample]. It starts low while
 * a patch has little data and tightens to the full threshold (±7 win-rate points at 200 games) as it fills.
 */
export function lowSampleThreshold(grp: RankGroup, groupMatches: number): number {
  const th = GUIDE_THRESHOLDS[grp];
  const half = Math.round((groupMatches * 10) / 127 / 2);
  return Math.min(th.lowSample, Math.max(th.lowSampleFloor, half));
}
