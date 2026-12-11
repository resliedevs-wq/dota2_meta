import { dailyIngestStats, matches, pendingMatches, type Db } from '@dm/db';
import { DIVINE_MIN_RANK_TIER, RANKED_ALL_PICK_GAME_MODE, RANKED_LOBBY_TYPE } from '@dm/shared';
import { and, asc, eq, inArray, lte, sql } from 'drizzle-orm';
import type { StratzClient } from '../clients/stratz.ts';
import type { OdMatch } from '../lib/discovery.ts';
import type { PatchResolver } from '../lib/patches.ts';
import type { LoopResult } from './runner.ts';

const BATCH = 500; // 5 STRATZ calls
const PER_CALL = 100;
/**
 * A match STRATZ has no rank for is retried (every 15, 30, 45, then 60 min) until it is this old.
 * STRATZ is usually ~20 min behind, but after a game update it ran ~3 h behind; the old rule
 * (6 tries, ~3.75 h) then dropped ~13k matches in a day.
 */
const GIVE_UP_AFTER_MS = 24 * 3600_000;
const retryDelayMs = (attempts: number) => Math.min(60, 15 * (attempts + 1)) * 60_000;
/** A chunk of first tries with no rank at all means STRATZ is behind: stop this round instead of asking for the rest. */
const BEHIND_SLEEP_MS = 10 * 60_000;
/** Details are fetched a while after the game, once STRATZ has usually parsed the replay. */
const DETAILS_DELAY_MS = 45 * 60_000;

/**
 * Asks STRATZ for the rank of candidate EU matches. Divine+ matches are stored in `matches` (the
 * players follow with the details); everything else is counted in daily_ingest_stats and dropped.
 */
export function createStratzScreen(db: Db, stratz: StratzClient, patches: PatchResolver) {
  return async (): Promise<LoopResult> => {
    // Live matches first; backfilled history only with spare STRATZ budget.
    const withBackfill = stratz.hasSpareBudget();
    const due = await db.select().from(pendingMatches)
      .where(and(lte(pendingMatches.nextScreenAt, new Date()), withBackfill ? undefined : eq(pendingMatches.backfill, false)))
      .orderBy(asc(pendingMatches.backfill), asc(pendingMatches.endTime)).limit(BATCH);
    if (!due.length) return { sleepMs: 60_000 };

    const counts = { divine: 0, below: 0, retry: 0, dropped: 0 };
    const stats = new Map<string, number>();
    const add = (day: string, bucket: string, n = 1) => stats.set(`${day}|${bucket}`, (stats.get(`${day}|${bucket}`) ?? 0) + n);
    /**
     * Re-queued matches (requeue-dropped) were already counted once, as screened or as dropped. Only a
     * Divine+ one is known to have been dropped (it would be stored otherwise): move it from
     * stratz_missing to its rank. Anything else is left as it was counted.
     */
    const bump = (day: string, bucket: string, p: { payload: unknown }, divine = false) => {
      if (!(p.payload as { requeued?: boolean }).requeued) return add(day, bucket);
      if (divine) { add(day, bucket); add(day, 'stratz_missing', -1); }
    };
    const done: number[] = [];
    let behind = false;

    for (let i = 0; i < due.length; i += PER_CALL) {
      const chunk = due.slice(i, i + PER_CALL);
      const res = await stratz.matches<{ id: number; actualRank: number | null }>(chunk.map((p) => p.id), 'id actualRank');
      // Only first tries count: old retries are often matches STRATZ never got, and would stall the queue.
      behind = chunk.length >= 20 && chunk.every((p) => p.screenAttempts === 0 && res.get(p.id)?.actualRank == null);

      for (const p of chunk) {
        const m = p.payload as OdMatch;
        const day = new Date(m.start_time * 1000).toISOString().slice(0, 10);
        const rank = res.get(p.id)?.actualRank ?? null;

        if (rank == null) {
          if (Date.now() - p.endTime.getTime() > GIVE_UP_AFTER_MS) {
            bump(day, res.get(p.id) ? 'no_rank' : 'stratz_missing', p);
            done.push(p.id);
            counts.dropped++;
          } else {
            await db.update(pendingMatches).set({
              screenAttempts: p.screenAttempts + 1,
              nextScreenAt: new Date(Date.now() + retryDelayMs(p.screenAttempts)),
            }).where(eq(pendingMatches.id, p.id));
            counts.retry++;
          }
          continue;
        }

        bump(day, rank >= 80 ? 'rank_80' : `rank_${Math.floor(rank / 10)}x`, p, rank >= DIVINE_MIN_RANK_TIER);
        done.push(p.id);
        if (rank < DIVINE_MIN_RANK_TIER) { counts.below++; continue; }

        const start = new Date(m.start_time * 1000);
        await db.insert(matches).values({
          id: p.id, seqNum: Number(m.match_seq_num), startTime: start, durationS: m.duration, clusterId: m.cluster,
          lobbyType: RANKED_LOBBY_TYPE, gameMode: RANKED_ALL_PICK_GAME_MODE, radiantWin: m.radiant_win,
          patchId: await patches.patchIdAt(start), rankTier: rank, divinePlus: true,
          nextDetailsAt: new Date(p.endTime.getTime() + DETAILS_DELAY_MS),
        }).onConflictDoNothing();
        counts.divine++;
      }
      if (behind) break;
    }
    if (done.length) await db.delete(pendingMatches).where(inArray(pendingMatches.id, done));

    if (stats.size) {
      await db.insert(dailyIngestStats)
        .values([...stats].map(([k, n]) => { const [day, bucket] = k.split('|') as [string, string]; return { day, bucket, n }; }))
        .onConflictDoUpdate({ target: [dailyIngestStats.day, dailyIngestStats.bucket], set: { n: sql`${dailyIngestStats.n} + excluded.n` } });
    }
    return { sleepMs: behind ? BEHIND_SLEEP_MS : due.length < BATCH ? 30_000 : 0, counts: { ...counts, ...(behind ? { stratzBehind: 1 } : {}) } };
  };
}
