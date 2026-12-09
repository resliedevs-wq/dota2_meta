/**
 * Prints the scripted item picks for some guides (no LLM call):
 *   npx tsx src/writer/picksPreview.ts <heroId>:<position> [...] [--grp top1000]
 */
import { createDb, guides, heroes, items, patches } from '@dm/db';
import type { GuideData } from '@dm/shared';
import { and, desc, eq } from 'drizzle-orm';
import { pickInfo, pickItems } from './picks.ts';
import { isSituationalItem } from './prompt.ts';

const args = process.argv.slice(2);
const grp = args.includes('--grp') ? args[args.indexOf('--grp') + 1]! : 'divine_plus';
const keys = args.filter((a) => /^\d+:\d$/.test(a)).map((a) => a.split(':').map(Number) as [number, number]);
const db = createDb(process.env.DATABASE_URL!);

const [latest] = await db.select({ major: patches.majorVersion }).from(patches).orderBy(desc(patches.releasedAt)).limit(1);
const itemRows = await db.select({ id: items.id, name: items.name, dname: items.dname, cost: items.cost, qual: items.qual, isRecipe: items.isRecipe, isNeutral: items.isNeutral, components: items.components }).from(items);
const ingredients = new Set(itemRows.flatMap((i) => i.components ?? []));
const info = pickInfo(itemRows, (r) => isSituationalItem(r, ingredients));
const dname = new Map(itemRows.map((i) => [i.id, i.dname ?? i.name]));
const heroName = new Map((await db.select({ id: heroes.id, n: heroes.localizedName }).from(heroes)).map((h) => [h.id, h.n]));

for (const [heroId, position] of keys) {
  const [row] = await db.select().from(guides).where(and(eq(guides.patch, latest!.major), eq(guides.grp, grp), eq(guides.heroId, heroId), eq(guides.position, position)));
  if (!row) { console.log(`${heroName.get(heroId)} ${position}: no guide`); continue; }
  const g = row.data as GuideData;
  const p = pickItems(g, info);
  const all = [...g.items.early, ...g.items.mid, ...g.items.late, ...(g.items.rare ?? [])];
  const fmt = (ids: number[]) => ids.map((id) => {
    const i = all.find((x) => x.itemId === id)!;
    return `${dname.get(id)} ${Math.round(i.share * 100)}%`;
  }).join(', ') || '—';
  console.log(`\n${heroName.get(heroId)} · position ${position} · ${g.games} games`);
  console.log(`  early:       ${fmt(p.early)}`);
  console.log(`  mid:         ${fmt(p.mid)}`);
  console.log(`  late:        ${fmt(p.late)}`);
  console.log(`  situational: ${[fmt(p.situational), p.gem ? `Gem (held ${Math.round(g.gem!.share * 100)}%)` : ''].filter((s) => s && s !== '—').join(', ') || '—'}`);
}
process.exit(0);
