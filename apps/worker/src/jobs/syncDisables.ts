import { abilityDisables as abilityDisablesTable, type Db } from '@dm/db';
import { sql } from 'drizzle-orm';
import { abilityDisables, countBy, DAMAGE_TICKS } from '../lib/disables.ts';
import { fetchJson } from '../lib/http.ts';
import { sleep } from '../lib/rateLimit.ts';
import type { ValveHero } from '../lib/valveHeroes.ts';

const VALVE_FEED = 'https://www.dota2.com/datafeed';

/**
 * Classifies every hero ability's disables (lib/disables.ts) from Valve's datafeed into
 * ability_disables, which the aggregate uses for disabler scores. Replaces the table only when every
 * hero came back, so a flaky run keeps the previous data.
 */
export async function syncDisables(db: Db) {
  const list = await fetchJson<{ result: { data: { heroes: { id: number }[] } } }>(`${VALVE_FEED}/herolist?language=english`);
  const ids = list.result.data.heroes.map((h) => h.id);
  const rows: (typeof abilityDisablesTable.$inferInsert)[] = [];
  for (const id of ids) {
    const d = await fetchJson<{ result: { data: { heroes: ValveHero[] } } }>(`${VALVE_FEED}/herodata?language=english&hero_id=${id}`);
    const hero = d.result?.data?.heroes?.[0];
    if (!hero?.abilities?.length) throw new Error(`sync-disables: no abilities for hero ${id}`);
    for (const a of hero.abilities) {
      for (const x of abilityDisables(a)) {
        rows.push({
          abilityId: a.id, kind: x.kind, abilityName: a.name, durations: x.durations, slowPct: x.slowPct ?? null,
          countBy: countBy(a), ticks: DAMAGE_TICKS[a.name] ?? 1,
        });
      }
    }
    await sleep(250);
  }
  if (rows.length < 100) throw new Error(`sync-disables: only ${rows.length} disables found, keeping the old data`);
  await db.transaction(async (tx) => {
    await tx.delete(abilityDisablesTable);
    await tx.insert(abilityDisablesTable).values(rows).onConflictDoNothing();
  });
  const kinds: Record<string, number> = {};
  for (const r of rows) kinds[r.kind] = (kinds[r.kind] ?? 0) + 1;
  const [n] = await db.execute<{ n: number }>(sql`select count(distinct ability_id)::int as n from ability_disables`);
  return { heroes: ids.length, abilities: n?.n ?? 0, kinds };
}
