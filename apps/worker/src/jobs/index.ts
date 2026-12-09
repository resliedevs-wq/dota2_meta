import type { Db } from '@dm/db';
import type { Services } from '../services.ts';
import { leaderboardSync } from './leaderboardSync.ts';
import { patchWatch } from './patchWatch.ts';
import { syncConstants } from './syncConstants.ts';

export interface JobContext {
  trigger: (name: string) => Promise<void>;
  services: Services;
}

export interface JobDef {
  name: string;
  /** cron in UTC; undefined = only triggered by other jobs or by hand */
  cron?: string;
  run: (db: Db, ctx: JobContext) => Promise<unknown>;
}

export const jobs: JobDef[] = [
  {
    name: 'patch-watch',
    cron: '*/15 * * * *',
    run: async (db, ctx) => {
      const res = await patchWatch(db);
      // New patch → refresh hero/item/ability data (dotaconstants lags a little; the 6-hourly sync catches up).
      if (res.newPatches.length) await ctx.trigger('sync-constants');
      return res;
    },
  },
  { name: 'sync-constants', cron: '0 */6 * * *', run: (db) => syncConstants(db) },
  { name: 'leaderboard-sync', cron: '*/30 * * * *', run: (db, ctx) => leaderboardSync(db, ctx.services.opendota) },
];
