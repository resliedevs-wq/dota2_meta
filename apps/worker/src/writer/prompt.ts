import type { GuideData, GuideItem, GuideWriteup } from '@dm/shared';
import { createHash } from 'node:crypto';

/** Bump when the prompt changes in a way that should rewrite every guide. */
export const WRITER_VERSION = 6;

/** Situational items must cost at least this much (so early buys like Magic Wand or Bracer aren't "situational"). */
export const SITUATIONAL_MIN_COST = 1000;

/**
 * Situational items must be finished: nothing is built from them, except these (internal names), which
 * have an upgrade but are classic situational buys in their own right.
 */
export const SITUATIONAL_EXCEPTIONS = new Set([
  'blink', 'ultimate_scepter', 'force_staff', 'cyclone', 'orchid', 'rod_of_atos', 'invis_sword', 'mekansm',
  // Boots: upgradable, but a finished pick in their own right.
  'travel_boots', 'arcane_boots', 'phase_boots',
]);

export interface AbilityInfo { desc: string; behavior: string | null; dmgType: string | null; bkbPierce: string | null; cd: string | null; mana: string | null; values: string[] }
export interface ItemInfo { effects: string[]; cd: number | null; mana: number | null; notes: string | null }

export interface WriterContext {
  hero: { name: string; roles: string[]; primaryAttr: string; attackType: string };
  /** The hero's basic abilities (and ultimate), in the hero's ability order. */
  abilities: { id: number; name: string; info: AbilityInfo | null }[];
  abilityName: (id: number) => string;
  item: (id: number) => { name: string; cost: number | null; info: ItemInfo | null } | undefined;
  heroName: (id: number) => string;
  /** May be recommended as situational (see isSituationalItem). */
  isSituational: (id: number) => boolean;
  positionLabel: string;
  groupLabel: string;
  patchChanges: string[];
  lowSample: boolean;
  /** Aghanim's Scepter / Shard effects for this hero. */
  upgrades: string[];
  /** All-positions guides: how the hero's games split by position, e.g. "position 4 55%". */
  positionMix: string[];
}

const ATTR: Record<string, string> = { str: 'Strength', agi: 'Agility', int: 'Intelligence', all: 'Universal' };
const pct = (x: number) => `${Math.round(x * 100)}%`;
const pp = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)}`;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.abs(s) % 60).padStart(2, '0')}`;
const clean = (s: string) => s.replace(/%[a-z_]+%/gi, 'some').replace(/\s+/g, ' ').trim();
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export const SYSTEM_PROMPT = `You are a concise Dota 2 coach writing a guide card for high-rank EU players (Divine and above).
Base every recommendation on the match data given. The page already shows every number next to your text, so never restate shares, win rates, timings or sample sizes; explain the gameplay reason instead.

Items
- Use item names exactly as written. Recommend only items that appear in the data's lists.
- start: the most common set for this hero's main role; mention a swap in the note if useful.
- early, mid, late: 2–3 core items each, in buy order, from the item lists (any item there, cheap ones like Magic Wand included). Core = popular AND robust (Δ not clearly negative, enough games). A high-Δ item with a small share is situational, not core.
- Late shares are naturally low (many games end before 30 minutes and only the first purchase counts), so still pick the 2–3 best late items by share and Δ together.
- situational: 2–5 items ONLY from the SITUATIONAL CANDIDATES list, each with a concrete trigger (enemy heroes or damage type, lane state, game state). A rare item is fine here when its trigger is clear. If Divine Rapier is a candidate, always include it (last), with its trigger: a late game where one more hit of damage wins fights, high ground or a stalemate, and you can keep it safe. Gem of True Sight is a candidate when invisible or illusion heroes are a problem; use its held-at-end numbers, not purchases (supports usually buy it, cores often carry it).
- why/when/note: the gameplay purpose in at most ~12 words.

Skills
- maxOrder: the basic abilities in the order they are maxed, consistent with the level 1–10 build and the level-12 averages.
- talents: the picks are fixed (the most-picked option per tier, as listed). Return exactly those, one per listed tier, each with why ≤ 10 words.

Combos
- A combo is a sequence whose ORDER creates extra value: one step sets up, enables or amplifies the next (a disable that lands the follow-up, a positioning step that makes an area spell hit several heroes, an item that enables a cast). Casting spells one after another, or "shield, then attack", is not a combo. Many heroes (supports, passive or single-target heroes) have no real basic or advanced combo: return null for that part.
- Each step is 1–4 words naming one ability or item action (e.g. "Blink Dagger in", "Meat Hook", "Rot on").
- basic: the reliable 2–4 step sequence with the hero's own abilities (at most one roadmap item); null if the hero has no real combo (e.g. mostly passive or single-target heroes).
- advanced: a higher-skill sequence using roadmap item actives, Aghanim's upgrades or an ability interaction; null when there is none worth teaching. Never invent a combo to fill the field: null is better than filler.

Summary: 2–3 sentences: the role, power spikes, how the hero wins fights and games this patch. No filler, no talk about the data.
Roles: name them (carry, mid, offlane, soft support, hard support); never use position numbers.

Accuracy: state only mechanics present in the ability, item and upgrade descriptions given. If something is unclear, leave it out.`;

function itemLine(it: GuideItem, ctx: WriterContext) {
  const name = ctx.item(it.itemId)?.name ?? `item ${it.itemId}`;
  return `- ${name} — ${pct(it.share)} of games, Δ ${pp(it.winRateDelta)}, t ${mmss(it.medianTimeS)} (n ${it.games})`;
}

/** The user message: everything the writer knows about this hero × position × rank group. */
export function buildUserPrompt(g: GuideData, ctx: WriterContext): string {
  const L: string[] = [];
  const h = ctx.hero;
  L.push(`HERO: ${h.name} (${ATTR[h.primaryAttr] ?? h.primaryAttr}, ${h.attackType}; roles: ${h.roles.join(', ')})`);
  L.push(`GUIDE: ${ctx.positionLabel} · ${ctx.groupLabel} EU ranked · patch ${g.patch} · ${g.games} games (${g.parsedGames} with item timings) · win rate ${pct(g.winRate)}` +
    (g.position ? ` · ${pct(g.pickRate)} of this hero's games are at this position` : ` · picked in ${pct(g.pickRate)} of matches`));
  if (ctx.positionMix.length) L.push(`Positions played: ${ctx.positionMix.join(', ')} — write for the main role.`);
  if (ctx.lowSample) L.push('SAMPLE: small — treat weak signals cautiously.');

  L.push('', 'ABILITIES (hero order)');
  for (const a of ctx.abilities) {
    const i = a.info;
    if (!i) { L.push(`- ${a.name}`); continue; }
    const meta = [i.behavior, i.dmgType, i.bkbPierce ? `pierces BKB: ${i.bkbPierce}` : null, i.cd ? `CD ${i.cd}` : null, i.mana ? `mana ${i.mana}` : null].filter(Boolean).join(' · ');
    L.push(`- ${a.name} — ${meta}: ${cut(clean(i.desc), 400)}${i.values.length ? ` [${i.values.join('; ')}]` : ''}`);
  }
  for (const u of ctx.upgrades) L.push(`- ${cut(clean(u), 400)}`);

  const s = g.skills;
  if (s.top) {
    L.push('', `SKILL BUILD levels 1–10 (most common: ${pct(s.top.share)} of games, win rate ${pct(s.top.winRate)})`);
    L.push(s.top.build.map((id, i) => `${i + 1} ${ctx.abilityName(id)}`).join(', '));
    for (const alt of s.alternatives.slice(0, 2)) {
      L.push(`Alternative (${pct(alt.share)}, win rate ${pct(alt.winRate)}): ${alt.build.map((id) => ctx.abilityName(id)).join(', ')}`);
    }
  }
  if (s.maxOrder.length) L.push(`Average points at hero level 12: ${s.maxOrder.map((m) => `${ctx.abilityName(m.abilityId)} ${m.avgPointsAt12.toFixed(1)}`).join(', ')}`);
  const picks = popularTalents(g);
  if (picks.length) {
    L.push('TALENTS — fixed picks (most picked per tier); the other option is shown for context');
    for (const t of picks) {
      const other = g.skills.talents.find((x) => x.tier === t.tier)?.options.find((o) => o.abilityId !== t.abilityId);
      L.push(`- level ${t.level}: PICK ${ctx.abilityName(t.abilityId)} (${pct(t.pickRate)} picked, win rate ${pct(t.winRate)})` +
        (other ? ` | other: ${ctx.abilityName(other.abilityId)} (${pct(other.pickRate)}, win rate ${pct(other.winRate)})` : ''));
    }
  }

  L.push('', 'STARTING ITEMS (complete sets bought before the horn)');
  for (const st of g.startingItems.slice(0, 3)) L.push(`- ${st.items.map((id) => ctx.item(id)?.name ?? id).join(', ')} — ${pct(st.share)} of games, win rate ${pct(st.winRate)}`);
  L.push('', `ITEMS — first purchase after the horn. share = % of games; Δ = win-rate points vs the hero in games of similar length; t = median time; n = games`);
  for (const [slot, label] of [['early', 'Early (0–15 min)'], ['mid', 'Mid (15–30 min)'], ['late', 'Late (30+ min)']] as const) {
    L.push(`${label}:`);
    for (const it of g.items[slot]) L.push(itemLine(it, ctx));
  }
  const rare = (g.items.rare ?? []).filter((i) => ctx.isSituational(i.itemId));
  if (rare.length) {
    L.push('Rarer finished items (situational only, never core):');
    for (const it of rare) L.push(itemLine(it, ctx));
  }
  const candidates = [...new Set([...g.items.early, ...g.items.mid, ...g.items.late, ...rare].map((i) => i.itemId))].filter((id) => ctx.isSituational(id));
  L.push('', `SITUATIONAL CANDIDATES (finished items of ${SITUATIONAL_MIN_COST}+ gold from the lists above, plus Gem of True Sight): ${[...candidates.map((id) => ctx.item(id)?.name ?? id), 'Gem of True Sight'].join(', ')}`);
  // Holding a gem at the end is biased toward wins (it drops when the carrier dies), so its win rate is not shown.
  L.push(g.gem ? `Gem of True Sight held at game end: ${pct(g.gem.share)} of games (n ${g.gem.games})` : 'Gem of True Sight held at game end: no games');

  const listed = [...new Set([...g.items.early, ...g.items.mid, ...g.items.late].map((i) => i.itemId))];
  const effects = listed.map((id) => ctx.item(id)).filter((it) => it?.info?.effects.some((e) => e.startsWith('active')));
  if (effects.length) {
    L.push('', 'ITEM ACTIVES (items in the lists above)');
    for (const it of effects.slice(0, 15)) {
      const act = it!.info!.effects.filter((e) => e.startsWith('active')).map((e) => cut(clean(e), 220)).join(' / ');
      L.push(`- ${it!.name}${it!.info!.cd ? ` (CD ${it!.info!.cd}s)` : ''}: ${act}`);
    }
  }

  const pairs = (title: string, list: { heroId: number; score: number }[]) => list.length && L.push(`${title}: ${list.slice(0, 4).map((p) => `${ctx.heroName(p.heroId)} (${pp(p.score)})`).join(', ')}`);
  L.push('', 'TEAMMATES AND OPPONENTS (win-rate points vs what both heroes\' win rates predict)');
  pairs('Best with', g.allies.best);
  pairs('Worst with', g.allies.worst);
  pairs('Good against', g.enemies.best);
  pairs('Struggles against', g.enemies.worst);
  if (g.lane) {
    L.push(`Lane: wins ${pct(g.lane.laneScore)} of lanes (draws count half).` +
      (g.lane.hardest.length ? ` Hardest lane opponents: ${g.lane.hardest.slice(0, 3).map((o) => ctx.heroName(o.heroId)).join(', ')}.` : ''));
  }

  if (ctx.patchChanges.length) {
    L.push('', `CHANGES TO ${h.name.toUpperCase()} IN PATCH ${g.patch}`);
    for (const c of ctx.patchChanges.slice(0, 12)) L.push(`- ${cut(c, 200)}`);
  }
  return L.join('\n');
}

/**
 * Hash of what the text depends on — item and skill choices, not exact percentages — so a guide is
 * only rewritten when its recommendations could change.
 */
export function writeupInputHash(g: GuideData, lowSample: boolean): string {
  // Only the choices the text is built on, as sets (a swap in popularity order is not a change): the
  // main starting set, the top 3 items per phase, the max order and the popular talents.
  const set = (ids: number[]) => ids.toSorted((a, b) => a - b);
  const key = {
    v: WRITER_VERSION, lowSample,
    start: set(g.startingItems[0]?.items ?? []),
    items: (['early', 'mid', 'late'] as const).map((s) => set(g.items[s].slice(0, 3).map((i) => i.itemId))),
    max: g.skills.maxOrder.map((m) => m.abilityId),
    talents: popularTalents(g).map((t) => t.abilityId),
  };
  return createHash('sha1').update(JSON.stringify(key)).digest('hex').slice(0, 16);
}

/**
 * May this item be recommended as situational? Finished (no upgrade, or in SITUATIONAL_EXCEPTIONS) and at
 * least SITUATIONAL_MIN_COST gold. Gem of True Sight always may (cheap, but the classic situational buy).
 * Recipes, consumables, neutral and unpurchasable items never.
 */
export function isSituationalItem(
  it: { name: string; cost: number | null; qual: string | null; isRecipe: boolean; isNeutral: boolean },
  ingredients: Set<string>,
) {
  if (it.isRecipe || it.isNeutral || it.qual === 'consumable' || !it.cost) return false;
  if (it.name === 'gem') return true;
  return it.cost >= SITUATIONAL_MIN_COST && (!ingredients.has(it.name) || SITUATIONAL_EXCEPTIONS.has(it.name));
}

/** The most-picked option of each talent tier that has data (the guide follows the popular vote). */
export function popularTalents(g: GuideData) {
  return g.skills.talents
    .map((t) => {
      const games = t.options.reduce((n, o) => n + o.games, 0);
      const top = t.options.toSorted((a, b) => b.pickRate - a.pickRate || b.games - a.games)[0];
      return top && games >= 10 ? { tier: t.tier, level: [10, 15, 20, 25][t.tier - 1] ?? t.tier, ...top } : null;
    })
    .filter((t): t is NonNullable<typeof t> => !!t)
    .toSorted((a, b) => a.level - b.level);
}

/**
 * Makes the written guide match the data: drops items the model named that aren't allowed (roadmap: the
 * guide's item lists; situational: candidates per isSituationalItem; start: the starting sets), drops unknown abilities,
 * and replaces the talent picks with the popular ones (keeping the model's reason only when it wrote
 * about the same talent). Returns the cleaned writeup and what was dropped or corrected.
 */
export function sanitizeWriteup(w: GuideWriteup, allowed: { start: Set<string>; roadmap: Set<string>; situational: Set<string>; abilities: Set<string> }, talents: { level: number; name: string }[]) {
  const dropped: string[] = [];
  const keep = (set: Set<string>) => (name: string) => (set.has(name) ? true : (dropped.push(name), false));
  const road = keep(allowed.roadmap);
  const byLevel = new Map(w.skills.talents.map((t) => [t.level, t]));
  const fixedTalents = talents.map(({ level, name }) => {
    const wrote = byLevel.get(level);
    if (wrote && wrote.pick !== name) dropped.push(`talent ${level}: ${wrote.pick} → ${name}`);
    return { level, pick: name, why: wrote?.pick === name ? wrote.why : '' };
  });
  const out: GuideWriteup = {
    ...w,
    items: {
      start: { ...w.items.start, items: w.items.start.items.filter(keep(allowed.start)) },
      early: w.items.early.filter((i) => road(i.item)),
      mid: w.items.mid.filter((i) => road(i.item)),
      late: w.items.late.filter((i) => road(i.item)),
      situational: w.items.situational.filter((i) => keep(allowed.situational)(i.item)),
    },
    skills: { ...w.skills, maxOrder: w.skills.maxOrder.filter(keep(allowed.abilities)), talents: fixedTalents },
  };
  return { writeup: out, dropped };
}
