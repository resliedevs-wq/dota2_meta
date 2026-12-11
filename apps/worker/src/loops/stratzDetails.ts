import { matches, matchPicksBans, matchPlayers, players, type Db } from '@dm/db';
import { IMMORTAL_RANK_TIER } from '@dm/shared';
import { and, asc, desc, eq, gt, isNull, lte, sql } from 'drizzle-orm';
import type { StratzClient } from '../clients/stratz.ts';
import { STRATZ_MATCH_FIELDS, stratzMatchToRows, type StratzMatch } from '../lib/transform.ts';
import type { LoopResult } from './runner.ts';

const BATCH = 200; // 4 STRATZ calls
const PER_CALL = 50;
const MAX_ATTEMPTS = 5;
/** Matches older than this are history backfill: fetched only with spare STRATZ budget, after live ones. */
const LIVE_WINDOW_MS = 12 * 3600_000;

/** Every match_players column we (re)write from STRATZ. */
const PLAYER_UPDATE = Object.fromEntries(
  ['accountId', 'accountPublic', 'heroId', 'facetId', 'isRadiant', 'win', 'kills', 'deaths', 'assists', 'lastHits', 'denies', 'gpm', 'xpm',
    'netWorth', 'level', 'finalItems', 'backpack', 'neutralItem', 'leaverStatus', 'position', 'lane', 'laneOutcome',
    'purchaseItemIds', 'purchaseTimes', 'skillAbilityIds', 'skillTimes',
    'heroDamage', 'towerDamage', 'heroHealing', 'dmgPhysical', 'dmgMagical', 'dmgPure', 'stunCount', 'stunCs', 'disableCount', 'disableCs',
    'slowCount', 'slowCs', 'heroDamagePerMin', 'abilityDmgIds', 'abilityDmgHits', 'abilityDmg', 'itemDmgIds', 'itemDmgHits', 'itemDmg', 'killTimes']
    .map((k) => [k, sql.raw(`excluded.${k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}`)]),
);

/**
 * Fetches the full match from STRATZ for stored Divine+ matches: players, items, skill builds,
 * picks/bans and — once the replay is parsed — positions, lanes, lane results and timed purchases.
 * Unparsed matches are retried with growing delays, then stored without the parsed fields.
 */
export function createStratzDetails(db: Db, stratz: StratzClient) {
  return async (): Promise<LoopResult> => {
    const liveSince = new Date(Date.now() - LIVE_WINDOW_MS);
    const withBackfill = stratz.hasSpareBudget();
    const due = await db.select({ id: matches.id, attempts: matches.detailsAttempts, rankTier: matches.rankTier, startTime: matches.startTime }).from(matches)
      .where(and(isNull(matches.detailsFetchedAt), lte(matches.nextDetailsAt, new Date()), withBackfill ? undefined : gt(matches.startTime, liveSince)))
      .orderBy(desc(sql`${matches.startTime} > ${liveSince.toISOString()}::timestamptz`), asc(matches.nextDetailsAt)).limit(BATCH);
    if (!due.length) return { sleepMs: 60_000 };

    const counts = { parsed: 0, unparsed: 0, retry: 0, missing: 0, immortalPlayers: 0 };
    for (let i = 0; i < due.length; i += PER_CALL) {
      const chunk = due.slice(i, i + PER_CALL);
      const res = await stratz.matches<StratzMatch>(chunk.map((m) => m.id), STRATZ_MATCH_FIELDS);

      for (const m of chunk) {
        const d = res.get(m.id);
        const lastTry = m.attempts + 1 >= MAX_ATTEMPTS;
        if (!d?.parsedDateTime && !lastTry) {
          await db.update(matches).set({ detailsAttempts: m.attempts + 1, nextDetailsAt: new Date(Date.now() + 60 * 60_000 * (m.attempts + 1)) })
            .where(eq(matches.id, m.id));
          counts.retry++;
          continue;
        }
        const rows = d ? stratzMatchToRows(d) : null;
        if (!rows || rows.players.length !== 10) {
          await db.delete(matches).where(eq(matches.id, m.id)); // STRATZ doesn't know it (or it's malformed)
          counts.missing++;
          continue;
        }

        await db.transaction(async (tx) => {
          await tx.insert(matchPlayers).values(rows.players)
            .onConflictDoUpdate({ target: [matchPlayers.matchId, matchPlayers.slot], set: PLAYER_UPDATE });
          if (rows.picksBans.length) await tx.insert(matchPicksBans).values(rows.picksBans).onConflictDoNothing();

          // Immortal matches: remember the accounts so leaderboard-sync can look up their EU rank.
          if ((m.rankTier ?? 0) >= IMMORTAL_RANK_TIER) {
            const accounts = (d!.players ?? []).filter((p) => p.steamAccountId);
            if (accounts.length) {
              await tx.insert(players).values(accounts.map((p) => ({
                accountId: p.steamAccountId!, rankTier: p.steamAccount?.seasonRank ?? null, lastSeenAt: m.startTime,
              }))).onConflictDoUpdate({
                target: players.accountId,
                set: {
                  // Backfilled (old) matches must not overwrite a newer rank or sighting.
                  rankTier: sql`case when excluded.last_seen_at >= coalesce(${players.lastSeenAt}, 'epoch') then coalesce(excluded.rank_tier, ${players.rankTier}) else coalesce(${players.rankTier}, excluded.rank_tier) end`,
                  lastSeenAt: sql`greatest(excluded.last_seen_at, ${players.lastSeenAt})`,
                  updatedAt: new Date(),
                },
              });
              counts.immortalPlayers += accounts.length;
            }
          }

          await tx.update(matches).set({ isParsed: rows.parsed, hasLeaver: rows.hasLeaver, detailsFetchedAt: new Date(), detailsAttempts: m.attempts + 1 })
            .where(eq(matches.id, m.id));
        });
        if (rows.parsed) counts.parsed++; else counts.unparsed++;
      }
    }
    return { sleepMs: due.length < BATCH ? 30_000 : 0, counts };
  };
}
