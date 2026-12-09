import type { GuideData, GuideItem, GuideWriteup } from '@dm/shared';
import { createHash } from 'node:crypto';

/** Bump when the prompt changes in a way that should rewrite every guide. */
export const WRITER_VERSION = 2;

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
- early, mid, late: 2–3 core items each, in buy order. Core = popular AND robust (Δ not clearly negative, enough games). A high-Δ item with a small share is situational, not core.
- Late shares are naturally low (many games end before 30 minutes and only the first purchase counts), so still pick the 2–3 best late items by share and Δ together.
- situational: 2–4 items, each with a concrete trigger (enemy heroes or damage type, lane state, game state).
- why/when/note: the gameplay purpose in at most ~12 words.

Skills
- maxOrder: the basic abilities in the order they are maxed, consistent with the level 1–10 build and the level-12 averages.
- route: ONE line, at most ~25 words, like "Max Rot first (level 4 at 7), then Meat Shield; one point in Meat Hook at 1; Dismember at 6/12/18".
- early: at most ~25 words on early-level choices (value points, when to deviate, which alternative build and why).
- talents: one pick per tier that has data (skip tiers with almost no games), balancing pick rate and win rate; why ≤ 10 words.

Combos
- Each step is 1–4 words naming one ability or item action (e.g. "Blink Dagger in", "Meat Hook", "Rot on").
- basic: the reliable 2–4 step sequence with the hero's own abilities (at most one roadmap item).
- advanced: a higher-skill sequence using roadmap item actives, Aghanim's upgrades or an ability interaction; null when the hero has none worth teaching.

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
  if (s.talents.length) {
    L.push('TALENTS (pick rate, win rate, games)');
    for (const t of s.talents) L.push(`- level ${[10, 15, 20, 25][t.tier - 1] ?? t.tier}: ${t.options.map((o) => `${ctx.abilityName(o.abilityId)} ${pct(o.pickRate)} (${pct(o.winRate)}, n ${o.games})`).join(' | ')}`);
  }

  L.push('', 'STARTING ITEMS (complete sets bought before the horn)');
  for (const st of g.startingItems.slice(0, 3)) L.push(`- ${st.items.map((id) => ctx.item(id)?.name ?? id).join(', ')} — ${pct(st.share)} of games, win rate ${pct(st.winRate)}`);
  L.push('', 'ITEMS — first purchase after the horn. share = % of games; Δ = win-rate points vs the hero in games of similar length; t = median time; n = games');
  for (const [slot, label] of [['early', 'Early (0–15 min)'], ['mid', 'Mid (15–30 min)'], ['late', 'Late (30+ min)']] as const) {
    L.push(`${label}:`);
    for (const it of g.items[slot]) L.push(itemLine(it, ctx));
  }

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
  const key = {
    v: WRITER_VERSION, lowSample,
    start: g.startingItems[0]?.items ?? [],
    items: (['early', 'mid', 'late'] as const).map((s) => g.items[s].slice(0, 5).map((i) => i.itemId)),
    build: g.skills.top?.build ?? [],
    max: g.skills.maxOrder.map((m) => m.abilityId),
    talents: g.skills.talents.map((t) => t.options.toSorted((a, b) => b.pickRate - a.pickRate)[0]?.abilityId ?? 0),
  };
  return createHash('sha1').update(JSON.stringify(key)).digest('hex').slice(0, 16);
}

/**
 * Drops anything the model named that isn't in the data (items outside the guide's lists, unknown
 * abilities), so the page never shows invented items. Returns the cleaned writeup and what was dropped.
 */
export function sanitizeWriteup(w: GuideWriteup, knownItems: Set<string>, knownAbilities: Set<string>) {
  const dropped: string[] = [];
  const keepItem = (name: string) => (knownItems.has(name) ? true : (dropped.push(name), false));
  const out: GuideWriteup = {
    ...w,
    items: {
      start: { ...w.items.start, items: w.items.start.items.filter(keepItem) },
      early: w.items.early.filter((i) => keepItem(i.item)),
      mid: w.items.mid.filter((i) => keepItem(i.item)),
      late: w.items.late.filter((i) => keepItem(i.item)),
      situational: w.items.situational.filter((i) => keepItem(i.item)),
    },
    skills: { ...w.skills, maxOrder: w.skills.maxOrder.filter((a) => (knownAbilities.has(a) ? true : (dropped.push(a), false))) },
  };
  return { writeup: out, dropped };
}
