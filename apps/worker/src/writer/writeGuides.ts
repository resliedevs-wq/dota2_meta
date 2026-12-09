import { abilities, guides, guideWriteups, heroAbilities, heroes, items, patchChanges, patches, type Db } from '@dm/db';
import { type GuideData, type GuideWriteup, RANK_GROUPS, WRITEUP_JSON_SCHEMA } from '@dm/shared';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { LlmClient } from '../clients/llm.ts';
import { getState, setState } from '../lib/state.ts';
import { buildUserPrompt, isSituationalItem, popularTalents, sanitizeWriteup, SYSTEM_PROMPT, writeupInputHash, type AbilityInfo, type ItemInfo, type WriterContext } from './prompt.ts';

const PER_RUN = Number(process.env.WRITEUP_PER_RUN) || 20;
const DAILY_LIMIT = Number(process.env.WRITEUP_DAILY_LIMIT) || 300;
const CONCURRENCY = Number(process.env.WRITEUP_CONCURRENCY) || 3;
const POSITION_LABELS = ['All roles', 'Carry (safe lane)', 'Mid', 'Offlane', 'Soft support', 'Hard support'];
/** An existing writeup is replaced (when its data changed) only after this long. */
const MIN_AGE_MS = 24 * 3600_000;

interface WriterState { day: string; count: number; promptTokens: number; completionTokens: number; failures: number; lastError?: string }

/**
 * Writes the LLM guide text (summary, item roadmap, skill route, combos) for guides of the current
 * patch: guides without text first, then guides whose key data changed, biggest samples first.
 * Optional WRITEUP_ONLY="heroId[:position],…" limits a run to specific guides (for testing).
 */
export async function writeGuides(db: Db, llm = new LlmClient()) {
  const [latest] = await db.select({ major: patches.majorVersion }).from(patches).orderBy(desc(patches.releasedAt)).limit(1);
  if (!latest) return { written: 0 };
  const patch = latest.major;

  const today = new Date().toISOString().slice(0, 10);
  let st = (await getState<WriterState>(db, 'writer')) ?? { day: today, count: 0, promptTokens: 0, completionTokens: 0, failures: 0 };
  if (st.day !== today) st = { day: today, count: 0, promptTokens: 0, completionTokens: 0, failures: 0 };
  // A forced run (a pilot limited by WRITEUP_ONLY) ignores the daily cap.
  const budget = process.env.WRITEUP_FORCE === '1' ? PER_RUN : Math.min(PER_RUN, DAILY_LIMIT - st.count);
  if (budget <= 0) return { written: 0, reason: 'daily limit' };

  const [guideRows, existing] = await Promise.all([
    db.select().from(guides).where(eq(guides.patch, patch)),
    db.select({ grp: guideWriteups.grp, heroId: guideWriteups.heroId, position: guideWriteups.position, inputHash: guideWriteups.inputHash, createdAt: guideWriteups.createdAt })
      .from(guideWriteups).where(eq(guideWriteups.patch, patch)),
  ]);
  const only = process.env.WRITEUP_ONLY?.split(',').map((s) => s.split(':').map(Number));
  const have = new Map(existing.map((w) => [`${w.grp}|${w.heroId}|${w.position}`, w]));
  const now = Date.now();
  const todo = guideRows
    .filter((g) => !only || only.some(([h, p]) => h === g.heroId && (p === undefined || p === g.position)))
    .map((g) => ({ g, hash: writeupInputHash(g.data as GuideData, g.lowSample), prev: have.get(`${g.grp}|${g.heroId}|${g.position}`) }))
    // WRITEUP_FORCE=1 (with WRITEUP_ONLY) rewrites unconditionally, e.g. to pilot a prompt change.
    .filter(({ hash, prev }) => !prev || process.env.WRITEUP_FORCE === '1' || (prev.inputHash !== hash && now - prev.createdAt.getTime() > MIN_AGE_MS))
    .sort((a, b) => Number(!!a.prev) - Number(!!b.prev) || b.g.sampleSize - a.g.sampleSize)
    .slice(0, budget);
  if (!todo.length) return { written: 0, pending: 0 };

  const ctx = await loadContext(db, patch, [...new Set(todo.map((t) => t.g.heroId))], guideRows);
  let written = 0;
  const dropped: string[] = [];
  const queue = [...todo];
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    for (let t = queue.shift(); t; t = queue.shift()) {
      const g = t.g.data as GuideData;
      const wctx = ctx.forGuide(g, t.g.lowSample);
      try {
        const { data, usage } = await llm.json<GuideWriteup>(SYSTEM_PROMPT, buildUserPrompt(g, wctx), 'guide_writeup', WRITEUP_JSON_SCHEMA);
        const clean = sanitizeWriteup(data, wctx.allowed, popularTalents(g).map((t) => ({ level: t.level, name: wctx.abilityName(t.abilityId) })));
        if (clean.dropped.length) dropped.push(`${wctx.hero.name}/${g.position}: ${clean.dropped.join(', ')}`);
        const row = { patch, grp: t.g.grp, heroId: t.g.heroId, position: t.g.position, model: llm.model, inputHash: t.hash, sampleSize: t.g.sampleSize, writeup: clean.writeup, createdAt: new Date() };
        await db.insert(guideWriteups).values(row).onConflictDoUpdate({
          target: [guideWriteups.patch, guideWriteups.grp, guideWriteups.heroId, guideWriteups.position],
          set: { model: row.model, inputHash: row.inputHash, sampleSize: row.sampleSize, writeup: row.writeup, createdAt: row.createdAt },
        });
        written++;
        st.count++;
        st.promptTokens += usage.prompt;
        st.completionTokens += usage.completion;
      } catch (e) {
        st.failures++;
        st.lastError = `${wctx.hero.name}/${g.position}: ${(e as Error).message.slice(0, 200)}`;
        console.warn(`[write-guides] ${st.lastError}`);
      }
    }
  }));
  await setState(db, 'writer', st);
  return { written, attempted: todo.length, today: st.count, dropped };
}

export async function loadContext(db: Db, patch: string, heroIds: number[], allGuides: { grp: string; heroId: number; position: number; data: unknown }[] = []) {
  const [heroRows, abilRows, itemRows, changeRows] = await Promise.all([
    db.select().from(heroes),
    db.select({ heroId: heroAbilities.heroId, kind: heroAbilities.kind, sort: heroAbilities.sort, id: abilities.id, name: abilities.name, dname: abilities.dname, info: abilities.info })
      .from(heroAbilities).innerJoin(abilities, eq(abilities.id, heroAbilities.abilityId)).where(inArray(heroAbilities.heroId, heroIds)),
    db.select({ id: items.id, dname: items.dname, name: items.name, cost: items.cost, qual: items.qual, isRecipe: items.isRecipe, isNeutral: items.isNeutral, components: items.components, info: items.info }).from(items),
    db.select({ heroId: patchChanges.heroId, entityType: patchChanges.entityType, entityId: patchChanges.entityId, note: patchChanges.note, version: patches.version })
      .from(patchChanges).innerJoin(patches, eq(patches.id, patchChanges.patchId))
      .where(and(eq(patches.majorVersion, patch), inArray(patchChanges.heroId, heroIds)))
      .orderBy(patches.releasedAt, patchChanges.sort),
  ]);
  const upgrades = await fetchUpgrades();
  const heroById = new Map(heroRows.map((h) => [h.id, h]));
  const abilityName = new Map(abilRows.map((a) => [a.id, a.dname ?? a.name]));
  const itemById = new Map(itemRows.map((i) => [i.id, { name: i.dname ?? i.name, cost: i.cost, info: i.info as ItemInfo | null }]));
  const ingredients = new Set(itemRows.flatMap((i) => i.components ?? []));
  const situational = new Set(itemRows.filter((i) => isSituationalItem(i, ingredients)).map((i) => i.id));
  const gemName = itemRows.find((i) => i.name === 'gem')?.dname ?? 'Gem of True Sight';

  return {
    forGuide(g: GuideData, lowSample: boolean) {
      const h = heroById.get(g.heroId)!;
      const own = abilRows.filter((a) => a.heroId === g.heroId && a.kind === 'ability' && a.dname && !a.name.startsWith('generic_hidden'))
        .sort((a, b) => a.sort - b.sort);
      const listed = [...g.items.early, ...g.items.mid, ...g.items.late].map((i) => i.itemId);
      const changes = changeRows.filter((c) => c.heroId === g.heroId).map((c) =>
        `${c.version}${c.entityType === 'ability' && c.entityId ? ` ${abilityName.get(c.entityId) ?? ''}` : c.entityType === 'talent' ? ' talents' : ''}: ${c.note}`);
      const nameOf = (id: number) => itemById.get(id)?.name;
      const names = (ids: number[]) => new Set(ids.map(nameOf).filter((n): n is string => !!n));
      const ctx: WriterContext & { allowed: { start: Set<string>; roadmap: Set<string>; situational: Set<string>; abilities: Set<string> } } = {
        hero: { name: h.localizedName, roles: h.roles, primaryAttr: h.primaryAttr, attackType: h.attackType },
        abilities: own.map((a) => ({ id: a.id, name: a.dname!, info: a.info as AbilityInfo | null })),
        abilityName: (id) => abilityName.get(id) ?? `ability ${id}`,
        item: (id) => itemById.get(id),
        isSituational: (id) => situational.has(id),
        heroName: (id) => heroById.get(id)?.localizedName ?? `hero ${id}`,
        positionLabel: POSITION_LABELS[g.position] ?? 'Unknown role',
        groupLabel: RANK_GROUPS.find((r) => r.id === g.grp)?.label ?? g.grp,
        patchChanges: changes,
        lowSample,
        upgrades: upgrades.get(g.heroId) ?? [],
        positionMix: g.position !== 0 ? [] : allGuides
          .filter((o) => o.grp === g.grp && o.heroId === g.heroId && o.position > 0)
          .map((o) => o.data as GuideData).toSorted((a, b) => b.pickRate - a.pickRate)
          .map((o) => `${POSITION_LABELS[o.position]!.toLowerCase()} ${Math.round(o.pickRate * 100)}%`),
        allowed: {
          start: names(g.startingItems.flatMap((s) => s.items)),
          roadmap: names(listed),
          situational: new Set([...names(listed.filter((id) => situational.has(id))), gemName]),
          abilities: new Set(own.map((a) => a.dname!)),
        },
      };
      return ctx;
    },
  };
}

interface AghsDesc { hero_id: number; has_scepter: boolean; scepter_desc: string; scepter_skill_name: string; scepter_new_skill: boolean; has_shard: boolean; shard_desc: string; shard_skill_name: string; shard_new_skill: boolean }

/** Aghanim's Scepter / Shard effects per hero from dotaconstants (empty on failure — the text just omits them). */
async function fetchUpgrades() {
  const out = new Map<number, string[]>();
  try {
    const res = await fetch('https://raw.githubusercontent.com/odota/dotaconstants/master/build/aghs_desc.json', { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    for (const a of (await res.json()) as AghsDesc[]) {
      const lines: string[] = [];
      if (a.has_scepter) lines.push(`Aghanim's Scepter${a.scepter_new_skill ? ' (new ability' : ' (upgrades'} ${a.scepter_skill_name}): ${a.scepter_desc}`);
      if (a.has_shard) lines.push(`Aghanim's Shard${a.shard_new_skill ? ' (new ability' : ' (upgrades'} ${a.shard_skill_name}): ${a.shard_desc}`);
      out.set(a.hero_id, lines);
    }
  } catch (e) {
    console.warn(`[write-guides] aghs_desc: ${(e as Error).message}`);
  }
  return out;
}
