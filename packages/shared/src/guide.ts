/** Shape of `guides.data` — produced by the worker's guide builder, rendered by the website. */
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
  items: { early: GuideItem[]; mid: GuideItem[]; late: GuideItem[] };
  skills: {
    top: GuideSkillBuild | null;
    alternatives: GuideSkillBuild[];
    /** Basic abilities ordered by points at hero level 12 (first = maxed first). */
    maxOrder: { abilityId: number; avgPointsAt12: number }[];
    talents: { tier: number; options: { abilityId: number; games: number; pickRate: number; winRate: number }[] }[];
  };
  allies: { best: GuidePair[]; worst: GuidePair[] };
  enemies: { best: GuidePair[]; worst: GuidePair[] };
  lane: { games: number; laneScore: number; drawRate: number; easiest: GuideLaneOpponent[]; hardest: GuideLaneOpponent[] } | null;
}

/** Minimum games before a guide is built, and below which it is flagged as a small sample. */
export const GUIDE_THRESHOLDS: Record<RankGroup, { minGames: number; lowSample: number; minPairGames: number; minLaneGames: number }> = {
  divine_plus: { minGames: 50, lowSample: 200, minPairGames: 15, minLaneGames: 5 },
  top1000: { minGames: 20, lowSample: 100, minPairGames: 8, minLaneGames: 3 },
};
