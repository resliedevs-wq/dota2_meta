import { clusters, discoveredMatches, matches, pendingMatches, type Db } from '@dm/db';
import { RANKED_ALL_PICK_GAME_MODE, RANKED_LOBBY_TYPE } from '@dm/shared';
import { eq, inArray } from 'drizzle-orm';
import type { OpenDotaClient } from '../clients/opendota.ts';

/**
 * OpenDota's average rank of the players with a visible rank. Measured against STRATZ: every
 * Divine+ match had an average of at least 60 (Legend), so this keeps ~28% of EU ranked matches
 * as candidates without losing Divine+ ones. Matches with no average are kept too.
 */
export const CANDIDATE_MIN_AVG_RANK = 60;
/** STRATZ usually has a rank ~20 minutes after the game. */
const FIRST_SCREEN_DELAY_MS = 20 * 60_000;

export interface OdMatch {
  match_id: number; match_seq_num: number; start_time: number; duration: number; radiant_win: boolean; cluster: number; avg_rank_tier: number | null;
}

let euClusterIds: number[] | null = null;
async function euClusters(db: Db) {
  euClusterIds ??= (await db.select({ id: clusters.id }).from(clusters).where(eq(clusters.isEu, true))).map((c) => c.id);
  if (!euClusterIds.length) { euClusterIds = null; throw new Error('no EU clusters in DB yet; run sync-constants first'); }
  return euClusterIds;
}

/**
 * Finds EU ranked All Pick matches that started in [from, to) (unix s) and queues the new
 * candidates for STRATZ rank screening. Returns how many were found and how many were new.
 */
export async function discoverWindow(db: Db, od: OpenDotaClient, from: number, to: number, backfill: boolean) {
  const eu = await euClusters(db);
  const int = (n: number) => Math.trunc(n);
  const rows = await od.explorer<OdMatch>(`
    select match_id, match_seq_num, start_time, duration, radiant_win, cluster, avg_rank_tier
    from public_matches
    where start_time >= ${int(from)} and start_time < ${int(to)}
      and lobby_type = ${RANKED_LOBBY_TYPE} and game_mode = ${RANKED_ALL_PICK_GAME_MODE}
      and cluster in (${eu.map(int).join(',')})
      and (avg_rank_tier >= ${CANDIDATE_MIN_AVG_RANK} or avg_rank_tier is null)`);
  if (!rows.length) return { found: 0, queued: 0, newestStart: null as number | null };

  const ids = rows.map((r) => Number(r.match_id));
  const known = new Set<number>();
  for (let i = 0; i < ids.length; i += 5000) {
    const chunk = ids.slice(i, i + 5000);
    for (const r of await db.select({ id: matches.id }).from(matches).where(inArray(matches.id, chunk))) known.add(r.id);
  }
  const fresh = await db.insert(discoveredMatches).values(ids.filter((id) => !known.has(id)).map((id) => ({ id })))
    .onConflictDoNothing().returning({ id: discoveredMatches.id });
  const freshIds = new Set(fresh.map((f) => f.id));
  const now = Date.now();
  const queue = rows.filter((r) => freshIds.has(Number(r.match_id))).map((r) => {
    const end = (r.start_time + r.duration) * 1000;
    return { id: Number(r.match_id), endTime: new Date(end), payload: r, backfill, nextScreenAt: new Date(Math.max(now, end + FIRST_SCREEN_DELAY_MS)) };
  });
  for (let i = 0; i < queue.length; i += 1000) await db.insert(pendingMatches).values(queue.slice(i, i + 1000)).onConflictDoNothing();
  return { found: rows.length, queued: queue.length, newestStart: Math.max(...rows.map((r) => r.start_time)) };
}

/**
 * Re-queues matches that were discovered but never stored, e.g. dropped while STRATZ was hours behind.
 * Reads [from, to) again from OpenDota (one explorer call per hour) and queues every candidate that is
 * neither stored nor pending. Below-Divine matches in the window are screened again too (they can't be
 * told apart); `requeued` keeps them from being counted twice in daily_ingest_stats.
 */
export async function requeueDropped(db: Db, od: OpenDotaClient, from: number, to: number) {
  const eu = await euClusters(db);
  const int = (n: number) => Math.trunc(n);
  let found = 0, queued = 0;
  for (let lo = int(from); lo < to; lo += 3600) {
    const rows = await od.explorer<OdMatch>(`
      select match_id, match_seq_num, start_time, duration, radiant_win, cluster, avg_rank_tier
      from public_matches
      where start_time >= ${lo} and start_time < ${Math.min(lo + 3600, int(to))}
        and lobby_type = ${RANKED_LOBBY_TYPE} and game_mode = ${RANKED_ALL_PICK_GAME_MODE}
        and cluster in (${eu.map(int).join(',')})
        and (avg_rank_tier >= ${CANDIDATE_MIN_AVG_RANK} or avg_rank_tier is null)`);
    found += rows.length;
    const ids = rows.map((r) => Number(r.match_id));
    if (!ids.length) continue;
    const stored = new Set((await db.select({ id: matches.id }).from(matches).where(inArray(matches.id, ids))).map((r) => r.id));
    const pending = new Set((await db.select({ id: pendingMatches.id }).from(pendingMatches).where(inArray(pendingMatches.id, ids))).map((r) => r.id));
    const queue = rows.filter((r) => !stored.has(Number(r.match_id)) && !pending.has(Number(r.match_id))).map((r) => ({
      id: Number(r.match_id), endTime: new Date((r.start_time + r.duration) * 1000),
      payload: { ...r, requeued: true }, backfill: false, nextScreenAt: new Date(),
    }));
    for (let i = 0; i < queue.length; i += 1000) await db.insert(pendingMatches).values(queue.slice(i, i + 1000)).onConflictDoNothing();
    await db.insert(discoveredMatches).values(queue.map((q) => ({ id: q.id }))).onConflictDoNothing();
    queued += queue.length;
  }
  return { found, queued };
}
