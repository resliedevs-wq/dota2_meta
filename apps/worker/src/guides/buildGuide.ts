import {
  GUIDE_THRESHOLDS, GUIDE_VERSION, expectedPairWinRate, pairAdvantage, shrink,
  type GuideData, type GuideItem, type GuidePair, type GuideLaneOpponent, type RankGroup,
} from '@dm/shared';

type Slot = 'early' | 'mid' | 'late';

export interface HeroRow { games: number; wins: number; parsedGames: number; laneGames: number; laneWins: number; laneDraws: number; bans: number }

export interface GuideInput {
  patch: string;
  grp: RankGroup;
  heroId: number;
  position: number;
  hero: HeroRow;
  /** The hero's all-positions row (pick rate, pairs). */
  heroAll: HeroRow;
  groupMatches: number;
  durations: { bucket: number; games: number; wins: number }[];
  items: { slot: Slot; itemId: number; games: number; wins: number; medianTimeS: number }[];
  /** Games in which the player ended holding a Gem of True Sight. */
  gemHeld?: { games: number; wins: number } | null;
  startSets: { items: number[]; games: number; wins: number }[];
  builds: { build: number[]; games: number; wins: number }[];
  /** The top build continued past point 10 (aggHeroSkillPath); must start with the top build. */
  skillPath?: { build: number[]; games: number; wins: number; eligible: number } | null;
  abilityPoints: { abilityId: number; avgPointsAt12: number }[];
  talents: { abilityId: number; games: number; wins: number }[];
  talentTiers: { abilityId: number; tier: number }[];
  pairs: { otherHeroId: number; relation: 'ally' | 'enemy'; games: number; wins: number }[];
  /** All-positions win rate of every hero in this patch/group. */
  heroWinRates: Map<number, number>;
  lane: { oppHeroId: number; games: number; laneWins: number; laneDraws: number }[];
}

const ITEMS_PER_SLOT = 6;
const ITEM_MIN_SHARE = 0.03;
/** Rarer items (e.g. Divine Rapier) kept for situational picks: at least this share of games. */
const RARE_ITEM_MIN_SHARE = 0.01;
const RARE_ITEMS = 20;
const ITEM_PRIOR_GAMES = 20;
const LANE_PRIOR_GAMES = 10;
const TOP_N = 5;
const LANE_TOP_N = 3;

const rate = (a: number, b: number) => (b > 0 ? a / b : 0);
const cmpArr = (a: number[], b: number[]) => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return a.length - b.length;
};

export function buildGuide(input: GuideInput): GuideData {
  const t = GUIDE_THRESHOLDS[input.grp];
  const heroWr = rate(input.hero.wins, input.hero.games);
  const heroAllWr = rate(input.heroAll.wins, input.heroAll.games);

  return {
    version: GUIDE_VERSION,
    patch: input.patch,
    grp: input.grp,
    heroId: input.heroId,
    position: input.position,
    games: input.hero.games,
    parsedGames: input.hero.parsedGames,
    winRate: heroWr,
    pickRate: input.position === 0 ? rate(input.hero.games, input.groupMatches) : rate(input.hero.games, input.heroAll.games),
    banRate: input.position === 0 ? rate(input.heroAll.bans, input.groupMatches) : null,
    startingItems: input.startSets
      .toSorted((a, b) => b.games - a.games).slice(0, 2)
      .map((s) => ({ items: s.items, games: s.games, share: rate(s.games, input.hero.parsedGames), winRate: rate(s.wins, s.games) })),
    items: pickItems(input, heroWr),
    gem: input.gemHeld ? { games: input.gemHeld.games, share: rate(input.gemHeld.games, input.hero.games), winRate: rate(input.gemHeld.wins, input.gemHeld.games) } : null,
    skills: {
      top: topBuilds(input)[0] ?? null,
      path: skillPath(input),
      alternatives: topBuilds(input).slice(1, 3),
      maxOrder: input.abilityPoints.filter((a) => a.avgPointsAt12 >= 0.2).toSorted((a, b) => b.avgPointsAt12 - a.avgPointsAt12),
      talents: talents(input),
    },
    allies: pairs(input, 'ally', heroAllWr, t.minPairGames),
    enemies: pairs(input, 'enemy', heroAllWr, t.minPairGames),
    lane: lane(input, t.minLaneGames),
  };
}

/** Hero win rate in games that lasted at least `seconds` (an item bought at 25 min needs a 25+ min game). */
function baselineWinRate(input: GuideInput, seconds: number, fallback: number): number {
  const minBucket = Math.floor(seconds / 300);
  let games = 0;
  let wins = 0;
  for (const d of input.durations) if (d.bucket >= minBucket) { games += d.games; wins += d.wins; }
  return games >= 20 ? wins / games : fallback;
}

function pickItems(input: GuideInput, heroWr: number): GuideData['items'] {
  const minGames = Math.max(3, Math.ceil(ITEM_MIN_SHARE * input.hero.parsedGames));
  // An item is shown once, in the slot where it is most often bought.
  const bestSlot = new Map<number, Slot>();
  const gamesBySlot = new Map<string, number>();
  for (const r of input.items) {
    gamesBySlot.set(`${r.itemId}|${r.slot}`, r.games);
    const cur = bestSlot.get(r.itemId);
    if (!cur || r.games > (gamesBySlot.get(`${r.itemId}|${cur}`) ?? 0)) bestSlot.set(r.itemId, r.slot);
  }
  const toItem = (r: GuideInput['items'][number]): GuideItem => {
    const baseline = baselineWinRate(input, r.medianTimeS, heroWr);
    const wr = shrink(r.wins, r.games, baseline, ITEM_PRIOR_GAMES);
    return {
      itemId: r.itemId, games: r.games, share: rate(r.games, input.hero.parsedGames),
      winRate: rate(r.wins, r.games), winRateDelta: wr - baseline, medianTimeS: r.medianTimeS,
    };
  };
  const inBestSlot = input.items.filter((r) => bestSlot.get(r.itemId) === r.slot).toSorted((a, b) => b.games - a.games);
  const out: GuideData['items'] = { early: [], mid: [], late: [] };
  for (const slot of ['early', 'mid', 'late'] as const) {
    out[slot] = inBestSlot.filter((r) => r.slot === slot && r.games >= minGames).slice(0, ITEMS_PER_SLOT).map(toItem);
  }
  const listed = new Set([...out.early, ...out.mid, ...out.late].map((i) => i.itemId));
  const rareMin = Math.max(3, Math.ceil(RARE_ITEM_MIN_SHARE * input.hero.parsedGames));
  out.rare = inBestSlot.filter((r) => !listed.has(r.itemId) && r.games >= rareMin).slice(0, RARE_ITEMS).map(toItem);
  return out;
}

function topBuilds(input: GuideInput) {
  // Ties broken by the build itself, as the aggregate's skill path does.
  return input.builds.toSorted((a, b) => b.games - a.games || cmpArr(a.build, b.build)).slice(0, 3)
    .map((b) => ({ build: b.build, games: b.games, share: rate(b.games, input.hero.games), winRate: rate(b.wins, b.games) }));
}

function skillPath(input: GuideInput): GuideData['skills']['path'] {
  const top = topBuilds(input)[0];
  const p = input.skillPath;
  // Only as a continuation of the shown top build (a tie for the top could pick a different one).
  if (!top || !p || p.build.length <= top.build.length || top.build.some((id, i) => p.build[i] !== id)) return null;
  return { build: p.build, games: p.games, share: rate(p.games, p.eligible), winRate: rate(p.wins, p.games) };
}

function talents(input: GuideInput): GuideData['skills']['talents'] {
  const byId = new Map(input.talents.map((t) => [t.abilityId, t]));
  return [1, 2, 3, 4].map((tier) => {
    const opts = input.talentTiers.filter((t) => t.tier === tier).map((t) => ({ abilityId: t.abilityId, games: byId.get(t.abilityId)?.games ?? 0, wins: byId.get(t.abilityId)?.wins ?? 0 }));
    const total = opts.reduce((s, o) => s + o.games, 0);
    return { tier, options: opts.map((o) => ({ abilityId: o.abilityId, games: o.games, pickRate: rate(o.games, total), winRate: rate(o.wins, o.games) })) };
  }).filter((t) => t.options.length > 0);
}

function pairs(input: GuideInput, relation: 'ally' | 'enemy', heroWr: number, minGames: number) {
  const scored: GuidePair[] = input.pairs
    .filter((p) => p.relation === relation && p.games >= minGames && input.heroWinRates.has(p.otherHeroId))
    .map((p) => {
      const expected = expectedPairWinRate(heroWr, input.heroWinRates.get(p.otherHeroId)!, relation);
      return { heroId: p.otherHeroId, games: p.games, winRate: rate(p.wins, p.games), expected, score: pairAdvantage(p.wins, p.games, expected) };
    });
  return {
    best: scored.filter((p) => p.score > 0).toSorted((a, b) => b.score - a.score).slice(0, TOP_N),
    worst: scored.filter((p) => p.score < 0).toSorted((a, b) => a.score - b.score).slice(0, TOP_N),
  };
}

function lane(input: GuideInput, minGames: number): GuideData['lane'] {
  const h = input.hero;
  if (h.laneGames < minGames) return null;
  const heroScore = (h.laneWins + 0.5 * h.laneDraws) / h.laneGames;
  const opps: GuideLaneOpponent[] = input.lane
    .filter((l) => l.games >= minGames)
    .map((l) => ({ heroId: l.oppHeroId, games: l.games, laneScore: shrink(l.laneWins + 0.5 * l.laneDraws, l.games, heroScore, LANE_PRIOR_GAMES) }));
  return {
    games: h.laneGames,
    laneScore: heroScore,
    drawRate: rate(h.laneDraws, h.laneGames),
    easiest: opps.filter((o) => o.laneScore > heroScore).toSorted((a, b) => b.laneScore - a.laneScore).slice(0, LANE_TOP_N),
    hardest: opps.filter((o) => o.laneScore < heroScore).toSorted((a, b) => a.laneScore - b.laneScore).slice(0, LANE_TOP_N),
  };
}
