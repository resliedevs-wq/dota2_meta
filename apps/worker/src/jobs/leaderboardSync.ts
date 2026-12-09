import { players, type Db } from '@dm/db';
import { IMMORTAL_RANK_TIER, STRICT_TOP1000, STRICT_TOP500, TOP_GROUP } from '@dm/shared';
import { and, asc, eq, gt, isNull, lt, or, sql } from 'drizzle-orm';
import type { OpenDotaClient } from '../clients/opendota.ts';
import { HttpError } from '../lib/rateLimit.ts';
import { backfillWindowsLeft, BACKFILL_KEY, type BackfillState } from '../loops/backfill.ts';
import { discoveryReserve } from '../lib/opendotaBudget.ts';
import { getState, setState } from '../lib/state.ts';

/** Always keep at least this many OpenDota calls per day for everything else. */
const MIN_RESERVE = 300;
const PER_RUN = 300;
const REFRESH_AFTER_DAYS = 7;
const ACTIVE_WITHIN_DAYS = 14;
const RECOMPUTE_DAYS = 30;

/**
 * Looks up the EU leaderboard rank of players seen in Immortal matches (OpenDota profile data),
 * then recomputes the Top-1000 flags of recent Immortal matches.
 */
export async function leaderboardSync(db: Db, opendota: OpenDotaClient) {
  const dailyBudget = Number(process.env.OPENDOTA_DAILY_BUDGET) || 800;
  // Profile lookups come last: leave the rest of today's discovery calls and every backfill window.
  const reserve = Math.max(MIN_RESERVE, discoveryReserve() + backfillWindowsLeft(await getState<BackfillState>(db, BACKFILL_KEY)));
  const today = new Date().toISOString().slice(0, 10);
  const usage = (await getState<{ day: string; used: number }>(db, 'opendota:usage')) ?? { day: today, used: 0 };
  if (usage.day !== today) Object.assign(usage, { day: today, used: 0 });

  const staleBefore = new Date(Date.now() - REFRESH_AFTER_DAYS * 86_400_000);
  const activeAfter = new Date(Date.now() - ACTIVE_WITHIN_DAYS * 86_400_000);
  const todo = await db.select({ accountId: players.accountId }).from(players)
    .where(and(gt(players.lastSeenAt, activeAfter), or(isNull(players.rankCheckedAt), lt(players.rankCheckedAt, staleBefore))))
    .orderBy(sql`${players.rankCheckedAt} asc nulls first`, asc(players.lastSeenAt))
    .limit(Math.max(0, Math.min(PER_RUN, dailyBudget - usage.used)));

  let checked = 0;
  for (const { accountId } of todo) {
    if (opendota.remainingDay <= reserve) break;
    try {
      const p = await opendota.player(accountId);
      await db.update(players).set({
        leaderboardRank: p.leaderboard_rank ?? null,
        leaderboardRankSource: 'opendota',
        ...(p.rank_tier ? { rankTier: p.rank_tier } : {}),
        rankCheckedAt: new Date(),
        updatedAt: new Date(),
      }).where(eq(players.accountId, accountId));
      checked++;
    } catch (err) {
      if (err instanceof HttpError && err.status === 429) break; // daily limit; try next run
      console.warn(`[leaderboard-sync] ${accountId}:`, (err as Error).message);
    }
  }
  usage.used += checked;
  await setState(db, 'opendota:usage', usage);

  const updated = await recomputeTopFlags(db);
  const summary = { checked, queued: todo.length, opendotaUsedToday: usage.used, matchesRecomputed: updated };
  console.log('[leaderboard-sync]', JSON.stringify(summary));
  return summary;
}

/** Re-derive top-group flags from current leaderboard ranks for recent Immortal matches. */
export async function recomputeTopFlags(db: Db): Promise<number> {
  const res = await db.execute(sql`
    update matches m set
      top1000_players = s.n1000,
      top1000 = s.n_top >= ${TOP_GROUP.minPlayers},
      strict_top1000 = s.n_strict1000 >= ${STRICT_TOP1000.minPlayers},
      strict_top500 = s.n_strict500 >= ${STRICT_TOP500.minPlayers}
    from (
      select mp.match_id,
        count(*) filter (where p.leaderboard_rank between 1 and 1000) as n1000,
        count(*) filter (where p.leaderboard_rank between 1 and ${TOP_GROUP.maxLeaderboardRank}) as n_top,
        count(*) filter (where p.leaderboard_rank between 1 and ${STRICT_TOP1000.maxLeaderboardRank}) as n_strict1000,
        count(*) filter (where p.leaderboard_rank between 1 and ${STRICT_TOP500.maxLeaderboardRank}) as n_strict500
      from match_players mp
      join matches mm on mm.id = mp.match_id
      left join players p on p.account_id = mp.account_id
      where mm.rank_tier >= ${IMMORTAL_RANK_TIER} and mm.start_time > now() - make_interval(days => ${RECOMPUTE_DAYS})
      group by mp.match_id
    ) s
    where m.id = s.match_id
      and (m.top1000_players, m.top1000, m.strict_top1000, m.strict_top500)
        is distinct from (s.n1000::smallint, s.n_top >= ${TOP_GROUP.minPlayers}, s.n_strict1000 >= ${STRICT_TOP1000.minPlayers}, s.n_strict500 >= ${STRICT_TOP500.minPlayers})
  `);
  return (res as unknown as { count?: number }).count ?? 0;
}
