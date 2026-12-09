// Run a job once, without the queue: `pnpm job <name>`
import { createDb } from '@dm/db';
import { jobs } from './jobs/index.ts';

const name = process.argv[2];
const job = jobs.find((j) => j.name === name);
if (!job) {
  console.error(`usage: pnpm job <${jobs.map((j) => j.name).join('|')}>`);
  process.exit(1);
}
const db = createDb();
try {
  const trigger = async (next: string) => { await jobs.find((j) => j.name === next)?.run(db, { trigger }); };
  await job.run(db, { trigger });
} finally {
  await db.$close();
}
