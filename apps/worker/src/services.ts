import type { Db } from '@dm/db';
import { OpenDotaClient } from './clients/opendota.ts';
import { SteamClient } from './clients/steam.ts';
import { StratzClient } from './clients/stratz.ts';
import { config } from './config.ts';
import { PatchResolver } from './lib/patches.ts';
import { createStratzDetails } from './loops/stratzDetails.ts';
import { createStratzScreen } from './loops/stratzScreen.ts';
import { createSteamIngest } from './loops/steamIngest.ts';
import type { LoopResult } from './loops/runner.ts';

export interface Services {
  opendota: OpenDotaClient;
  steam?: SteamClient;
  stratz?: StratzClient;
}

export function createServices(): Services {
  const steamKey = config.steamApiKey();
  const stratzToken = config.stratzToken();
  return {
    opendota: new OpenDotaClient(),
    steam: steamKey ? new SteamClient(steamKey) : undefined,
    stratz: stratzToken ? new StratzClient(stratzToken) : undefined,
  };
}

/** The continuous ingestion loops (only those whose API credentials are configured). */
export function createLoops(db: Db, s: Services): Record<string, () => Promise<LoopResult>> {
  const loops: Record<string, () => Promise<LoopResult>> = {};
  if (s.steam) loops['steam-ingest'] = createSteamIngest(db, s.steam, s.opendota);
  else console.warn('[worker] STEAM_API_KEY_FILE not set: steam-ingest disabled');
  if (s.stratz) {
    const patches = new PatchResolver(db);
    loops['stratz-screen'] = createStratzScreen(db, s.stratz, patches);
    loops['stratz-details'] = createStratzDetails(db, s.stratz);
  } else console.warn('[worker] STRATZ_TOKEN_FILE not set: stratz loops disabled');
  return loops;
}
