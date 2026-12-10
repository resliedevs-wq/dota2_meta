import type { HeroUpgrade, HeroUpgrades } from '@dm/shared';

/**
 * Fallback hero constants from Valve's own datafeed (dota2.com/datafeed/herodata), for heroes that
 * odota/dotaconstants hasn't added yet (a new hero can take days or weeks to appear there). It produces
 * the same row shapes as syncConstants; once dotaconstants has the hero, its rows win.
 */

export interface ValveSpecial {
  name: string; values_float: number[]; values_shard?: number[]; values_scepter?: number[]; is_percentage: boolean; heading_loc: string;
  bonuses: { name: string; value: number; operation: number }[];
}
export interface ValveAbility {
  id: number; name: string; name_loc: string; desc_loc: string; shard_loc: string; scepter_loc: string;
  behavior: string; damage: number; immunity: number; cooldowns: number[]; mana_costs: number[];
  special_values: ValveSpecial[];
  ability_has_shard: boolean; ability_has_scepter: boolean;
  ability_is_granted_by_shard: boolean; ability_is_granted_by_scepter: boolean;
}
export interface ValveHero {
  id: number; name: string; name_loc: string; primary_attr: number; attack_capability: number; role_levels: number[];
  abilities: ValveAbility[]; talents: { id: number; name: string; name_loc: string }[];
}

const ROLES = ['Carry', 'Support', 'Nuker', 'Disabler', 'Jungler', 'Durable', 'Escape', 'Pusher', 'Initiator'];
const ATTR = ['str', 'agi', 'int', 'all'];
const DMG: Record<number, string> = { 1: 'Physical', 2: 'Magical', 4: 'Pure' };
const BKB: Record<number, string> = { 3: 'Yes', 4: 'No' };
const BEHAVIOR: [bigint, string][] = [[2n, 'Passive'], [4n, 'No Target'], [8n, 'Unit Target'], [16n, 'Point Target'], [32n, 'AOE'], [128n, 'Channeled'], [512n, 'Toggle']];

const num = (v: number) => String(+v.toFixed(2));
const series = (vs: number[], pct = false) => {
  const u = vs.every((v) => v === vs[0]) ? vs.slice(0, 1) : vs;
  return u.length ? u.map((v) => num(v) + (pct ? '%' : '')).join('/') : null;
};
const clean = (s: string) => s.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

/** "%latch_range%" → "650/700/750/800", "%%" → "%" (Valve writes the % sign of a percentage itself). */
function fillDesc(text: string, sv: ValveSpecial[], upgrade?: 'shard' | 'scepter') {
  const byName = new Map(sv.map((s) => [s.name, s]));
  return clean(text.replace(/%([a-zA-Z0-9_]*)%/g, (m, k: string) => {
    if (!k) return '%';
    const s = byName.get(k);
    // Shard/Scepter text uses the upgraded numbers, which Valve keeps apart (the base value is often 0).
    const up = upgrade === 'shard' ? s?.values_shard : upgrade === 'scepter' ? s?.values_scepter : undefined;
    return s ? series(up?.length ? up : s.values_float) ?? m : m;
  }));
}

function behaviorText(b: string) {
  let bits: bigint;
  try { bits = BigInt(b); } catch { return null; }
  const out = BEHAVIOR.filter(([bit]) => bits & bit).map(([, t]) => t);
  return out.length ? out.join('/') : null;
}

export function valveHeroRows(h: ValveHero) {
  const slug = h.name.replace('npc_dota_hero_', '');
  const now = new Date();
  const abilities = h.abilities.filter((a) => a.name_loc);

  const abilityRows = abilities.map((a) => ({
    id: a.id, name: a.name, dname: a.name_loc, isTalent: false,
    img: `/apps/dota2/images/dota_react/abilities/${a.name}.png`,
    info: a.desc_loc ? {
      desc: fillDesc(a.desc_loc, a.special_values), behavior: behaviorText(a.behavior), dmgType: DMG[a.damage] ?? null, bkbPierce: BKB[a.immunity] ?? null,
      cd: series(a.cooldowns.filter((v) => v > 0)), mana: series(a.mana_costs.filter((v) => v > 0)),
      values: a.special_values.filter((s) => s.heading_loc && s.values_float.length).slice(0, 8).map((s) => `${s.heading_loc} ${series(s.values_float, s.is_percentage)}`),
    } : null,
    updatedAt: now,
  }));

  // Talent text has "{s:bonus_<special>}" slots; the value is the bonus this talent adds to that special value.
  const bonus = new Map<string, number>();
  for (const a of h.abilities) for (const s of a.special_values) for (const b of s.bonuses) bonus.set(`${b.name}|${s.name}`, b.value);
  const talentRows = h.talents.map((t) => ({
    id: t.id, name: t.name, isTalent: true, img: null, info: null, updatedAt: now,
    dname: clean(t.name_loc.replace(/\{s:bonus_([a-zA-Z0-9_]+)\}/g, (m, k: string) => {
      const v = bonus.get(`${t.name}|${k}`);
      return v == null ? m : num(v);
    })),
  }));

  const heroAbilityRows = [
    ...abilities.map((a, sort) => ({ heroId: h.id, abilityId: a.id, kind: 'ability' as const, sort, talentTier: null })),
    // Valve lists talents bottom-up in pairs: level 10, 10, 15, 15, 20, 20, 25, 25 (tier 1-4).
    ...h.talents.map((t, sort) => ({ heroId: h.id, abilityId: t.id, kind: 'talent' as const, sort, talentTier: Math.floor(sort / 2) + 1 })),
  ];

  const upgrade = (kind: 'shard' | 'scepter'): HeroUpgrade | null => {
    const granted = abilities.filter((a) => (kind === 'shard' ? a.ability_is_granted_by_shard : a.ability_is_granted_by_scepter));
    const changed = abilities.filter((a) => (kind === 'shard' ? a.shard_loc : a.scepter_loc));
    const parts = [
      ...granted.map((a) => ({ a, newAbility: true, desc: fillDesc(a.desc_loc, a.special_values, kind) })),
      ...changed.map((a) => ({ a, newAbility: false, desc: fillDesc(kind === 'shard' ? a.shard_loc : a.scepter_loc, a.special_values, kind) })),
    ];
    if (!parts.length) return null;
    return {
      ability: parts.map((p) => p.a.name_loc).join(' + '),
      newAbility: parts.every((p) => p.newAbility),
      desc: parts.length === 1 ? parts[0]!.desc : parts.map((p) => `${p.a.name_loc}: ${p.desc}`).join(' '),
    };
  };
  const upgrades: HeroUpgrades = { shard: upgrade('shard'), scepter: upgrade('scepter') };

  const heroRow = {
    id: h.id, name: h.name, slug, localizedName: h.name_loc,
    primaryAttr: ATTR[h.primary_attr] ?? 'all', attackType: h.attack_capability === 2 ? 'Ranged' : 'Melee',
    roles: ROLES.filter((_, i) => (h.role_levels[i] ?? 0) > 0),
    img: `/apps/dota2/images/dota_react/heroes/${slug}.png?`, icon: `/apps/dota2/images/dota_react/heroes/icons/${slug}.png?`,
    upgrades, updatedAt: now,
  };
  return { heroRow, abilityRows: [...abilityRows, ...talentRows], heroAbilityRows };
}
