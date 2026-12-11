import { abilities, heroes, items, matches, matchPlayers, type Db } from '@dm/db';
import { and, eq, sql } from 'drizzle-orm';
import type { OpenDotaClient } from '../clients/opendota.ts';
import { discoveryReserve, msUntilQuotaReset } from '../lib/opendotaBudget.ts';
import { backfillWindowsLeft, BACKFILL_KEY, type BackfillState } from './backfill.ts';
import { HttpError } from '../lib/rateLimit.ts';
import { ROLE_PROFILES_ENABLED } from '@dm/shared';
import { odCastStats, type OdCastPlayer } from '../lib/transform.ts';
import { getState, mergeState } from '../lib/state.ts';
import type { LoopResult } from './runner.ts';

/** Paid lookups per UTC day on top of the spare free calls (≈ $0.0001 each); 0 = free calls only. */
const PAID_DAILY = Math.max(0, Number(process.env.OPENDOTA_PURCHASES_PAID_DAILY ?? 1000) || 0);
/** Leaderboard lookups' daily share of the free quota (see leaderboardSync). */
const LEADERBOARD_BUDGET = Number(process.env.OPENDOTA_DAILY_BUDGET) || 800;
/** OpenDota parses replays with a lag: look matches up once they're this old, and no older than MAX_AGE. */
const MIN_AGE = '48 hours';
const MAX_AGE = '12 days';
const BATCH = 10;

export const OD_PURCHASES_KEY = 'od-purchases';
interface State {
  day: string; calls: number; parsed: number; totalChecked: number; totalParsed: number;
  /** Paid lookups today outside a catch-up (capped at PAID_DAILY). */
  paid?: number;
  /** One-off catch-up (job od-catchup): lookups left that may go past the daily cap, unpaced. */
  catchupLeft?: number;
}
interface OdMatch {
  players?: ({ hero_id: number; isRadiant?: boolean; purchase_log?: { time: number; key: string }[] | null; ability_upgrades_arr?: number[] | null } & OdCastPlayer)[];
}

/**
 * Samples Divine+ matches (that STRATZ has parsed, so positions are known) and stores OpenDota's purchase
 * log (and skill order) for them: STRATZ's purchase list misses Bottle and items newer than its item data (7.42's Sabatons,
 * Skypiercer, …), OpenDota's replay parse has everything. Matches OpenDota hasn't parsed are skipped.
 * Calls: free ones while today's free quota has more left than discovery, the backfill and leaderboard
 * lookups still need; then up to PAID_DAILY paid ones. A catch-up (job od-catchup) uses paid calls only,
 * past those limits, until its budget is spent.
 */
export function createOdPurchases(db: Db, od: OpenDotaClient) {
  let itemIds = new Map<string, number>();
  let abilityIds = new Map<string, number>();
  let heroNames = new Map<number, string>();
  let itemsLoadedAt = 0;
  return async (): Promise<LoopResult> => {
    const started = Date.now();
    if (!od.hasKey) return { sleepMs: msUntilQuotaReset(), counts: { noKey: 1 } };
    const today = new Date().toISOString().slice(0, 10);
    const prev = await getState<State>(db, OD_PURCHASES_KEY);
    const st: State = prev && prev.day === today ? prev
      : { day: today, calls: 0, parsed: 0, paid: 0, totalChecked: prev?.totalChecked ?? 0, totalParsed: prev?.totalParsed ?? 0, catchupLeft: prev?.catchupLeft };
    const catchup = (st.catchupLeft ?? 0) > 0;
    // catchupLeft is never written from memory (od-catchup may change it meanwhile): only decremented in place.
    const save = () => { const { catchupLeft: _, ...rest } = st; return mergeState(db, OD_PURCHASES_KEY, rest); };
    if (catchup) od.allowPaid(BATCH);
    // Free calls other jobs still need today.
    const usage = await getState<{ day: string; used: number }>(db, 'opendota:usage');
    const reserve = discoveryReserve() + backfillWindowsLeft(await getState<BackfillState>(db, BACKFILL_KEY))
      + Math.max(0, LEADERBOARD_BUDGET - (usage?.day === today ? usage.used : 0));
    /** How the next call may be made: free, paid, or not at all (null). */
    const mode = (): 'free' | 'paid' | null => {
      if (catchup) return od.paidAvailable ? 'paid' : null;
      if (od.remainingDay > reserve) return 'free';
      return (st.paid ?? 0) < PAID_DAILY && od.paidAvailable ? 'paid' : null;
    };
    // Nothing allowed now: the reserve shrinks as the day goes on, so look again later.
    if (!mode()) return { sleepMs: 30 * 60_000, counts: { waitBudget: 1 } };

    if (Date.now() - itemsLoadedAt > 3600_000) {
      itemIds = new Map((await db.select({ id: items.id, name: items.name }).from(items)).map((i) => [i.name, i.id]));
      abilityIds = new Map((await db.select({ id: abilities.id, name: abilities.name }).from(abilities)).map((a) => [a.name, a.id]));
      heroNames = new Map((await db.select({ id: heroes.id, name: heroes.name }).from(heroes)).map((h) => [h.id, h.name]));
      itemsLoadedAt = Date.now();
    }
    const rows = await db.execute<{ id: string; duration_s: number }>(sql`
      select id, duration_s from matches
      where divine_plus and is_parsed and od_checked_at is null
        and start_time between now() - ${MAX_AGE}::interval and now() - ${MIN_AGE}::interval
      order by random() limit ${BATCH}`);
    if (!rows.length) return { sleepMs: 30 * 60_000, counts: { idle: 1 } };

    let checked = 0, parsed = 0, unknownKeys = 0, free = 0, paid = 0;
    for (const { id, duration_s: durationS } of rows) {
      const matchId = Number(id);
      const how = mode();
      if (!how) break;
      let m: OdMatch | null = null;
      try {
        if (how === 'free') free++;
        else { paid++; if (!catchup) st.paid = (st.paid ?? 0) + 1; }
        m = await od.get<OdMatch>(`/matches/${matchId}`, how === 'free' ? { paid: false } : { paidOnly: true });
      } catch (e) {
        // 404: unknown match. 5xx after the client's retries: give up on this match, so it isn't picked
        // (and paid for) again. Anything else (429, network) stops the batch and leaves it for later.
        if (!(e instanceof HttpError && (e.status === 404 || e.status >= 500))) { await save(); throw e; }
      }
      checked++;
      st.calls++;
      if (catchup) st.catchupLeft = await decrementCatchup(db);
      const players = (m?.players ?? []).filter((p) => p.purchase_log?.length);
      // Casts for disabler scores (see odCastStats), with STRATZ's skill times for ability levels.
      const skillRows = ROLE_PROFILES_ENABLED && players.length ? await db.select({ heroId: matchPlayers.heroId, ids: matchPlayers.skillAbilityIds, times: matchPlayers.skillTimes })
        .from(matchPlayers).where(eq(matchPlayers.matchId, matchId)) : [];
      const skillsOf = (heroId: number) => {
        const r = skillRows.find((x) => x.heroId === heroId);
        return (r?.ids ?? []).map((abilityId, i) => ({ abilityId, time: r?.times?.[i] ?? 0 }));
      };
      for (const p of players) {
        const enemies = new Set((m?.players ?? []).filter((q) => q.isRadiant !== p.isRadiant).map((q) => heroNames.get(q.hero_id) ?? ''));
        const casts = !ROLE_PROFILES_ENABLED || p.isRadiant == null ? {} : odCastStats(p, enemies, abilityIds, skillsOf(p.hero_id), durationS);
        const log = p.purchase_log!.filter((e) => {
          const ok = itemIds.has(e.key);
          if (!ok) unknownKeys++;
          return ok;
        });
        await db.update(matchPlayers)
          .set({
            odPurchaseItemIds: log.map((e) => itemIds.get(e.key)!), odPurchaseTimes: log.map((e) => Math.round(e.time)),
            // The skill order too: a fallback where STRATZ's is missing (a hero it doesn't know yet).
            ...(p.ability_upgrades_arr?.length ? { odSkillAbilityIds: p.ability_upgrades_arr.filter((id) => id > 0) } : {}),
            ...casts,
          })
          .where(and(eq(matchPlayers.matchId, matchId), eq(matchPlayers.heroId, p.hero_id)));
      }
      const ok = players.length >= 8; // a parsed match has a log for (nearly) every player
      if (ok) { parsed++; st.parsed++; st.totalParsed++; }
      st.totalChecked++;
      await db.update(matches).set({ odCheckedAt: new Date(), odParsed: ok }).where(eq(matches.id, matchId));
      await save();
      if (catchup && !st.catchupLeft) break;
    }
    // A short pause between batches leaves room in the client's queue for discovery's calls.
    return { sleepMs: Math.max(0, 5_000 - (Date.now() - started)), counts: { checked, parsed, free, paid, unknownKeys } };
  };
}

/** Takes one lookup off the catch-up budget in the database; returns what's left. */
async function decrementCatchup(db: Db) {
  const [row] = await db.execute<{ n: number }>(sql`
    update sync_state set value = jsonb_set(value, '{catchupLeft}', to_jsonb(greatest(0, coalesce((value->>'catchupLeft')::int, 0) - 1))), updated_at = now()
    where key = ${OD_PURCHASES_KEY} returning (value->>'catchupLeft')::int as n`);
  return row?.n ?? 0;
}

/**
 * Starts a one-off catch-up: `calls` paid lookups past the daily limits, as fast as the client allows;
 * it stops by itself when spent. ≈ $0.0001 per lookup. Replaces any catch-up still running.
 */
export async function startOdCatchup(db: Db, calls: number) {
  if (!Number.isInteger(calls) || calls < 0) throw new Error('set OD_CATCHUP_CALLS to the number of paid lookups (e.g. 10000 ≈ $1)');
  const [row] = await db.execute<{ n: number }>(sql`
    select count(*)::int as n from matches
    where divine_plus and is_parsed and od_checked_at is null
      and start_time between now() - ${MAX_AGE}::interval and now() - ${MIN_AGE}::interval`);
  await mergeState(db, OD_PURCHASES_KEY, { catchupLeft: calls });
  return { catchupCalls: calls, eligibleNow: row?.n ?? 0 };
}
