import type { Db } from '@dm/db';
import type { OpenDotaClient } from '../clients/opendota.ts';
import { discoverWindow } from '../lib/discovery.ts';
import { mergeState } from '../lib/state.ts';
import type { LoopResult } from './runner.ts';

/** Matches show up in OpenDota a little after they end; look back far enough to catch long games. */
const LOOKBACK_S = 4 * 3600;
const EVERY_MS = 10 * 60_000;

/** Live discovery: every 10 minutes, queue new EU ranked candidates from the last few hours. */
export function createDiscover(db: Db, od: OpenDotaClient) {
  return async (): Promise<LoopResult> => {
    const now = Math.floor(Date.now() / 1000);
    const res = await discoverWindow(db, od, now - LOOKBACK_S, now + 60, false);
    await mergeState(db, 'discover', {
      lastRunAt: new Date().toISOString(),
      ...(res.newestStart ? { newestStart: new Date(res.newestStart * 1000).toISOString() } : {}),
    });
    return { sleepMs: EVERY_MS, counts: { found: res.found, queued: res.queued } };
  };
}
