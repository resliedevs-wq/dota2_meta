import 'server-only';
import { aggCohortHero, aggCohortItem, bigNames } from '@dm/db';
import { benjaminiHochberg, fisherExact } from '@dm/shared';
import { and, eq, sql } from 'drizzle-orm';
import { cache } from 'react';
import { db } from './db';

/** A hero is compared only when big names played it this often, and not just one or two of them. */
export const MIN_BIG_GAMES = 10;
export const MIN_BIG_PLAYERS = 3;
/** Items bought in fewer games than this (in both cohorts) are left out of the comparison. */
const MIN_ITEM_SHARE = 0.1;
/** A difference must be at least this large to be called out, besides being significant. */
export const MIN_DIFF = 0.1;
/** False-discovery rate for the Benjamini–Hochberg correction over all hero × item tests. */
const FDR = 0.05;

export interface ItemCompare {
  itemId: number;
  bigGames: number; bigShare: number; bigMedianS: number | null;
  baseShare: number; baseMedianS: number | null;
  diff: number; p: number; significant: boolean;
}
export interface HeroCompare {
  heroId: number;
  big: { games: number; wins: number; players: number };
  base: { games: number; wins: number };
  items: ItemCompare[];
}

/**
 * Big names vs the rest of Divine+ for every hero at one position. Item purchase rates are compared
 * with Fisher's exact test (big-name samples are small); significance is corrected across all heroes and items together.
 */
export const bigNameComparison = cache(async (patch: string, position: number): Promise<HeroCompare[]> => {
  const [heroRows, itemRows] = await Promise.all([
    db.select().from(aggCohortHero).where(and(eq(aggCohortHero.patch, patch), eq(aggCohortHero.position, position))),
    db.select().from(aggCohortItem).where(and(eq(aggCohortItem.patch, patch), eq(aggCohortItem.position, position))),
  ]);
  const heroes = new Map<number, HeroCompare>();
  for (const r of heroRows) {
    const h = heroes.get(r.heroId) ?? { heroId: r.heroId, big: { games: 0, wins: 0, players: 0 }, base: { games: 0, wins: 0 }, items: [] };
    if (r.cohort === 'big_names') h.big = { games: r.games, wins: r.wins, players: r.players };
    else h.base = { games: r.games, wins: r.wins };
    heroes.set(r.heroId, h);
  }
  const items = new Map<string, { big?: (typeof itemRows)[number]; base?: (typeof itemRows)[number] }>();
  for (const r of itemRows) {
    const k = `${r.heroId}:${r.itemId}`;
    const e = items.get(k) ?? {};
    if (r.cohort === 'big_names') e.big = r; else e.base = r;
    items.set(k, e);
  }

  const tests: ItemCompare[] = [];
  for (const [k, e] of items) {
    const h = heroes.get(Number(k.split(':')[0]));
    if (!h || h.big.games < MIN_BIG_GAMES || h.big.players < MIN_BIG_PLAYERS || h.base.games < MIN_BIG_GAMES) continue;
    const bigGames = e.big?.games ?? 0;
    const baseGames = e.base?.games ?? 0;
    const bigShare = bigGames / h.big.games;
    const baseShare = baseGames / h.base.games;
    if (Math.max(bigShare, baseShare) < MIN_ITEM_SHARE) continue;
    const t = fisherExact(bigGames, h.big.games, baseGames, h.base.games);
    const c: ItemCompare = {
      itemId: Number(k.split(':')[1]), bigGames, bigShare, baseShare, diff: t.diff, p: t.p, significant: false,
      bigMedianS: e.big?.medianTimeS ?? null, baseMedianS: e.base?.medianTimeS ?? null,
    };
    h.items.push(c);
    tests.push(c);
  }
  const keep = benjaminiHochberg(tests.map((t) => t.p), FDR);
  tests.forEach((t, i) => { t.significant = keep[i]! && Math.abs(t.diff) >= MIN_DIFF; });
  for (const h of heroes.values()) h.items.sort((a, b) => Math.max(b.bigShare, b.baseShare) - Math.max(a.bigShare, a.baseShare));
  return [...heroes.values()];
});

export async function bigNameTotals() {
  const [row] = await db.select({
    pros: sql<number>`count(*) filter (where ${bigNames.source} = 'pro')::int`,
    leaderboard: sql<number>`count(*) filter (where ${bigNames.leaderboardRank} is not null)::int`,
  }).from(bigNames);
  return row ?? { pros: 0, leaderboard: 0 };
}

export interface FollowedPlayer { accountId: number; name: string; team: string | null; games: number; heroIds: number[] }

/**
 * Verified pros seen in this patch's EU Divine+ games. Only players whose match data is public on
 * Steam are listed by name; hidden profiles (and leaderboard-only players) count toward totals only.
 */
export async function followedPlayers(patch: string): Promise<{ listed: FollowedPlayer[]; seen: number }> {
  const rows = await db.execute<{ account_id: number; name: string | null; team: string | null; games: number; public_games: number; hero_ids: number[] }>(sql`
    select b.account_id, b.name, b.team, count(*)::int as games,
      count(*) filter (where mp.account_public)::int as public_games,
      (select array_agg(hero_id order by n desc) from (
         select mp2.hero_id, count(*) n from match_players mp2 join matches m2 on m2.id = mp2.match_id join patches p2 on p2.id = m2.patch_id
         where mp2.account_id = b.account_id and mp2.account_public and p2.major_version = ${patch}
         group by mp2.hero_id order by n desc limit 3) t) as hero_ids
    from big_names b
    join match_players mp on mp.account_id = b.account_id
    join matches m on m.id = mp.match_id
    join patches pa on pa.id = m.patch_id
    where pa.major_version = ${patch} and m.divine_plus
    group by b.account_id, b.name, b.team, b.source
    order by count(*) desc`);
  const all = [...rows];
  return {
    seen: all.length,
    listed: all.filter((r) => r.public_games > 0 && r.name).map((r) => ({
      accountId: r.account_id, name: r.name!, team: r.team, games: r.public_games, heroIds: r.hero_ids ?? [],
    })),
  };
}
