import { dailyIngestStats, matches, matchPicksBans, matchPlayers, pendingMatches, items, type Db } from '@dm/db';
import { DIVINE_MIN_RANK_TIER } from '@dm/shared';
import { asc, inArray, lte, sql } from 'drizzle-orm';
import type { SteamMatch } from '../clients/steam.ts';
import type { StratzClient } from '../clients/stratz.ts';
import type { PatchResolver } from '../lib/patches.ts';
import { steamMatchToRows } from '../lib/transform.ts';
import type { LoopResult } from './runner.ts';

const BATCH = 100; // 5 STRATZ calls
const MAX_ATTEMPTS = 6;
/** Details are fetched a while after the game, once STRATZ has usually parsed the replay. */
const DETAILS_DELAY_MS = 45 * 60_000;

/**
 * Asks STRATZ for the rank of queued EU matches. Divine+ matches are stored in `matches`
 * (with Steam's players, items, skill builds and bans); everything else is counted and dropped.
 */
export function createStratzScreen(db: Db, stratz: StratzClient, patches: PatchResolver) {
  return async (): Promise<LoopResult> => {
    const due = await db.select().from(pendingMatches)
      .where(lte(pendingMatches.nextScreenAt, new Date())).orderBy(asc(pendingMatches.nextScreenAt)).limit(BATCH);
    if (!due.length) return { sleepMs: 60_000 };

    const counts = { divine: 0, below: 0, retry: 0, dropped: 0 };
    const stats = new Map<string, number>();
    const bump = (day: string, bucket: string) => stats.set(`${day}|${bucket}`, (stats.get(`${day}|${bucket}`) ?? 0) + 1);

    for (let i = 0; i < due.length; i += 20) {
      const chunk = due.slice(i, i + 20);
      const res = await stratz.matches<{ id: number; actualRank: number | null }>(chunk.map((p) => p.id), 'id actualRank');

      for (const p of chunk) {
        const steam = p.payload as SteamMatch;
        const day = new Date(steam.start_time * 1000).toISOString().slice(0, 10);
        const rank = res.get(p.id)?.actualRank ?? null;

        if (rank == null) {
          if (p.screenAttempts + 1 >= MAX_ATTEMPTS) {
            bump(day, res.get(p.id) ? 'no_rank' : 'stratz_missing');
            await db.delete(pendingMatches).where(inArray(pendingMatches.id, [p.id]));
            counts.dropped++;
          } else {
            await db.update(pendingMatches).set({
              screenAttempts: p.screenAttempts + 1,
              nextScreenAt: new Date(Date.now() + 15 * 60_000 * (p.screenAttempts + 1)),
            }).where(inArray(pendingMatches.id, [p.id]));
            counts.retry++;
          }
          continue;
        }

        bump(day, rank >= 80 ? 'rank_80' : `rank_${Math.floor(rank / 10)}x`);
        if (rank < DIVINE_MIN_RANK_TIER) {
          await db.delete(pendingMatches).where(inArray(pendingMatches.id, [p.id]));
          counts.below++;
          continue;
        }

        const patchId = await patches.patchIdAt(new Date(steam.start_time * 1000));
        const rows = steamMatchToRows(steam, { patchId, rankTier: rank, divinePlus: true });
        const neutralIds = [...new Set(rows.players.map((r) => r.neutralItem).filter((x): x is number => !!x))];
        await db.transaction(async (tx) => {
          await tx.insert(matches).values({ ...rows.match, nextDetailsAt: new Date(p.endTime.getTime() + DETAILS_DELAY_MS) }).onConflictDoNothing();
          await tx.insert(matchPlayers).values(rows.players).onConflictDoNothing();
          if (rows.picksBans.length) await tx.insert(matchPicksBans).values(rows.picksBans).onConflictDoNothing();
          if (neutralIds.length) await tx.update(items).set({ isNeutral: true }).where(inArray(items.id, neutralIds));
          await tx.delete(pendingMatches).where(inArray(pendingMatches.id, [p.id]));
        });
        counts.divine++;
      }
    }

    if (stats.size) {
      await db.insert(dailyIngestStats)
        .values([...stats].map(([k, n]) => { const [day, bucket] = k.split('|') as [string, string]; return { day, bucket, n }; }))
        .onConflictDoUpdate({ target: [dailyIngestStats.day, dailyIngestStats.bucket], set: { n: sql`${dailyIngestStats.n} + excluded.n` } });
    }

    return { sleepMs: due.length < BATCH ? 30_000 : 0, counts };
  };
}
