// Print the writer prompt for one guide:  pnpm --filter @dm/worker exec tsx src/writer/preview.ts <heroId> [position]
import { createDb, guides, patches } from '@dm/db';
import type { GuideData } from '@dm/shared';
import { and, desc, eq } from 'drizzle-orm';
import { buildUserPrompt, SYSTEM_PROMPT } from './prompt.ts';
import { loadContext } from './writeGuides.ts';

const [heroId, position = '0'] = process.argv.slice(2).map(Number) as [number, number?];
const db = createDb();
try {
  const [p] = await db.select({ major: patches.majorVersion }).from(patches).orderBy(desc(patches.releasedAt)).limit(1);
  const [g] = await db.select().from(guides).where(and(eq(guides.patch, p!.major), eq(guides.heroId, heroId), eq(guides.position, Number(position))));
  if (!g) throw new Error('no such guide');
  const all = await db.select().from(guides).where(eq(guides.patch, p!.major));
  const ctx = (await loadContext(db, p!.major, [heroId], all)).forGuide(g.data as GuideData, g.lowSample);
  console.log(SYSTEM_PROMPT, '\n\n=====\n');
  console.log(buildUserPrompt(g.data as GuideData, ctx));
} finally { await db.$close(); }
