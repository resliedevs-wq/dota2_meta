// Long-running worker: scheduled jobs through pg-boss (queue stored in Postgres) plus the
// continuous ingestion loops (OpenDota discovery → STRATZ rank screen → STRATZ match details).
import { createDb } from '@dm/db';
import { PgBoss } from 'pg-boss';
import { config } from './config.ts';
import { jobs } from './jobs/index.ts';
import { runLoop } from './loops/runner.ts';
import { createLoops, createServices } from './services.ts';

const db = createDb(config.databaseUrl);
const services = createServices();
const boss = new PgBoss(config.databaseUrl);
boss.on('error', (err) => console.error('[pg-boss]', err));
await boss.start();

const trigger = async (name: string) => { await boss.send(name, {}, { singletonKey: name }); };

// Manual jobs (e.g. a paid catch-up) only ever run from the CLI, never from the worker.
const workerJobs = jobs.filter((j) => !j.manual);
for (const job of workerJobs) {
  await boss.createQueue(job.name);
  if (job.cron) await boss.schedule(job.name, job.cron, {}, { tz: 'UTC' });
  await boss.work(job.name, async () => {
    const started = Date.now();
    try {
      await job.run(db, { trigger, services });
      console.log(`[worker] ${job.name} ok in ${Math.round((Date.now() - started) / 1000)}s`);
    } catch (err) {
      console.error(`[worker] ${job.name} failed:`, err);
      throw err; // let pg-boss record the failure and retry
    }
  });
}

// Run the scheduled jobs once at startup so a fresh install has data immediately.
for (const job of workerJobs) await trigger(job.name);

let stopping = false;
const loops = createLoops(db, services);
const running = Object.entries(loops).map(([name, iterate]) => runLoop(db, name, iterate, () => stopping));
console.log(`[worker] jobs: ${workerJobs.map((j) => `${j.name}${j.cron ? ` (${j.cron})` : ''}`).join(', ')}; loops: ${Object.keys(loops).join(', ') || 'none'}`);

const shutdown = async () => {
  if (stopping) return;
  stopping = true;
  console.log('[worker] shutting down…');
  await Promise.all(running);
  await boss.stop({ graceful: true });
  await db.$close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
