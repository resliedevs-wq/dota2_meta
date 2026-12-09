import type { Db } from '@dm/db';
import { OpenDotaClient } from './clients/opendota.ts';
import { StratzClient } from './clients/stratz.ts';
import { config } from './config.ts';
import { PatchResolver } from './lib/patches.ts';
import { createStratzDetails } from './loops/stratzDetails.ts';
import { createStratzScreen } from './loops/stratzScreen.ts';
import { createBackfill } from './loops/backfill.ts';
import { createDiscover } from './loops/discover.ts';
import { createOdPurchases } from './loops/odPurchases.ts';
import type { LoopResult } from './loops/runner.ts';

export interface Services {
  opendota: OpenDotaClient;
  stratz?: StratzClient;
}

export function createServices(): Services {
  const stratzToken = config.stratzToken();
  return {
    opendota: new OpenDotaClient(),
    stratz: stratzToken ? new StratzClient(stratzToken) : undefined,
  };
}

/** The continuous ingestion loops (only those whose API credentials are configured). */
export function createLoops(db: Db, s: Services): Record<string, () => Promise<LoopResult>> {
  const loops: Record<string, () => Promise<LoopResult>> = {};
  if (s.stratz) {
    // Discovery only makes sense when STRATZ can rank what it finds.
    loops['discover'] = createDiscover(db, s.opendota);
    loops['backfill'] = createBackfill(db, s.opendota);
    const patches = new PatchResolver(db);
    loops['stratz-screen'] = createStratzScreen(db, s.stratz, patches);
    loops['stratz-details'] = createStratzDetails(db, s.stratz);
    // OpenDota purchase logs for a sample of matches (needs the paid key: the free quota goes to discovery).
    if (s.opendota.hasKey) loops['od-purchases'] = createOdPurchases(db, s.opendota);
  } else console.warn('[worker] STRATZ_TOKEN_FILE not set: collection loops disabled');
  return loops;
}
