import 'server-only';
import { abilities, aggGroupDaily, aggGroupTotals, aggHero, aggHeroDaily, aggHeroPair, guides, guideWriteups, heroAbilities, heroes, items, patchChanges, patches } from '@dm/db';
import { shrink, type GuideData, type GuideWriteup, type RankGroup } from '@dm/shared';
import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { cache } from 'react';
import { db } from './db';

/** Newest gameplay patch that already has aggregated data (falls back to the newest patch). */
export const currentPatch = cache(async (): Promise<string | null> => {
  const [withData] = await db.select({ patch: aggGroupTotals.patch }).from(aggGroupTotals)
    .innerJoin(patches, eq(patches.majorVersion, aggGroupTotals.patch))
    .orderBy(desc(patches.releasedAt)).limit(1);
  if (withData) return withData.patch;
  const [latest] = await db.select({ v: patches.majorVersion }).from(patches).orderBy(desc(patches.releasedAt)).limit(1);
  return latest?.v ?? null;
});

export const heroMap = cache(async () => {
  const rows = await db.select().from(heroes);
  return new Map(rows.map((h) => [h.id, h]));
});

export const itemMap = cache(async () => {
  const rows = await db.select({ id: items.id, name: items.name, dname: items.dname, img: items.img, cost: items.cost }).from(items);
  return new Map(rows.map((i) => [i.id, i]));
});

export async function abilityMap(ids: number[]) {
  if (!ids.length) return new Map<number, { id: number; name: string; dname: string | null; img: string | null; isTalent: boolean }>();
  const rows = await db.select({ id: abilities.id, name: abilities.name, dname: abilities.dname, img: abilities.img, isTalent: abilities.isTalent })
    .from(abilities).where(inArray(abilities.id, ids));
  return new Map(rows.map((a) => [a.id, a]));
}

/** The LLM-written text for one guide, or null when none has been written yet. */
export async function guideWriteup(patch: string, grp: RankGroup, heroId: number, position: number) {
  const [w] = await db.select().from(guideWriteups).where(and(eq(guideWriteups.patch, patch), eq(guideWriteups.grp, grp), eq(guideWriteups.heroId, heroId), eq(guideWriteups.position, position)));
  return w ? { ...w, writeup: w.writeup as GuideWriteup } : null;
}

/** A hero's own abilities (not talents), for matching names in written text to icons. */
export async function heroAbilityList(heroId: number) {
  return db.select({ id: abilities.id, name: abilities.name, dname: abilities.dname, img: abilities.img })
    .from(heroAbilities).innerJoin(abilities, eq(abilities.id, heroAbilities.abilityId))
    .where(and(eq(heroAbilities.heroId, heroId), eq(heroAbilities.kind, 'ability')));
}

export async function groupTotals(patch: string, grp: RankGroup) {
  const [row] = await db.select().from(aggGroupTotals).where(and(eq(aggGroupTotals.patch, patch), eq(aggGroupTotals.grp, grp)));
  return row ?? null;
}

export interface HeroStatRow {
  heroId: number; games: number; wins: number; bans: number; laneGames: number; laneWins: number; laneDraws: number;
  allGames: number; hasGuide: boolean;
}

/** Hero table rows for one patch / group / position (bans and pick share come from the all-positions row). */
export async function heroStats(patch: string, grp: RankGroup, position: number): Promise<HeroStatRow[]> {
  const rows = await db.execute<{
    hero_id: number; games: number; wins: number; bans: number; lane_games: number; lane_wins: number; lane_draws: number; all_games: number; has_guide: boolean;
  }>(sql`
    select h.hero_id, h.games, h.wins, a.bans, h.lane_games, h.lane_wins, h.lane_draws, a.games as all_games,
      exists (select 1 from ${guides} g where g.patch = h.patch and g.grp = h.grp and g.hero_id = h.hero_id and g.position = h.position) as has_guide
    from ${aggHero} h
    join ${aggHero} a on a.patch = h.patch and a.grp = h.grp and a.hero_id = h.hero_id and a.position = 0
    where h.patch = ${patch} and h.grp = ${grp} and h.position = ${position} and h.games > 0`);
  return [...rows].map((r) => ({
    heroId: r.hero_id, games: r.games, wins: r.wins, bans: r.bans, laneGames: r.lane_games, laneWins: r.lane_wins,
    laneDraws: r.lane_draws, allGames: r.all_games, hasGuide: r.has_guide,
  }));
}

/** Games per position (index 1–5) of every hero in this patch and group. */
export async function heroPositionGames(patch: string, grp: RankGroup): Promise<Map<number, number[]>> {
  const rows = await db.select({ heroId: aggHero.heroId, position: aggHero.position, games: aggHero.games }).from(aggHero)
    .where(and(eq(aggHero.patch, patch), eq(aggHero.grp, grp), gte(aggHero.position, 1), lte(aggHero.position, 5)));
  const out = new Map<number, number[]>();
  for (const r of rows) {
    const g = out.get(r.heroId) ?? [0, 0, 0, 0, 0, 0];
    g[r.position] = r.games;
    out.set(r.heroId, g);
  }
  return out;
}

export async function heroBySlug(slug: string) {
  const [h] = await db.select().from(heroes).where(eq(heroes.slug, slug));
  return h ?? null;
}

export async function guidesForHero(patch: string, grp: RankGroup, heroId: number) {
  const rows = await db.select().from(guides).where(and(eq(guides.patch, patch), eq(guides.grp, grp), eq(guides.heroId, heroId)));
  return rows.map((r) => ({ ...r, data: r.data as GuideData })).sort((a, b) => a.position - b.position);
}

/**
 * The guide a hero page shows: the requested role if it has a guide, else the hero's most-played role.
 * The all-roles guide (position 0) is only a fallback for a hero without any role guide.
 */
export function pickRoleGuide<T extends { position: number; sampleSize: number }>(all: T[], requested: number) {
  const roles = all.filter((g) => g.position > 0);
  const pos = roles.some((g) => g.position === requested) ? requested
    : roles.toSorted((a, b) => b.sampleSize - a.sampleSize)[0]?.position ?? 0;
  return { pos, guide: all.find((g) => g.position === pos) ?? null, positions: roles.length ? roles.map((g) => g.position) : [0] };
}

/** A hero's own abilities in in-game order, with their description and numbers (for the infographic). */
export async function heroAbilityDetails(heroId: number) {
  const rows = await db.select({ name: abilities.name, dname: abilities.dname, img: abilities.img, info: abilities.info, sort: heroAbilities.sort })
    .from(heroAbilities).innerJoin(abilities, eq(abilities.id, heroAbilities.abilityId))
    .where(and(eq(heroAbilities.heroId, heroId), eq(heroAbilities.kind, 'ability')))
    .orderBy(heroAbilities.sort);
  return rows.filter((a) => a.dname && a.info && !a.name.startsWith('generic_hidden'));
}

/** This hero's changes in the given gameplay patch and its letter patches. */
export async function heroPatchChanges(heroId: number, majorVersion: string) {
  return db.select({ version: patches.version, note: patchChanges.note, direction: patchChanges.direction, entityType: patchChanges.entityType, entityId: patchChanges.entityId, section: patchChanges.section })
    .from(patchChanges).innerJoin(patches, eq(patches.id, patchChanges.patchId))
    .where(and(eq(patchChanges.heroId, heroId), eq(patches.majorVersion, majorVersion)))
    .orderBy(desc(patches.releasedAt), patchChanges.sort);
}

/** Daily games / wins for one hero plus the group's daily match count (pick-rate denominator), last `days` days. */
export async function heroTrend(heroId: number, grp: RankGroup, position: number, days = 60) {
  const rows = await db.execute<{ day: string; games: number; wins: number; matches: number }>(sql`
    with g as (
      select day, sum(matches)::int as matches from ${aggGroupDaily}
      where grp = ${grp} and day >= current_date - ${days}::int group by day
    ), h as (
      select day, sum(games)::int as games, sum(wins)::int as wins from ${aggHeroDaily}
      where grp = ${grp} and hero_id = ${heroId} and position = ${position} and day >= current_date - ${days}::int group by day
    )
    select to_char(g.day, 'YYYY-MM-DD') as day, coalesce(h.games, 0) as games, coalesce(h.wins, 0) as wins, g.matches
    from g left join h on h.day = g.day order by g.day`);
  return [...rows];
}

/** Patch releases (including letter patches) in the last `days` days, for chart markers. */
export async function recentPatchMarks(days = 60) {
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await db.select({ version: patches.version, releasedAt: patches.releasedAt }).from(patches)
    .where(gte(patches.releasedAt, since)).orderBy(patches.releasedAt);
  return rows.map((r) => ({ version: r.version, day: r.releasedAt.toISOString().slice(0, 10) }));
}

/** Prior games pulling a hero's overall win rate toward 50% for the matchup baseline. */
const HERO_PRIOR_GAMES = 50;

/**
 * Hero × hero matrix for one relation, as flat row-major arrays (compact to ship to the browser).
 * Hero win rates are shrunk toward 50% so the "expected" baseline is sane for rarely played heroes.
 */
export async function matchupMatrix(patch: string, grp: RankGroup, relation: 'ally' | 'enemy', sort: 'name' | 'winRate') {
  const [heroRows, pairRows, names] = await Promise.all([
    db.select({ heroId: aggHero.heroId, games: aggHero.games, wins: aggHero.wins }).from(aggHero)
      .where(and(eq(aggHero.patch, patch), eq(aggHero.grp, grp), eq(aggHero.position, 0), sql`${aggHero.games} > 0`)),
    db.select({ a: aggHeroPair.heroId, b: aggHeroPair.otherHeroId, games: aggHeroPair.games, wins: aggHeroPair.wins }).from(aggHeroPair)
      .where(and(eq(aggHeroPair.patch, patch), eq(aggHeroPair.grp, grp), eq(aggHeroPair.relation, relation))),
    heroMap(),
  ]);
  const list = heroRows.map((r) => {
    const h = names.get(r.heroId);
    return { id: r.heroId, name: h?.localizedName ?? `Hero ${r.heroId}`, slug: h?.slug ?? String(r.heroId), img: h?.img ?? null,
      games: r.games, winRate: shrink(r.wins, r.games, 0.5, HERO_PRIOR_GAMES) };
  }).sort(sort === 'name' ? (a, b) => a.name.localeCompare(b.name) : (a, b) => b.winRate - a.winRate);
  const idx = new Map(list.map((h, i) => [h.id, i]));
  const n = list.length;
  const games = new Array<number>(n * n).fill(0);
  const wins = new Array<number>(n * n).fill(0);
  for (const p of pairRows) {
    const r = idx.get(p.a);
    const c = idx.get(p.b);
    if (r == null || c == null) continue;
    games[r * n + c] = p.games;
    wins[r * n + c] = p.wins;
  }
  return { heroes: list, games, wins };
}
