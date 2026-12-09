/**
 * Turns the official dota2.com patch-notes JSON into flat rows and guesses whether each line
 * is a buff or a nerf. The guess is a heuristic ("from A to B" + whether lower is better for
 * that stat); anything it can't read confidently is 'unknown' rather than wrong.
 */

/** Bump when parsing/classification changes: stored notes are re-imported on the next run. */
export const PARSER_VERSION = 2;

export type EntityType = 'general' | 'hero' | 'ability' | 'talent' | 'item' | 'neutral_item' | 'neutral_creep';
export type Direction = 'buff' | 'nerf' | 'neutral' | 'unknown';

export interface RawNote { note?: string; indent_level?: number; hide_dot?: boolean; info?: string }
export interface RawPatchNotes {
  patch_number?: string;
  patch_timestamp?: number;
  general_notes?: { title?: string; generic?: RawNote[] }[];
  items?: { ability_id?: number; title?: string; is_general_note?: boolean; ability_notes?: RawNote[] }[];
  neutral_items?: { ability_id?: number; title?: string; is_general_note?: boolean; ability_notes?: RawNote[] }[];
  heroes?: { hero_id: number; hero_notes?: RawNote[]; talent_notes?: RawNote[]; abilities?: { ability_id: number; ability_notes?: RawNote[] }[] }[];
  neutral_creeps?: { name?: string; localized_name?: string; neutral_creep_notes?: RawNote[] }[];
}

export interface ChangeRow {
  entityType: EntityType;
  entityId: number | null;
  heroId: number | null;
  section: string | null;
  note: string;
  indent: number;
  direction: Direction;
  sort: number;
}

/** Stats where a smaller number is better for the owner of the hero/item. */
const LOWER_IS_BETTER = [
  /cooldown/i, /mana cost/i, /health cost/i, /\bcost\b/i, /\bprice\b/i, /cast point/i, /cast time/i,
  /\bdelay\b/i, /base attack time/i, /\bBAT\b/, /attack point/i, /respawn/i, /channel(ing)? time/i,
  /\bpenalty\b/i, /self[- ]damage/i, /buyback/i, /recharge time/i, /charge restore time/i,
  /restore time/i, /backswing/i, /requirement/i,
];
const UNREADABLE = /\b(no longer|now|replaced|reworked|swapped|moved|rescaled|removed|changed|can no longer|instead)\b/i;

const stripHtml = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

function sumNumbers(s: string): number | null {
  const nums = s.match(/-?\d+(\.\d+)?/g);
  return nums ? nums.reduce((a, n) => a + Number(n), 0) : null;
}

export function classifyNote(rawNote: string): Direction {
  const note = stripHtml(rawNote);
  if (!note) return 'neutral';

  // Valve's verb is authoritative ("Cooldown increased from 45.75s - 0.75s per level to …").
  // The numbers only decide when there is no clear verb (e.g. "rescaled from 10/20 to 12/18").
  let up: boolean | null = null;
  if (/\b(increased|raised|improved)\b/i.test(note)) up = true;
  else if (/\b(decreased|reduced|lowered)\b/i.test(note)) up = false;
  const fromTo = note.match(/from\s+(.+?)\s+to\s+(.+?)(?:\.|$|,|\s+\()/i);
  if (up == null && fromTo) {
    const a = sumNumbers(fromTo[1]!);
    const b = sumNumbers(fromTo[2]!);
    if (a != null && b != null && a !== b) up = b > a;
  }
  if (up == null || (!fromTo && UNREADABLE.test(note))) return 'unknown';

  const stat = fromTo ? note.slice(0, fromTo.index) : note;
  const lowerBetter = LOWER_IS_BETTER.some((re) => re.test(stat));
  return up !== lowerBetter ? 'buff' : 'nerf';
}

/** Units Valve lists as their own "hero" entry; folded into the owning hero. */
const HERO_ALIASES: Record<number, { heroId: number; section: string }> = {
  1961: { heroId: 80, section: 'Spirit Bear' }, // Lone Druid
};

export function flattenPatchNotes(n: RawPatchNotes): ChangeRow[] {
  const rows: ChangeRow[] = [];
  const push = (entityType: EntityType, entityId: number | null, heroId: number | null, section: string | null, notes: RawNote[] | undefined) => {
    for (const raw of notes ?? []) {
      const note = stripHtml(raw.note ?? '');
      if (!note) continue;
      const isSubtitle = raw.hide_dot === true || /class="Subtitle"/.test(raw.note ?? '');
      rows.push({
        entityType, entityId, heroId, section, note,
        indent: raw.indent_level ?? 1,
        direction: isSubtitle ? 'neutral' : classifyNote(note),
        sort: rows.length,
      });
    }
  };

  for (const g of n.general_notes ?? []) push('general', null, null, g.title ?? null, g.generic);

  for (const [list, type] of [[n.items, 'item'], [n.neutral_items, 'neutral_item']] as const) {
    let section: string | null = null;
    for (const it of list ?? []) {
      if (it.is_general_note) { section = it.title ?? section; continue; }
      push(type, it.ability_id && it.ability_id > 0 ? it.ability_id : null, null, section, it.ability_notes);
    }
  }

  for (const h of n.heroes ?? []) {
    const alias = HERO_ALIASES[h.hero_id];
    const heroId = alias?.heroId ?? h.hero_id;
    const section = alias?.section ?? null;
    push('hero', heroId, heroId, section, h.hero_notes);
    for (const a of h.abilities ?? []) push('ability', a.ability_id, heroId, section, a.ability_notes);
    push('talent', null, heroId, section, h.talent_notes);
  }

  for (const c of n.neutral_creeps ?? []) push('neutral_creep', null, null, c.localized_name ?? c.name ?? null, c.neutral_creep_notes);

  return rows;
}

/** "7.42a" → "7.42" */
export function majorVersion(version: string): string {
  return version.replace(/[a-z]+$/i, '');
}
