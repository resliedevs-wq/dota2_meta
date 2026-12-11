import { abilities, guides, guideWriteups, heroAbilities, heroes, items, patchChanges, patches, type Db } from '@dm/db';
import { type GuideData, type GuideWriteup, HERO_NOTES, type HeroUpgrade, type HeroUpgrades, RANK_GROUPS, WRITEUP_JSON_SCHEMA } from '@dm/shared';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { LlmClient } from '../clients/llm.ts';
import { getState, setState } from '../lib/state.ts';
import { pickInfo, pickItems } from './picks.ts';
import { applyPicks, buildUserPrompt, fixedGuide, isSituationalItem, SYSTEM_PROMPT, writeupInputHash, type AbilityInfo, type ItemInfo, type WriterContext } from './prompt.ts';

const PER_RUN = Number(process.env.WRITEUP_PER_RUN) || 20;
const DAILY_LIMIT = Number(process.env.WRITEUP_DAILY_LIMIT) || 50;
const CONCURRENCY = Number(process.env.WRITEUP_CONCURRENCY) || 3;
const POSITION_LABELS = ['All roles', 'Carry (safe lane)', 'Mid', 'Offlane', 'Soft support', 'Hard support'];
/** An existing writeup is replaced (when its key data changed) only after this long. */
const MIN_AGE_MS = (Number(process.env.WRITEUP_MIN_AGE_DAYS) || 7) * 24 * 3600_000;

interface WriterState { day: string; count: number; promptTokens: number; completionTokens: number; failures: number; lastError?: string }

/**
 * Writes the guide text for guides of the current patch: guides without text first, then guides whose
 * picks changed, biggest samples first. Items, max order and talents are picked by script (picks.ts,
 * fixedGuide); the LLM writes the summary, the reasons and the combos.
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

  const [guideRows, existing, itemRows, withAbilities, heroNames] = await Promise.all([
    db.select().from(guides).where(eq(guides.patch, patch)),
    db.select({ grp: guideWriteups.grp, heroId: guideWriteups.heroId, position: guideWriteups.position, inputHash: guideWriteups.inputHash, createdAt: guideWriteups.createdAt })
      .from(guideWriteups).where(eq(guideWriteups.patch, patch)),
    loadItemRows(db),
    db.selectDistinct({ heroId: heroAbilities.heroId }).from(heroAbilities),
    db.select({ id: heroes.id, name: heroes.name }).from(heroes),
  ]);
  const noteOf = new Map(heroNames.map((h) => [h.id, HERO_NOTES[h.name] ?? null]));
  const info = itemPickInfo(itemRows);
  // A hero without constants yet (brand-new, before any source has it) can't get a guide: skip, don't fail the run.
  const hasConstants = new Set(withAbilities.map((r) => r.heroId));
  const noConstants = [...new Set(guideRows.filter((g) => !hasConstants.has(g.heroId)).map((g) => g.heroId))];
  if (noConstants.length) console.warn(`[write-guides] no hero constants yet, skipping hero ${noConstants.join(', ')}`);
  const only = process.env.WRITEUP_ONLY?.split(',').map((s) => s.split(':').map(Number));
  const have = new Map(existing.map((w) => [`${w.grp}|${w.heroId}|${w.position}`, w]));
  const now = Date.now();
  // Hero pages show role guides only; the all-roles guide is a fallback for heroes without any.
  const hasRoles = new Set(guideRows.filter((g) => g.position > 0).map((g) => `${g.grp}|${g.heroId}`));
  const todo = guideRows
    .filter((g) => hasConstants.has(g.heroId))
    // No skill data yet (STRATZ didn't know a new hero's abilities at first): write it once there is.
    .filter((g) => (g.data as GuideData).skills.maxOrder.length > 0)
    .filter((g) => g.position > 0 || !hasRoles.has(`${g.grp}|${g.heroId}`))
    .filter((g) => !only || only.some(([h, p]) => h === g.heroId && (p === undefined || p === g.position)))
    .map((g) => ({ g, hash: writeupInputHash(g.data as GuideData, g.lowSample, pickItems(g.data as GuideData, info), noteOf.get(g.heroId)), prev: have.get(`${g.grp}|${g.heroId}|${g.position}`) }))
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
      let wctx: WriterContext | undefined;
      try {
        wctx = ctx.forGuide(g, t.g.lowSample);
        const { data, usage } = await llm.json<GuideWriteup>(SYSTEM_PROMPT, buildUserPrompt(g, wctx), 'guide_writeup', WRITEUP_JSON_SCHEMA);
        const clean = applyPicks(data, fixedGuide(g, wctx));
        if (clean.issues.length) dropped.push(`${wctx.hero.name}/${g.position}: ${clean.issues.join(', ')}`);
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
        st.lastError = `${wctx?.hero.name ?? `hero ${g.heroId}`}/${g.position}: ${(e as Error).message.slice(0, 200)}`;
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
    loadItemRows(db),
    db.select({ heroId: patchChanges.heroId, entityType: patchChanges.entityType, entityId: patchChanges.entityId, note: patchChanges.note, version: patches.version })
      .from(patchChanges).innerJoin(patches, eq(patches.id, patchChanges.patchId))
      .where(and(eq(patches.majorVersion, patch), inArray(patchChanges.heroId, heroIds)))
      .orderBy(patches.releasedAt, patchChanges.sort),
  ]);
  const heroById = new Map(heroRows.map((h) => [h.id, h]));
  const abilityName = new Map(abilRows.map((a) => [a.id, a.dname ?? a.name]));
  const itemById = new Map(itemRows.map((i) => [i.id, { name: i.dname ?? i.name, cost: i.cost, info: i.info as ItemInfo | null }]));
  const info = itemPickInfo(itemRows);
  const gemName = itemRows.find((i) => i.name === 'gem')?.dname ?? 'Gem of True Sight';

  return {
    forGuide(g: GuideData, lowSample: boolean) {
      const h = heroById.get(g.heroId);
      if (!h) throw new Error(`hero ${g.heroId} missing from constants`);
      const note = HERO_NOTES[h.name] ?? null;
      const own = abilRows.filter((a) => a.heroId === g.heroId && a.kind === 'ability' && a.dname && !a.name.startsWith('generic_hidden'))
        .sort((a, b) => a.sort - b.sort);
      const changes = changeRows.filter((c) => c.heroId === g.heroId).map((c) =>
        `${c.version}${c.entityType === 'ability' && c.entityId ? ` ${abilityName.get(c.entityId) ?? ''}` : c.entityType === 'talent' ? ' talents' : ''}: ${c.note}`);
      const ctx: WriterContext = {
        hero: { name: h.localizedName, roles: h.roles, primaryAttr: h.primaryAttr, attackType: h.attackType },
        abilities: own.map((a) => ({ id: a.id, name: a.dname!, info: a.info as AbilityInfo | null })),
        abilityName: (id) => abilityName.get(id) ?? `ability ${id}`,
        item: (id) => itemById.get(id),
        heroName: (id) => heroById.get(id)?.localizedName ?? `hero ${id}`,
        positionLabel: POSITION_LABELS[g.position] ?? 'Unknown role',
        groupLabel: RANK_GROUPS.find((r) => r.id === g.grp)?.label ?? g.grp,
        patchChanges: changes,
        lowSample,
        // A hero note's upgrade text replaces the standard one (e.g. Invoker's Scepter / Shard are a choice).
        upgrades: note?.upgrades?.length ? [] : upgradeLines(h.upgrades as HeroUpgrades | null),
        heroNote: note,
        positionMix: g.position !== 0 ? [] : allGuides
          .filter((o) => o.grp === g.grp && o.heroId === g.heroId && o.position > 0)
          .map((o) => o.data as GuideData).toSorted((a, b) => b.pickRate - a.pickRate)
          .map((o) => `${POSITION_LABELS[o.position]!.toLowerCase()} ${Math.round(o.pickRate * 100)}%`),
        picks: pickItems(g, info),
        gemName,
      };
      return ctx;
    },
  };
}

function loadItemRows(db: Db) {
  return db.select({ id: items.id, dname: items.dname, name: items.name, cost: items.cost, qual: items.qual, isRecipe: items.isRecipe, isNeutral: items.isNeutral, components: items.components, info: items.info }).from(items);
}

function itemPickInfo(rows: Awaited<ReturnType<typeof loadItemRows>>) {
  const ingredients = new Set(rows.flatMap((i) => i.components ?? []));
  return pickInfo(rows, (r) => isSituationalItem(r, ingredients));
}

/** Aghanim's Scepter / Shard effects as prompt lines (from heroes.upgrades, synced from dotaconstants). */
function upgradeLines(u: HeroUpgrades | null) {
  const line = (label: string, x: HeroUpgrade | null) =>
    x ? [`${label} (${x.newAbility ? 'new ability' : 'upgrades'} ${x.ability}): ${x.desc}`] : [];
  return u ? [...line("Aghanim's Scepter", u.scepter), ...line("Aghanim's Shard", u.shard)] : [];
}
