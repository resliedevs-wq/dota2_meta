/**
 * Hand-written hero mechanics the match data can't show: shown on the hero page and given to the guide
 * writer as fixed facts. Keyed by the hero's internal name. Keep each note true to the current patch
 * (source: Valve's patch notes and ability data) and bump `version` when it changes, so that hero's
 * guide text is rewritten.
 */
export interface HeroNote {
  version: number;
  /** Skill-order advice, shown above the skill grid. */
  skills?: string;
  /**
   * Points in the skill order where ability levels unlock something, marked on the grid: reached once
   * every listed ability (internal names) has at least `level` points.
   */
  milestones?: { abilities: string[]; level: number; label: string }[];
  /** Aghanim's Scepter / Shard, when the standard one-line upgrade text doesn't cover it (e.g. a choice). */
  upgrades?: string[];
  /** Whether the hero's Scepter / Shard choice shows up in the match data we have. */
  upgradeChoiceTracked?: boolean;
  /** Skill points to show in the order (default STANDARD_ORDER_POINTS, i.e. up to hero level 18). */
  orderPoints?: number;
  /** The hero's skill points don't follow the standard levels (e.g. bonus points): label them by count. */
  nonStandardPoints?: boolean;
}

export const HERO_NOTES: Record<string, HeroNote> = {
  npc_dota_hero_invoker: {
    version: 1,
    skills: 'Get Quas and Exort to level 4 each early: Forge Spirit summons as many spirits as the lower of the two allows, 1 up to level 3, 2 from level 4 and 3 at level 8. Invoke also gives a bonus orb point at hero levels 6, 12 and 18.',
    milestones: [
      { abilities: ['invoker_quas', 'invoker_exort'], level: 4, label: '2 Forge Spirits' },
      { abilities: ['invoker_quas', 'invoker_exort'], level: 8, label: '3 Forge Spirits' },
    ],
    upgrades: [
      "Aghanim's Scepter and Shard stay inactive until Invoker activates them and picks one of three upgrades; the pick is permanent (rebuying gives the same one).",
      "Scepter choices: Tornado leaves twisters along its path; Sun Strike double-tap casts Cataclysm; Ice Wall becomes Ice Floe (vector-targeted, roots heroes who stay in it). The Scepter also adds one level to a single orb you choose.",
      "Shard choices: Ghost Walk deals Ice Wall damage around Invoker; E.M.P. pulls enemies to its center and deals more damage per mana drained; Sun Strike creates a Forge Spirit when it hits a hero.",
    ],
    upgradeChoiceTracked: false,
    orderPoints: 20,
    nonStandardPoints: true,
  },
};

/** Skill points shown in the order by default: 17 points = hero level 18 (no point at level 17). */
export const STANDARD_ORDER_POINTS = 17;

/** Hero level at which the n-th skill point (1-based) is gained, for standard heroes. */
const STANDARD_POINT_LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 25, 26, 27, 28, 29, 30];

/** Hero level of the n-th skill point (1-based), or null when the hero's points don't map to levels. */
export function skillPointLevel(n: number, note?: HeroNote | null): number | null {
  if (note?.nonStandardPoints) return null;
  return STANDARD_POINT_LEVELS[n - 1] ?? null;
}

/**
 * For each milestone, the 1-based point in `order` (ability ids) where it is reached, if it is.
 * `nameOf` maps an ability id to its internal name.
 */
export function milestonePoints(order: number[], note: HeroNote | null | undefined, nameOf: (id: number) => string | undefined) {
  const out: { point: number; label: string }[] = [];
  for (const m of note?.milestones ?? []) {
    const count = new Map<string, number>();
    for (let i = 0; i < order.length; i++) {
      const name = nameOf(order[i]!);
      if (!name) continue;
      count.set(name, (count.get(name) ?? 0) + 1);
      if (m.abilities.every((a) => (count.get(a) ?? 0) >= m.level)) { out.push({ point: i + 1, label: m.label }); break; }
    }
  }
  return out;
}
