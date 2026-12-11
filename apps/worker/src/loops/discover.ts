import type { Db } from '@dm/db';
import type { OpenDotaClient } from '../clients/opendota.ts';
import { discoverWindow } from '../lib/discovery.ts';
import { msUntilQuotaReset } from '../lib/opendotaBudget.ts';
import { getState, mergeState } from '../lib/state.ts';
import type { LoopResult } from './runner.ts';

/** Matches show up in OpenDota a little after they end; look back far enough to catch long games. */
const LOOKBACK_S = 4 * 3600;
const EVERY_MS = 10 * 60_000;
/** After an outage, catch up on at most this much (older history is the backfill's job). */
const MAX_CATCHUP_S = 3 * 86_400;
/** Catch-up reads at most this much per call. */
const CHUNK_S = 6 * 3600;

interface DiscoverState { lastRunAt?: string; newestStart?: string; coveredTo?: number }

/**
 * Live discovery: every 10 minutes, queue new EU ranked candidates. `coveredTo` is the time up to which
 * every match has been read (now − lookback after a normal run); after an outage (e.g. the OpenDota
 * quota ran out) the loop reads forward from there in chunks until it is current again.
 */
export function createDiscover(db: Db, od: OpenDotaClient) {
  return async (): Promise<LoopResult> => {
    if (od.exhausted) return { sleepMs: msUntilQuotaReset(), counts: { waitOpenDota: 1 } };
    const now = Math.floor(Date.now() / 1000);
    const st = (await getState<DiscoverState>(db, 'discover')) ?? {};
    const covered = st.coveredTo ?? (st.lastRunAt ? Math.floor(Date.parse(st.lastRunAt) / 1000) - LOOKBACK_S : now - LOOKBACK_S);
    const from = Math.max(covered, now - MAX_CATCHUP_S);
    const to = Math.min(now + 60, from + CHUNK_S);
    const res = await discoverWindow(db, od, from, to, false);
    const coveredTo = Math.min(to, now - LOOKBACK_S);
    const catchingUp = to < now;
    await mergeState(db, 'discover', {
      lastRunAt: new Date().toISOString(),
      coveredTo,
      ...(res.newestStart ? { newestStart: new Date(res.newestStart * 1000).toISOString() } : {}),
    });
    return { sleepMs: catchingUp ? 5_000 : EVERY_MS, counts: { found: res.found, queued: res.queued, ...(catchingUp ? { catchUp: 1 } : {}) } };
  };
}
