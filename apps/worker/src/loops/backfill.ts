import { patches, pendingMatches, type Db } from '@dm/db';
import { desc, eq, sql } from 'drizzle-orm';
import type { OpenDotaClient } from '../clients/opendota.ts';
import { discoverWindow } from '../lib/discovery.ts';
import { discoveryReserve, msUntilQuotaReset } from '../lib/opendotaBudget.ts';
import { getState, setState } from '../lib/state.ts';
import type { LoopResult } from './runner.ts';

export const BACKFILL_KEY = 'backfill';
const WINDOW_S = 3600;
/** Keep unscreened history small; it is only screened with spare STRATZ budget. */
const MAX_PENDING = 5_000;

/** Hour windows the backfill still has to read (each is one OpenDota call). */
export const backfillWindowsLeft = (s: BackfillState | undefined) => (!s || s.done ? 0 : Math.ceil((s.upper - s.from) / WINDOW_S));

export interface BackfillState {
  fromVersion: string;
  /** Oldest match start time to include (unix s) — the patch release. */
  from: number;
  /** History still to do: matches that started in [from, upper). Read newest hour first. */
  upper: number;
  /** Where the backfill started (for progress). */
  to: number;
  found: number;
  queued: number;
  done: boolean;
  startedAt: string;
}

/**
 * Plans the history backfill once: from the newest patch release (e.g. 7.42a) up to now.
 * Later runs are no-ops; delete the `backfill` sync_state row to plan again.
 */
export async function planBackfill(db: Db): Promise<BackfillState | null> {
  const existing = await getState<BackfillState>(db, BACKFILL_KEY);
  if (existing) return existing;
  const [patch] = await db.select({ version: patches.version, releasedAt: patches.releasedAt }).from(patches).orderBy(desc(patches.releasedAt)).limit(1);
  if (!patch) return null;
  const now = Math.floor(Date.now() / 1000);
  const state: BackfillState = {
    fromVersion: patch.version, from: Math.floor(patch.releasedAt.getTime() / 1000), upper: now, to: now,
    found: 0, queued: 0, done: false, startedAt: new Date().toISOString(),
  };
  await setState(db, BACKFILL_KEY, state);
  console.log(`[backfill] planned: matches since ${patch.version} (${patch.releasedAt.toISOString()})`);
  return state;
}

/** History mode of discovery: one hour per iteration, newest first, only with spare budget. */
export function createBackfill(db: Db, od: OpenDotaClient) {
  return async (): Promise<LoopResult> => {
    const state = await getState<BackfillState>(db, BACKFILL_KEY);
    if (!state || state.done) return { sleepMs: 10 * 60_000 };
    if (od.exhausted) return { sleepMs: msUntilQuotaReset(), counts: { waitOpenDota: 1 } };
    // Free calls are kept back for live discovery until the reset; with a paid key the backfill carries on.
    if (od.remainingDay <= discoveryReserve() && !od.paidAvailable) return { sleepMs: 30 * 60_000, counts: { waitOpenDota: 1 } };
    const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(pendingMatches).where(eq(pendingMatches.backfill, true));
    if (n >= MAX_PENDING) return { sleepMs: 2 * 60_000, counts: { waitScreen: 1 } };

    const lower = Math.max(state.from, state.upper - WINDOW_S);
    const res = await discoverWindow(db, od, lower, state.upper, true);
    state.found += res.found;
    state.queued += res.queued;
    state.upper = lower;
    if (lower <= state.from) {
      state.done = true;
      console.log(`[backfill] all windows read (${state.found} candidates, ${state.queued} new)`);
    }
    await setState(db, BACKFILL_KEY, state);
    return { sleepMs: 5_000, counts: { found: res.found, queued: res.queued } };
  };
}
