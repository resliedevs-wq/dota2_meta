import 'server-only';
import { abilities, aggGroupTotals, aggHero, guides, heroes, items, patchChanges, patches } from '@dm/db';
import type { GuideData, RankGroup } from '@dm/shared';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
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

export async function heroBySlug(slug: string) {
  const [h] = await db.select().from(heroes).where(eq(heroes.slug, slug));
  return h ?? null;
}

export async function guidesForHero(patch: string, grp: RankGroup, heroId: number) {
  const rows = await db.select().from(guides).where(and(eq(guides.patch, patch), eq(guides.grp, grp), eq(guides.heroId, heroId)));
  return rows.map((r) => ({ ...r, data: r.data as GuideData })).sort((a, b) => a.position - b.position);
}

/** This hero's changes in the given gameplay patch and its letter patches. */
export async function heroPatchChanges(heroId: number, majorVersion: string) {
  return db.select({ version: patches.version, note: patchChanges.note, direction: patchChanges.direction, entityType: patchChanges.entityType, entityId: patchChanges.entityId, section: patchChanges.section })
    .from(patchChanges).innerJoin(patches, eq(patches.id, patchChanges.patchId))
    .where(and(eq(patchChanges.heroId, heroId), eq(patches.majorVersion, majorVersion)))
    .orderBy(desc(patches.releasedAt), patchChanges.sort);
}
