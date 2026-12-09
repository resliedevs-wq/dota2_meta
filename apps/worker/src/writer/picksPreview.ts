/**
 * Prints the scripted item picks for some guides (no LLM call):
 *   npx tsx src/writer/picksPreview.ts <heroId>:<position> [...] [--grp top1000] [--od]
 * --od also builds the items from the OpenDota purchase-log sample (whatever its size, without touching
 * the live tables) and prints both, to check that source before the site switches to it.
 */
import { aggHeroDuration, createDb, guides, heroes, items, patches } from '@dm/db';
import { isCoreItem, type GuideData } from '@dm/shared';
import { and, desc, eq, sql } from 'drizzle-orm';
import { buildGuide, type GuideInput } from '../guides/buildGuide.ts';
import { pickInfo, pickItems } from './picks.ts';
import { isSituationalItem } from './prompt.ts';

const args = process.argv.slice(2);
const grp = args.includes('--grp') ? args[args.indexOf('--grp') + 1]! : 'divine_plus';
const withOd = args.includes('--od');
const keys = args.filter((a) => /^\d+:\d$/.test(a)).map((a) => a.split(':').map(Number) as [number, number]);
const db = createDb(process.env.DATABASE_URL!);

const [latest] = await db.select({ major: patches.majorVersion }).from(patches).orderBy(desc(patches.releasedAt)).limit(1);
const patch = latest!.major;
const itemRows = await db.select({ id: items.id, name: items.name, dname: items.dname, cost: items.cost, qual: items.qual, isRecipe: items.isRecipe, isNeutral: items.isNeutral, components: items.components }).from(items);
const ingredients = new Set(itemRows.flatMap((i) => i.components ?? []));
const info = pickInfo(itemRows, (r) => isSituationalItem(r, ingredients));
const dname = new Map(itemRows.map((i) => [i.id, i.dname ?? i.name]));
const coreIds = `{${itemRows.filter(isCoreItem).map((i) => i.id).join(',')}}`;
const heroName = new Map((await db.select({ id: heroes.id, n: heroes.localizedName }).from(heroes)).map((h) => [h.id, h.n]));
const grpCol = sql.raw(grp === 'top1000' ? 'm.top1000' : 'm.divine_plus');

/** The guide's items and starting sets rebuilt from the OpenDota purchase logs (same rules as aggregate). */
async function fromOpenDota(g: GuideData): Promise<GuideData> {
  const where = sql`m.od_parsed and p.od_purchase_item_ids is not null and ${grpCol} and pa.major_version = ${patch}
    and not m.has_leaver and m.duration_s >= 600 and p.hero_id = ${g.heroId} and (${g.position} = 0 or p.position = ${g.position})`;
  const from = sql`from match_players p join matches m on m.id = p.match_id join patches pa on pa.id = m.patch_id`;
  const [[n], itemAgg, sets, durations] = await Promise.all([
    db.execute<{ n: number }>(sql`select count(*)::int as n ${from} where ${where}`),
    db.execute<{ slot: 'early' | 'mid' | 'late'; item_id: number; games: number; wins: number; median: number }>(sql`
      select case when t <= 900 then 'early' when t <= 1800 then 'mid' else 'late' end as slot, item as item_id,
        count(*)::int as games, (count(*) filter (where win))::int as wins, percentile_disc(0.5) within group (order by t) as median
      from (
        select p.match_id, p.slot, p.win, u.item, min(u.t) as t ${from}
        cross join lateral unnest(p.od_purchase_item_ids, p.od_purchase_times) as u(item, t)
        where ${where} and u.t > 0 and u.item = any(${coreIds}::int[])
        group by 1, 2, 3, 4
      ) f group by 1, 2 having count(*) >= 3`),
    db.execute<{ items: number[]; games: number; wins: number }>(sql`
      select s.items, count(*)::int as games, (count(*) filter (where p.win))::int as wins ${from}
      cross join lateral (select array_agg(u.item order by u.item) as items from unnest(p.od_purchase_item_ids, p.od_purchase_times) as u(item, t) where u.t <= 0) s
      where ${where} and s.items is not null group by 1 having count(*) >= 3`),
    db.select().from(aggHeroDuration).where(and(eq(aggHeroDuration.patch, patch), eq(aggHeroDuration.grp, grp), eq(aggHeroDuration.heroId, g.heroId), eq(aggHeroDuration.position, g.position))),
  ]);
  const wins = Math.round(g.winRate * g.games);
  const hero = { games: g.games, wins, parsedGames: n!.n, laneGames: 0, laneWins: 0, laneDraws: 0, bans: 0 };
  const input: GuideInput = {
    patch, grp: grp as GuideInput['grp'], heroId: g.heroId, position: g.position, hero, heroAll: hero, groupMatches: 1,
    durations, items: [...itemAgg].map((r) => ({ slot: r.slot, itemId: r.item_id, games: r.games, wins: r.wins, medianTimeS: r.median })),
    gemHeld: g.gem ? { games: g.gem.games, wins: Math.round(g.gem.winRate * g.gem.games) } : null,
    startSets: [...sets], builds: [], abilityPoints: [], talents: [], talentTiers: [], pairs: [], heroWinRates: new Map(), lane: [],
  };
  const built = buildGuide(input);
  return { ...g, parsedGames: hero.parsedGames, items: built.items, startingItems: built.startingItems };
}

function print(label: string, g: GuideData) {
  const p = pickItems(g, info);
  const all = [...g.items.early, ...g.items.mid, ...g.items.late, ...(g.items.rare ?? [])];
  const fmt = (ids: number[]) => ids.map((id) => {
    const i = all.find((x) => x.itemId === id)!;
    return `${dname.get(id)} ${Math.round(i.share * 100)}%`;
  }).join(', ') || '—';
  const start = g.startingItems[0];
  console.log(`  [${label}] ${g.parsedGames} games with item timings`);
  console.log(`    start:       ${start ? `${start.items.map((id) => dname.get(id)).join(', ')} (${Math.round(start.share * 100)}%)` : '—'}`);
  console.log(`    early:       ${fmt(p.early)}`);
  console.log(`    mid:         ${fmt(p.mid)}`);
  console.log(`    late:        ${fmt(p.late)}`);
  console.log(`    situational: ${[fmt(p.situational), p.gem ? `Gem (held ${Math.round(g.gem!.share * 100)}%)` : ''].filter((s) => s && s !== '—').join(', ') || '—'}`);
}

for (const [heroId, position] of keys) {
  const [row] = await db.select().from(guides).where(and(eq(guides.patch, patch), eq(guides.grp, grp), eq(guides.heroId, heroId), eq(guides.position, position)));
  if (!row) { console.log(`${heroName.get(heroId)} ${position}: no guide`); continue; }
  const g = row.data as GuideData;
  console.log(`\n${heroName.get(heroId)} · position ${position} · ${g.games} games`);
  print('live', g);
  if (withOd) print('OpenDota', await fromOpenDota(g));
}
process.exit(0);
