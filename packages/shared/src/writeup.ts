/** One Aghanim's upgrade of a hero (heroes.upgrades). */
export interface HeroUpgrade { ability: string; newAbility: boolean; desc: string }
export interface HeroUpgrades { scepter: HeroUpgrade | null; shard: HeroUpgrade | null }

/** Shape of an LLM-written guide (`guide_writeups.writeup`), produced by the worker's writer. */

export interface WriteupItem { item: string; why: string }
export interface WriteupCombo { steps: string[]; note: string }

export interface GuideWriteup {
  /** 2–3 sentences: how the hero is played and what wins games in this patch. */
  summary: string;
  items: {
    start: { items: string[]; note: string };
    early: WriteupItem[];
    mid: WriteupItem[];
    late: WriteupItem[];
    situational: { item: string; when: string }[];
  };
  skills: {
    /** Basic abilities in the order they are maxed. */
    maxOrder: string[];
    /** Older writeups only (no longer written or shown). */
    route?: string;
    early?: string;
    talents: { level: number; pick: string; why: string }[];
  };
  /** null when the hero has no combo worth teaching (e.g. mostly passive heroes). */
  combos: { basic: WriteupCombo | null; advanced: WriteupCombo | null };
}

const str = { type: 'string' } as const;
const strs = { type: 'array', items: str } as const;
const obj = (properties: Record<string, unknown>) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
const itemList = { type: 'array', items: obj({ item: str, why: str }) };
const combo = obj({ steps: strs, note: str });

/** JSON schema (strict structured output) for GuideWriteup. */
export const WRITEUP_JSON_SCHEMA = obj({
  summary: str,
  items: obj({
    start: obj({ items: strs, note: str }),
    early: itemList, mid: itemList, late: itemList,
    situational: { type: 'array', items: obj({ item: str, when: str }) },
  }),
  skills: obj({
    maxOrder: strs,
    talents: { type: 'array', items: obj({ level: { type: 'integer' }, pick: str, why: str }) },
  }),
  combos: obj({ basic: { anyOf: [combo, { type: 'null' }] }, advanced: { anyOf: [combo, { type: 'null' }] } }),
});
