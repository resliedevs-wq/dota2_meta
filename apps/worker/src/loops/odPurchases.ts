import { items, matches, matchPlayers, type Db } from '@dm/db';
import { and, eq, sql } from 'drizzle-orm';
import type { OpenDotaClient } from '../clients/opendota.ts';
import { discoveryReserve, msUntilQuotaReset } from '../lib/opendotaBudget.ts';
import { HttpError } from '../lib/rateLimit.ts';
import { getState, setState } from '../lib/state.ts';
import type { LoopResult } from './runner.ts';

/** OpenDota match lookups per UTC day for the purchase sample (≈ $0.0001 each once the free quota is spent). */
const DAILY = Number(process.env.OPENDOTA_PURCHASES_DAILY) || 3000;
/** OpenDota parses replays with a lag: look matches up once they're this old, and no older than MAX_AGE. */
const MIN_AGE = '48 hours';
const MAX_AGE = '12 days';
const BATCH = 10;

export const OD_PURCHASES_KEY = 'od-purchases';
interface State { day: string; calls: number; parsed: number; totalChecked: number; totalParsed: number }
interface OdMatch { players?: { hero_id: number; purchase_log?: { time: number; key: string }[] | null }[] }

/**
 * Samples Divine+ matches (that STRATZ has parsed, so positions are known) and stores OpenDota's purchase
 * log for them: STRATZ's purchase list misses Bottle and items newer than its item data (7.42's Sabatons,
 * Skypiercer, …), OpenDota's replay parse has everything. Matches OpenDota hasn't parsed are skipped.
 * Calls are spread over the day (DAILY per UTC day) and never eat the free calls live discovery needs.
 */
export function createOdPurchases(db: Db, od: OpenDotaClient) {
  let itemIds = new Map<string, number>();
  let itemsLoadedAt = 0;
  return async (): Promise<LoopResult> => {
    const started = Date.now();
    if (od.exhausted) return { sleepMs: msUntilQuotaReset(), counts: { waitOpenDota: 1 } };
    if (!od.paidAvailable && od.remainingDay <= discoveryReserve() + 50) return { sleepMs: 30 * 60_000, counts: { waitOpenDota: 1 } };
    const today = new Date().toISOString().slice(0, 10);
    const prev = await getState<State>(db, OD_PURCHASES_KEY);
    const st: State = prev && prev.day === today ? prev : { day: today, calls: 0, parsed: 0, totalChecked: prev?.totalChecked ?? 0, totalParsed: prev?.totalParsed ?? 0 };
    if (st.calls >= DAILY) return { sleepMs: msUntilQuotaReset(), counts: { dailyCap: 1 } };

    if (Date.now() - itemsLoadedAt > 3600_000) {
      itemIds = new Map((await db.select({ id: items.id, name: items.name }).from(items)).map((i) => [i.name, i.id]));
      itemsLoadedAt = Date.now();
    }
    const rows = await db.execute<{ id: string }>(sql`
      select id from matches
      where divine_plus and is_parsed and od_checked_at is null
        and start_time between now() - ${MAX_AGE}::interval and now() - ${MIN_AGE}::interval
      order by random() limit ${BATCH}`);
    if (!rows.length) return { sleepMs: 30 * 60_000, counts: { idle: 1 } };

    let checked = 0, parsed = 0, unknownKeys = 0;
    for (const { id } of rows) {
      const matchId = Number(id);
      let m: OdMatch | null = null;
      try {
        m = await od.get<OdMatch>(`/matches/${matchId}`);
      } catch (e) {
        // 404: unknown match. 5xx after the client's retries: give up on this match, so it isn't picked
        // (and paid for) again. Anything else (429, network) stops the batch and leaves it for later.
        if (!(e instanceof HttpError && (e.status === 404 || e.status >= 500))) { await setState(db, OD_PURCHASES_KEY, st); throw e; }
      }
      checked++;
      st.calls++;
      const players = (m?.players ?? []).filter((p) => p.purchase_log?.length);
      for (const p of players) {
        const log = p.purchase_log!.filter((e) => {
          const ok = itemIds.has(e.key);
          if (!ok) unknownKeys++;
          return ok;
        });
        await db.update(matchPlayers)
          .set({ odPurchaseItemIds: log.map((e) => itemIds.get(e.key)!), odPurchaseTimes: log.map((e) => Math.round(e.time)) })
          .where(and(eq(matchPlayers.matchId, matchId), eq(matchPlayers.heroId, p.hero_id)));
      }
      const ok = players.length >= 8; // a parsed match has a log for (nearly) every player
      if (ok) { parsed++; st.parsed++; st.totalParsed++; }
      st.totalChecked++;
      await db.update(matches).set({ odCheckedAt: new Date(), odParsed: ok }).where(eq(matches.id, matchId));
      await setState(db, OD_PURCHASES_KEY, st);
      if (st.calls >= DAILY) break;
    }
    // Spread the day's calls evenly.
    const pace = (checked * 86_400_000) / DAILY;
    return { sleepMs: Math.max(0, pace - (Date.now() - started)), counts: { checked, parsed, unknownKeys } };
  };
}
