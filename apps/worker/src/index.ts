// Long-running worker: schedules and runs jobs through pg-boss (job queue stored in Postgres).
import { createDb } from '@dm/db';
import { PgBoss } from 'pg-boss';
import { config } from './config.ts';
import { jobs } from './jobs/index.ts';

const db = createDb(config.databaseUrl);
const boss = new PgBoss(config.databaseUrl);
boss.on('error', (err) => console.error('[pg-boss]', err));
await boss.start();

const trigger = async (name: string) => { await boss.send(name, {}, { singletonKey: name }); };

for (const job of jobs) {
  await boss.createQueue(job.name);
  if (job.cron) await boss.schedule(job.name, job.cron, {}, { tz: 'UTC' });
  await boss.work(job.name, async () => {
    const started = Date.now();
    try {
      await job.run(db, { trigger });
      console.log(`[worker] ${job.name} ok in ${Math.round((Date.now() - started) / 1000)}s`);
    } catch (err) {
      console.error(`[worker] ${job.name} failed:`, err);
      throw err; // let pg-boss record the failure and retry
    }
  });
}

// Run everything once at startup so a fresh install has data immediately.
for (const job of jobs) await trigger(job.name);
console.log(`[worker] running: ${jobs.map((j) => `${j.name}${j.cron ? ` (${j.cron})` : ''}`).join(', ')}`);

const shutdown = async () => {
  await boss.stop({ graceful: true });
  await db.$close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
