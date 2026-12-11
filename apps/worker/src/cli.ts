// Run a job once without the queue:          pnpm job <job-name>
// Run a few iterations of an ingestion loop:  pnpm job loop:<loop-name> [iterations]
import { createDb } from '@dm/db';
import { jobs } from './jobs/index.ts';
import { createLoops, createServices } from './services.ts';

const [name, arg] = process.argv.slice(2);
const db = createDb();
const services = createServices();
try {
  if (name?.startsWith('loop:')) {
    const loops = createLoops(db, services);
    const loop = loops[name.slice(5)];
    if (!loop) throw new Error(`unknown loop; available: ${Object.keys(loops).join(', ')}`);
    for (let i = 0; i < (Number(arg) || 1); i++) {
      const res = await loop();
      console.log(`[${name}] iteration ${i + 1}:`, JSON.stringify(res.counts ?? {}));
    }
  } else {
    const job = jobs.find((j) => j.name === name);
    if (!job) throw new Error(`usage: pnpm job <${jobs.map((j) => j.name).join('|')}> | loop:<name> [n]`);
    const trigger = async (next: string) => { await jobs.find((j) => j.name === next)?.run(db, { trigger, services }); };
    await job.run(db, { trigger, services });
  }
} finally {
  await db.$close();
}
