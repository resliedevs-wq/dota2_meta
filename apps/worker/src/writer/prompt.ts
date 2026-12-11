import { skillPointLevel, type GuideData, type GuideWriteup, type HeroNote } from '@dm/shared';
import { createHash } from 'node:crypto';
import type { Picks } from './picks.ts';

/** Whether the role profile scores go into the prompt. */
const PROFILE_IN_PROMPT = false;

/** Bump when the prompt changes in a way that should rewrite every guide. */
export const WRITER_VERSION = 7;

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
  positionLabel: string;
  groupLabel: string;
  patchChanges: string[];
  lowSample: boolean;
  /** Aghanim's Scepter / Shard effects for this hero. */
  upgrades: string[];
  /** Hand-written mechanics for this hero (HERO_NOTES), if any. */
  heroNote?: HeroNote | null;
  /** Display name of Gem of True Sight. */
  gemName: string;
  /** All-positions guides: how the hero's games split by position, e.g. "position 4 55%". */
  positionMix: string[];
  /** The scripted item picks (picks.ts): the text explains these, it can't change them. */
  picks: Picks;
}

const ATTR: Record<string, string> = { str: 'Strength', agi: 'Agility', int: 'Intelligence', all: 'Universal' };
const pct = (x: number) => `${Math.round(x * 100)}%`;
const pp = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)}`;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.abs(s) % 60).padStart(2, '0')}`;
const clean = (s: string) => s.replace(/%[a-z_]+%/gi, 'some').replace(/\s+/g, ' ').trim();
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export const SYSTEM_PROMPT = `You are a concise Dota 2 coach writing the text of a guide card for high-rank EU players (Divine and above).
The items, skill order and talents are already chosen from match data. You explain them: never add, drop, replace or reorder them. The page shows every number next to your text, so never restate shares, win rates, timings or sample sizes; explain the gameplay reason instead.

Items (use item names exactly as written)
- start: copy the starting items exactly. note: one short tip, e.g. a swap from the alternative sets, ≤ 12 words; empty if nothing useful.
- early, mid, late: exactly the listed items in the listed order, each with why: its gameplay purpose for this hero, ≤ 12 words. Aghanim's Shard: what it does for this hero. When HERO NOTES say Aghanim's Scepter or Shard is a choice, its why names the upgrade to pick for this role and the reason, ≤ 16 words.
- situational: exactly the listed items, each with when: a concrete trigger (enemy heroes or damage type, lane state, game state), ≤ 14 words. Divine Rapier: a late game where one more hit of damage wins fights, high ground or a stalemate, and you can keep it safe. Gem of True Sight: invisible or illusion heroes.

Skills
- maxOrder: copy the given max order.
- talents: exactly the listed picks, one per tier, each with why ≤ 10 words.

Combos
- A combo is a sequence whose ORDER creates extra value: one step sets up, enables or amplifies the next (a disable that lands the follow-up, a positioning step that makes an area spell hit several heroes, an item that enables a cast). Casting spells one after another, or "shield, then attack", is not a combo. Many heroes (supports, passive or single-target heroes) have no real basic or advanced combo: return null for that part.
- Each step is 1–4 words naming one ability or item action (e.g. "Blink Dagger in", "Meat Hook", "Rot on").
- basic: the reliable 2–4 step sequence with the hero's own abilities (at most one roadmap item); null if the hero has no real combo (e.g. mostly passive or single-target heroes).
- advanced: a higher-skill sequence using roadmap item actives, Aghanim's upgrades or an ability interaction; null when there is none worth teaching. Never invent a combo to fill the field: null is better than filler.

Summary: 2–3 sentences: the role, power spikes, how the hero wins fights and games this patch.${PROFILE_IN_PROMPT ? " Use the ROLE PROFILE to frame the hero's job in fights (e.g. a high disabler rank: landing the disable matters more than damage), without quoting its numbers." : ''} No filler, no talk about the data.
Roles: name them (carry, mid, offlane, soft support, hard support); never use position numbers.

Accuracy: state only mechanics present in the ability, item and upgrade descriptions and HERO NOTES given. HERO NOTES are verified for this patch: follow them, and keep the summary and combos consistent with them. If something is unclear, leave it out.`;

/** The user message: everything the writer knows about this hero × position × rank group. */
export function buildUserPrompt(g: GuideData, ctx: WriterContext): string {
  const L: string[] = [];
  const h = ctx.hero;
  L.push(`HERO: ${h.name} (${ATTR[h.primaryAttr] ?? h.primaryAttr}, ${h.attackType}; roles: ${h.roles.join(', ')})`);
  L.push(`GUIDE: ${ctx.positionLabel} · ${ctx.groupLabel} EU ranked · patch ${g.patch} · ${g.games} games (${g.parsedGames} with item timings) · win rate ${pct(g.winRate)}` +
    (g.position ? ` · ${pct(g.pickRate)} of this hero's games are at this position` : ` · picked in ${pct(g.pickRate)} of matches`));
  if (ctx.positionMix.length) L.push(`Positions played: ${ctx.positionMix.join(', ')} — write for the main role.`);
  if (ctx.lowSample) L.push('SAMPLE: small — treat weak signals cautiously.');
  // Role profiles stay out of the prompt until the scores are reliable (STRATZ misses some stuns,
  // e.g. Reverse Polarity; see PROFILE in @dm/shared).
  if (g.profile && PROFILE_IN_PROMPT) {
    const p = g.profile;
    L.push(`ROLE PROFILE (rank 0–100 among heroes in this role, from match stats): nuker ${p.nuker}, disabler ${p.disabler}, carry ${p.carry}` +
      ` — per 10 min: ${Math.round(p.stats.abilityDamagePer10)} spell damage, ${p.stats.stunSPer10.toFixed(1)}s stuns, ${p.stats.disableSPer10.toFixed(1)}s other disables, ${Math.round(p.stats.towerDamagePer10)} building damage`);
  }

  L.push('', 'ABILITIES (hero order)');
  for (const a of ctx.abilities) {
    const i = a.info;
    if (!i) { L.push(`- ${a.name}`); continue; }
    const meta = [i.behavior, i.dmgType, i.bkbPierce ? `pierces BKB: ${i.bkbPierce}` : null, i.cd ? `CD ${i.cd}` : null, i.mana ? `mana ${i.mana}` : null].filter(Boolean).join(' · ');
    L.push(`- ${a.name} — ${meta}: ${cut(clean(i.desc), 400)}${i.values.length ? ` [${i.values.join('; ')}]` : ''}`);
  }
  for (const u of ctx.upgrades) L.push(`- ${cut(clean(u), 400)}`);
  const note = ctx.heroNote;
  if (note?.skills || note?.upgrades?.length) {
    L.push('', 'HERO NOTES (verified for this patch)');
    if (note.skills) L.push(`- Skills: ${note.skills}`);
    for (const u of note.upgrades ?? []) L.push(`- ${u}`);
    if (note.upgrades?.length && note.upgradeChoiceTracked === false) L.push('- Which upgrade players pick is not in the match data: choose the one that fits this role and item build.');
  }

  const s = g.skills;
  if (s.maxOrder.length) L.push('', `MAX ORDER (fixed): ${s.maxOrder.map((m) => ctx.abilityName(m.abilityId)).join(' > ')}`);
  const order = s.path?.build ?? s.top?.build;
  if (order) {
    const unit = skillPointLevel(1, note) ? 'hero level' : 'skill point';
    L.push(`Skill order (most common; ${unit}: pick): ${order.map((id, i) => `${skillPointLevel(i + 1, note) ?? i + 1} ${ctx.abilityName(id)}`).join(', ')}`);
  }
  const talents = popularTalents(g);
  if (talents.length) {
    L.push('TALENTS — fixed picks (most picked per tier); the other option is shown for context');
    for (const t of talents) {
      const other = g.skills.talents.find((x) => x.tier === t.tier)?.options.find((o) => o.abilityId !== t.abilityId);
      L.push(`- level ${t.level}: PICK ${ctx.abilityName(t.abilityId)}${other ? ` | other: ${ctx.abilityName(other.abilityId)}` : ''}`);
    }
  }

  const name = (id: number) => ctx.item(id)?.name ?? `item ${id}`;
  const [start, ...alts] = g.startingItems;
  L.push('', `STARTING ITEMS (fixed): ${start ? start.items.map(name).join(', ') : 'none'}`);
  for (const a of alts.slice(0, 2)) L.push(`Alternative set: ${a.items.map(name).join(', ')}`);

  const all = [...g.items.early, ...g.items.mid, ...g.items.late, ...(g.items.rare ?? [])];
  const stat = (id: number) => all.find((i) => i.itemId === id);
  const line = (id: number) => {
    const i = stat(id);
    return `- ${name(id)}${i ? ` (${pct(i.share)} of games, around ${mmss(i.medianTimeS)})` : ''}`;
  };
  const p = ctx.picks;
  L.push('', 'ITEM ROADMAP (fixed; first purchase after the horn)');
  for (const [slot, label] of [['early', 'Early (0–15 min)'], ['mid', 'Mid (15–30 min)'], ['late', 'Late (30+ min)']] as const) {
    L.push(`${label}:${p[slot].length ? '' : ' none'}`);
    for (const id of p[slot]) L.push(line(id));
  }
  const sit = situationalOrder(p, ctx).map((id) => (id === 'gem' ? `- ${ctx.gemName}${g.gem ? ` (held at game end in ${pct(g.gem.share)} of games)` : ''}` : line(id)));
  L.push(`SITUATIONAL (fixed, in this order):${sit.length ? '' : ' none'}`, ...sit);

  const picked = [...new Set([...p.early, ...p.mid, ...p.late, ...p.situational])];
  const effects = picked.map((id) => ctx.item(id)).filter((it) => it?.info?.effects.some((e) => e.startsWith('active')));
  if (effects.length) {
    L.push('', 'ITEM ACTIVES');
    for (const it of effects) {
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
 * Hash of what the text depends on — the fixed picks, not exact percentages — so a guide is only
 * rewritten when its recommendations change.
 */
export function writeupInputHash(g: GuideData, lowSample: boolean, picks: Picks, heroNote?: HeroNote | null): string {
  // Sets per phase: a swap in buy order is not a change.
  const set = (ids: number[]) => ids.toSorted((a, b) => a - b);
  const key = {
    v: WRITER_VERSION, lowSample,
    start: set(g.startingItems[0]?.items ?? []),
    items: [picks.early, picks.mid, picks.late, picks.situational].map(set), gem: picks.gem,
    max: g.skills.maxOrder.map((m) => m.abilityId),
    talents: popularTalents(g).map((t) => t.abilityId),
    // Only for heroes with a note, so adding one rewrites that hero's guides alone.
    ...(heroNote ? { note: heroNote.version } : {}),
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

/** Situational picks in display order: by share, then Gem of True Sight, then Divine Rapier. */
function situationalOrder(p: Picks, ctx: Pick<WriterContext, 'item'>): (number | 'gem')[] {
  const rapier = (id: number) => ctx.item(id)?.name === 'Divine Rapier';
  return [...p.situational.filter((id) => !rapier(id)), ...(p.gem ? ['gem' as const] : []), ...p.situational.filter(rapier)];
}

/** The fixed parts of the written guide, as display names. */
export function fixedGuide(g: GuideData, ctx: WriterContext): FixedGuide {
  const name = (id: number) => ctx.item(id)?.name ?? `item ${id}`;
  return {
    start: (g.startingItems[0]?.items ?? []).map(name),
    early: ctx.picks.early.map(name), mid: ctx.picks.mid.map(name), late: ctx.picks.late.map(name),
    situational: situationalOrder(ctx.picks, ctx).map((id) => (id === 'gem' ? ctx.gemName : name(id))),
    maxOrder: g.skills.maxOrder.map((m) => ctx.abilityName(m.abilityId)),
    talents: popularTalents(g).map((t) => ({ level: t.level, name: ctx.abilityName(t.abilityId) })),
  };
}

export interface FixedGuide {
  start: string[];
  early: string[]; mid: string[]; late: string[]; situational: string[];
  maxOrder: string[];
  talents: { level: number; name: string }[];
}

/**
 * Builds the stored writeup from the fixed picks, attaching the model's text by item / talent name
 * (falling back to the same position in its list). The model can't add, drop or reorder anything.
 * Returns the writeup and what didn't line up (names the model changed, picks it left without text).
 */
export function applyPicks(w: GuideWriteup, f: FixedGuide) {
  const issues: string[] = [];
  const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9+%]/g, '');
  // Talent reasons only by name: a reason written for the other option of a tier would be wrong.
  const attach = <T extends Record<string, string>>(label: string, names: string[], wrote: T[], key: keyof T & string, text: keyof T & string, byPosition = true) =>
    names.map((n, i) => {
      const hit = wrote.find((x) => norm(x[key] ?? '') === norm(n)) ?? (byPosition && wrote.length === names.length ? wrote[i] : undefined);
      if (hit && norm(hit[key] ?? '') !== norm(n)) issues.push(`${label}: ${hit[key]} → ${n}`);
      const t = hit?.[text]?.trim() ?? '';
      if (!t) issues.push(`${label}: no text for ${n}`);
      return { name: n, text: t };
    });
  const items = (label: string, names: string[], wrote: { item: string; why: string }[]) =>
    attach(label, names, wrote, 'item', 'why').map(({ name, text }) => ({ item: name, why: text }));
  const out: GuideWriteup = {
    summary: w.summary,
    items: {
      start: { items: f.start, note: w.items.start.note },
      early: items('early', f.early, w.items.early),
      mid: items('mid', f.mid, w.items.mid),
      late: items('late', f.late, w.items.late),
      situational: attach('situational', f.situational, w.items.situational, 'item', 'when').map(({ name, text }) => ({ item: name, when: text })),
    },
    skills: {
      maxOrder: f.maxOrder,
      talents: attach('talent', f.talents.map((t) => t.name), w.skills.talents.map((t) => ({ pick: t.pick, why: t.why })), 'pick', 'why', false)
        .map((t, i) => ({ level: f.talents[i]!.level, pick: t.name, why: t.text })),
    },
    combos: w.combos,
  };
  return { writeup: out, issues };
}
