import { dailyIngestStats, matches, pendingMatches, type Db } from '@dm/db';
import { DIVINE_MIN_RANK_TIER, RANKED_ALL_PICK_GAME_MODE, RANKED_LOBBY_TYPE } from '@dm/shared';
import { and, asc, eq, inArray, lte, sql } from 'drizzle-orm';
import type { StratzClient } from '../clients/stratz.ts';
import type { OdMatch } from '../lib/discovery.ts';
import type { PatchResolver } from '../lib/patches.ts';
import type { LoopResult } from './runner.ts';

const BATCH = 500; // 5 STRATZ calls
const PER_CALL = 100;
const MAX_ATTEMPTS = 6;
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
      .orderBy(asc(pendingMatches.backfill), asc(pendingMatches.nextScreenAt)).limit(BATCH);
    if (!due.length) return { sleepMs: 60_000 };

    const counts = { divine: 0, below: 0, retry: 0, dropped: 0 };
    const stats = new Map<string, number>();
    const bump = (day: string, bucket: string) => stats.set(`${day}|${bucket}`, (stats.get(`${day}|${bucket}`) ?? 0) + 1);
    const done: number[] = [];

    for (let i = 0; i < due.length; i += PER_CALL) {
      const chunk = due.slice(i, i + PER_CALL);
      const res = await stratz.matches<{ id: number; actualRank: number | null }>(chunk.map((p) => p.id), 'id actualRank');

      for (const p of chunk) {
        const m = p.payload as OdMatch;
        const day = new Date(m.start_time * 1000).toISOString().slice(0, 10);
        const rank = res.get(p.id)?.actualRank ?? null;

        if (rank == null) {
          if (p.screenAttempts + 1 >= MAX_ATTEMPTS) {
            bump(day, res.get(p.id) ? 'no_rank' : 'stratz_missing');
            done.push(p.id);
            counts.dropped++;
          } else {
            await db.update(pendingMatches).set({
              screenAttempts: p.screenAttempts + 1,
              nextScreenAt: new Date(Date.now() + 15 * 60_000 * (p.screenAttempts + 1)),
            }).where(eq(pendingMatches.id, p.id));
            counts.retry++;
          }
          continue;
        }

        bump(day, rank >= 80 ? 'rank_80' : `rank_${Math.floor(rank / 10)}x`);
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
    }
    if (done.length) await db.delete(pendingMatches).where(inArray(pendingMatches.id, done));

    if (stats.size) {
      await db.insert(dailyIngestStats)
        .values([...stats].map(([k, n]) => { const [day, bucket] = k.split('|') as [string, string]; return { day, bucket, n }; }))
        .onConflictDoUpdate({ target: [dailyIngestStats.day, dailyIngestStats.bucket], set: { n: sql`${dailyIngestStats.n} + excluded.n` } });
    }
    return { sleepMs: due.length < BATCH ? 30_000 : 0, counts };
  };
}
