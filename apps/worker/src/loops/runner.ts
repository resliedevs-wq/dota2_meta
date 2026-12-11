import type { Db } from '@dm/db';
import { mergeState } from '../lib/state.ts';
import { sleep } from '../lib/rateLimit.ts';

export interface LoopResult {
  /** How long to wait before the next iteration. */
  sleepMs: number;
  /** Counters added to the loop's health record, e.g. { fetched: 100 }. */
  counts?: Record<string, number>;
}

/**
 * Runs an iteration function forever. Errors are logged and recorded in sync_state
 * (`loop:<name>`), then the loop backs off and continues.
 */
export function runLoop(db: Db, name: string, iterate: () => Promise<LoopResult>, isStopped: () => boolean) {
  const totals: Record<string, number> = {};
  let failures = 0;
  return (async () => {
    while (!isStopped()) {
      let wait: number;
      try {
        const res = await iterate();
        for (const [k, v] of Object.entries(res.counts ?? {})) totals[k] = (totals[k] ?? 0) + v;
        failures = 0;
        await mergeState(db, `loop:${name}`, { lastOkAt: new Date().toISOString(), totals, lastCounts: res.counts ?? {} });
        wait = res.sleepMs;
      } catch (err) {
        failures++;
        const message = err instanceof Error ? err.message : String(err);
        console.error(`[${name}] error (#${failures}):`, message);
        await mergeState(db, `loop:${name}`, { lastError: message, lastErrorAt: new Date().toISOString() }).catch(() => {});
        wait = Math.min(15 * 60_000, 15_000 * 2 ** Math.min(failures - 1, 6));
      }
      // Sleep in small steps so shutdown is quick.
      for (let t = 0; t < wait && !isStopped(); t += 1000) await sleep(Math.min(1000, wait - t));
    }
  })();
}
