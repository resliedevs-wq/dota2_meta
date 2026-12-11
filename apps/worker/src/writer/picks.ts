import type { GuideData, GuideItem } from '@dm/shared';
import { SITUATIONAL_EXCEPTIONS } from './prompt.ts';

/**
 * Deterministic item picks for the written guide: the same data always gives the same roadmap, so heroes
 * with the same numbers get the same advice. The LLM only explains these picks; it can't change them.
 *
 * Shares are "first bought in this phase, % of games". Δ (win-rate vs games of similar length) is never
 * used to demote a popular item: for an item most players buy, the games without it are unusual games.
 * It only drops a minority item that clearly loses, and it can't rank late items at all (a 6th item is
 * bought when you're already winning), so situational picks are ranked by share.
 */
export const PICK_RULES = {
  early: { minShare: 0.25, max: 3 },
  mid: { minShare: 0.2, max: 3 },
  /** Late: finished items only (nothing builds from them, or SITUATIONAL_EXCEPTIONS). */
  late: { minShare: 0.08, max: 3 },
  /** A component is dropped when an item built from it is picked in the same phase with ≥ this share of its share. */
  sameStepRatio: 0.8,
  /** A minority item (share < 50%) with Δ below this is not core. */
  minDelta: -0.05,
  situational: { minShare: 0.01, maxShare: 0.4, minDelta: -0.02, max: 3 },
  /** Gem of True Sight is offered when at least this share of games end with the player holding one. */
  gemHeldShare: 0.02,
  /**
   * Aghanim's Shard never takes one of the 3 slots: bought by at least this share of games (all phases
   * together), it's an extra 4th item in the phase most players buy it in (early counts as mid).
   */
  shardMinShare: 0.2,
} as const;

export interface PickItemInfo {
  name: string;
  /** Nothing is built from it (or it's in SITUATIONAL_EXCEPTIONS). */
  finished: boolean;
  /** May be a situational pick (isSituationalItem). */
  situational: boolean;
  /** Item ids it's built from. */
  components: number[];
}

export interface Picks {
  /** Up to 3 items each, plus Aghanim's Shard as a 4th in mid or late (see `shard`). */
  early: number[]; mid: number[]; late: number[];
  situational: number[];
  /** Phase Aghanim's Shard was added to as the extra item, or null. */
  shard: 'mid' | 'late' | null;
  /** Gem of True Sight is among the situational picks (it comes from held-at-end data, not purchases). */
  gem: boolean;
}

export function pickItems(g: GuideData, info: (id: number) => PickItemInfo | undefined): Picks {
  const isShard = (id: number) => info(id)?.name === 'aghanims_shard';
  const core = (slot: 'early' | 'mid' | 'late') => {
    const rule = PICK_RULES[slot];
    let cand = g.items[slot].filter((i) => !isShard(i.itemId) && i.share >= rule.minShare && !(i.share < 0.5 && i.winRateDelta < PICK_RULES.minDelta));
    if (slot === 'late') cand = cand.filter((i) => info(i.itemId)?.finished);
    // Same purchase listed twice (Sange and Kaya and Sange at the same minute): keep the finished one.
    cand = cand.filter((i) => !cand.some((o) => o !== i && (info(o.itemId)?.components ?? []).includes(i.itemId) && o.share >= i.share * PICK_RULES.sameStepRatio));
    return cand.toSorted((a, b) => b.share - a.share).slice(0, rule.max).toSorted((a, b) => a.medianTimeS - b.medianTimeS).map((i) => i.itemId);
  };
  const early = core('early');
  const mid = core('mid');
  const late = core('late');

  // Each game's first Shard purchase is in exactly one phase, so the phase shares add up.
  const shardShare = (slots: ('early' | 'mid' | 'late')[]) => slots.reduce((t, s) => t + (g.items[s].find((i) => isShard(i.itemId))?.share ?? 0), 0);
  let shard: Picks['shard'] = null;
  if (shardShare(['early', 'mid', 'late']) >= PICK_RULES.shardMinShare) {
    shard = shardShare(['early', 'mid']) >= shardShare(['late']) ? 'mid' : 'late';
    const id = [...g.items.early, ...g.items.mid, ...g.items.late].find((i) => isShard(i.itemId))!.itemId;
    (shard === 'mid' ? mid : late).push(id);
  }
  const taken = new Set([...early, ...mid, ...late]);

  const r = PICK_RULES.situational;
  const pool = new Map<number, GuideItem>();
  for (const i of [...g.items.early, ...g.items.mid, ...g.items.late, ...(g.items.rare ?? [])]) {
    if (!pool.has(i.itemId)) pool.set(i.itemId, i);
  }
  // A Shard that wasn't added above competes with its all-phase share.
  for (const [id, i] of pool) if (isShard(id)) pool.set(id, { ...i, share: shardShare(['early', 'mid', 'late']) });
  const cands = [...pool.values()].filter((i) => !taken.has(i.itemId) && info(i.itemId)?.situational);
  const rapier = cands.find((i) => info(i.itemId)?.name === 'rapier');
  const situational = cands
    .filter((i) => i !== rapier && i.share >= r.minShare && i.share <= r.maxShare && i.winRateDelta >= r.minDelta)
    .toSorted((a, b) => b.share - a.share)
    .slice(0, r.max)
    .map((i) => i.itemId);
  if (rapier) situational.push(rapier.itemId);
  return { early, mid, late, situational, shard, gem: (g.gem?.share ?? 0) >= PICK_RULES.gemHeldShare };
}

/** Item facts the picker needs, from the items table. */
export function pickInfo(rows: { id: number; name: string; cost: number | null; qual: string | null; isRecipe: boolean; isNeutral: boolean; components: string[] | null }[],
  isSituational: (row: (typeof rows)[number]) => boolean) {
  const byName = new Map(rows.map((r) => [r.name, r.id]));
  const ingredients = new Set(rows.flatMap((r) => r.components ?? []));
  const map = new Map<number, PickItemInfo>(rows.map((r) => [r.id, {
    name: r.name,
    finished: !r.isRecipe && !r.isNeutral && (!ingredients.has(r.name) || SITUATIONAL_EXCEPTIONS.has(r.name)),
    situational: isSituational(r),
    components: (r.components ?? []).map((c) => byName.get(c)).filter((x): x is number => x != null),
  }]));
  return (id: number) => map.get(id);
}
