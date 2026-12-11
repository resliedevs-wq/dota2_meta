import type { Db } from '@dm/db';
import type { Services } from '../services.ts';
import { buildGuides } from '../guides/buildGuides.ts';
import { aggregate } from './aggregate.ts';
import { leaderboardSync } from './leaderboardSync.ts';
import { patchWatch } from './patchWatch.ts';
import { prune } from './prune.ts';
import { syncBigNames } from './syncBigNames.ts';
import { planBackfill } from '../loops/backfill.ts';
import { syncConstants } from './syncConstants.ts';
import { ROLE_PROFILES_ENABLED } from '@dm/shared';
import { syncDisables } from './syncDisables.ts';
import { watchdog } from './watchdog.ts';
import { writeGuides } from '../writer/writeGuides.ts';
import { renderInfographics } from './renderInfographics.ts';
import { startOdCatchup } from '../loops/odPurchases.ts';
import { requeueDropped } from '../lib/discovery.ts';

export interface JobContext {
  trigger: (name: string) => Promise<void>;
  services: Services;
}

export interface JobDef {
  name: string;
  /** cron in UTC; undefined = only triggered by other jobs or by hand */
  cron?: string;
  run: (db: Db, ctx: JobContext) => Promise<unknown>;
  /** CLI only (`pnpm job <name>`): the worker never schedules or runs it. */
  manual?: boolean;
}

export const jobs: JobDef[] = [
  {
    name: 'patch-watch',
    cron: '*/15 * * * *',
    run: async (db, ctx) => {
      const res = await patchWatch(db);
      // New patch → refresh hero/item/ability data (dotaconstants lags a little; the 6-hourly sync catches up).
      if (res.newPatches.length) {
        await ctx.trigger('sync-constants');
        if (ROLE_PROFILES_ENABLED) await ctx.trigger('sync-disables');
      }
      return res;
    },
  },
  { name: 'sync-constants', cron: '0 */6 * * *', run: (db) => syncConstants(db) },
  // Disable kinds and durations per ability (Valve datafeed), for disabler scores.
  // Manual-only while role profiles are postponed (ROLE_PROFILES_ENABLED).
  { name: 'sync-disables', ...(ROLE_PROFILES_ENABLED ? { cron: '15 4 * * *' } : { manual: true }), run: (db) => syncDisables(db) },
  { name: 'sync-big-names', cron: '5 5 * * *', run: (db, ctx) => syncBigNames(db, ctx.services.opendota) },
  { name: 'leaderboard-sync', cron: '*/30 * * * *', run: (db, ctx) => leaderboardSync(db, ctx.services.opendota) },
  {
    // Every 15 minutes: rebuild aggregates for the current patch, then regenerate its guides.
    name: 'aggregate',
    cron: '*/15 * * * *',
    run: async (db) => {
      const built = await aggregate(db);
      for (const patch of built) await buildGuides(db, patch);
      return built;
    },
  },
  // LLM guide text via the local magpie gateway; capped per run and per day (see writer/writeGuides.ts).
  // Then the infographics of new or rewritten guides (and all of them after an INFOGRAPHIC_VERSION bump).
  {
    name: 'write-guides',
    cron: '20,50 * * * *',
    run: async (db) => ({ ...(await writeGuides(db)), infographics: await renderInfographics(db) }),
  },
  { name: 'render-infographics', run: (db) => renderInfographics(db) },
  { name: 'watchdog', cron: '*/10 * * * *', run: (db) => watchdog(db) },
  { name: 'prune', cron: '40 3 * * *', run: (db) => prune(db) },
  // Runs at startup (no cron): plans the history backfill once; later runs are no-ops.
  { name: 'backfill-plan', run: (db) => planBackfill(db) },
  // One-off paid OpenDota purchase-log catch-up: OD_CATCHUP_CALLS lookups (required).
  {
    // REQUEUE_FROM / REQUEUE_TO (ISO times): re-screen matches dropped in that window (e.g. STRATZ was hours behind).
    name: 'requeue-dropped', manual: true,
    run: (db, ctx) => {
      const from = Date.parse(process.env.REQUEUE_FROM ?? '') / 1000;
      const to = Date.parse(process.env.REQUEUE_TO ?? '') / 1000;
      if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from || to - from > 3 * 86400) throw new Error('set REQUEUE_FROM and REQUEUE_TO (ISO, at most 3 days apart)');
      return requeueDropped(db, ctx.services.opendota, from, to);
    },
  },
  { name: 'od-catchup', manual: true, run: (db) => startOdCatchup(db, Number(process.env.OD_CATCHUP_CALLS)) },
];
