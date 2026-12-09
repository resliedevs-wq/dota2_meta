import { matches, matchPlayers, players, type Db } from '@dm/db';
import { IMMORTAL_RANK_TIER } from '@dm/shared';
import { and, asc, eq, isNull, lte, sql } from 'drizzle-orm';
import type { StratzClient } from '../clients/stratz.ts';
import { laneOutcomeFor, positionNumber, toSlot, type LaneEnum, type LaneOutcomeEnum } from '../lib/transform.ts';
import type { LoopResult } from './runner.ts';

const BATCH = 60; // 3 STRATZ calls
const MAX_ATTEMPTS = 5;

const FIELDS = `id parsedDateTime topLaneOutcome midLaneOutcome bottomLaneOutcome
  players { playerSlot isRadiant steamAccountId position lane steamAccount { seasonRank } stats { itemPurchases { itemId time } } }`;

interface StratzDetails {
  id: number;
  parsedDateTime: number | null;
  topLaneOutcome: LaneOutcomeEnum | null;
  midLaneOutcome: LaneOutcomeEnum | null;
  bottomLaneOutcome: LaneOutcomeEnum | null;
  players: {
    playerSlot: number;
    isRadiant: boolean;
    steamAccountId: number | null;
    position: string | null;
    lane: LaneEnum | null;
    steamAccount: { seasonRank: number | null } | null;
    stats: { itemPurchases: { itemId: number; time: number }[] | null } | null;
  }[] | null;
}

/**
 * Adds STRATZ's parsed data to stored Divine+ matches: real account ids (also for hidden
 * profiles), positions, lanes, lane results and timed item purchases. Unparsed matches are
 * retried with growing delays, then kept without these details.
 */
export function createStratzDetails(db: Db, stratz: StratzClient) {
  return async (): Promise<LoopResult> => {
    const due = await db.select({ id: matches.id, attempts: matches.detailsAttempts, rankTier: matches.rankTier }).from(matches)
      .where(and(isNull(matches.detailsFetchedAt), lte(matches.nextDetailsAt, new Date())))
      .orderBy(asc(matches.nextDetailsAt)).limit(BATCH);
    if (!due.length) return { sleepMs: 60_000 };

    const counts = { parsed: 0, retry: 0, gaveUp: 0, immortalPlayers: 0 };
    for (let i = 0; i < due.length; i += 20) {
      const chunk = due.slice(i, i + 20);
      const res = await stratz.matches<StratzDetails>(chunk.map((m) => m.id), FIELDS);

      for (const m of chunk) {
        const d = res.get(m.id);
        const parsed = !!d?.parsedDateTime;
        const giveUp = !parsed && m.attempts + 1 >= MAX_ATTEMPTS;

        await db.transaction(async (tx) => {
          for (const p of d?.players ?? []) {
            const purchases = [...(p.stats?.itemPurchases ?? [])].sort((a, b) => a.time - b.time);
            await tx.update(matchPlayers).set({
              ...(p.steamAccountId ? { accountId: p.steamAccountId } : {}),
              ...(parsed ? {
                position: positionNumber(p.position),
                lane: p.lane && p.lane !== 'UNKNOWN' ? p.lane : null,
                laneOutcome: laneOutcomeFor(p.isRadiant, p.lane, { top: d!.topLaneOutcome, mid: d!.midLaneOutcome, bottom: d!.bottomLaneOutcome }),
                purchaseItemIds: purchases.length ? purchases.map((x) => x.itemId) : null,
                purchaseTimes: purchases.length ? purchases.map((x) => x.time) : null,
              } : {}),
            }).where(and(eq(matchPlayers.matchId, m.id), eq(matchPlayers.slot, toSlot(p.playerSlot))));
          }

          // Immortal matches: remember the accounts so leaderboard-sync can look up their EU rank.
          if ((m.rankTier ?? 0) >= IMMORTAL_RANK_TIER) {
            const accounts = (d?.players ?? []).filter((p) => p.steamAccountId);
            if (accounts.length) {
              await tx.insert(players).values(accounts.map((p) => ({
                accountId: p.steamAccountId!, rankTier: p.steamAccount?.seasonRank ?? null, lastSeenAt: new Date(),
              }))).onConflictDoUpdate({
                target: players.accountId,
                set: { rankTier: sql`coalesce(excluded.rank_tier, ${players.rankTier})`, lastSeenAt: sql`excluded.last_seen_at`, updatedAt: new Date() },
              });
              counts.immortalPlayers += accounts.length;
            }
          }

          await tx.update(matches).set(parsed || giveUp
            ? { isParsed: parsed, detailsFetchedAt: new Date(), detailsAttempts: m.attempts + 1 }
            : { detailsAttempts: m.attempts + 1, nextDetailsAt: new Date(Date.now() + 60 * 60_000 * (m.attempts + 1)) },
          ).where(eq(matches.id, m.id));
        });

        if (parsed) counts.parsed++;
        else if (giveUp) counts.gaveUp++;
        else counts.retry++;
      }
    }
    return { sleepMs: due.length < BATCH ? 30_000 : 0, counts };
  };
}
