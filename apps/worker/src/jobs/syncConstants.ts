import type { HeroUpgrades } from '@dm/shared';
import { abilities, clusters, heroAbilities, heroes, heroFacets, items, syncState, type Db } from '@dm/db';
import { isEuRegion } from '@dm/shared';
import { sql } from 'drizzle-orm';
import { fetchJson } from '../lib/http.ts';
import { valveHeroRows, type ValveHero } from '../lib/valveHeroes.ts';

const BASE = 'https://raw.githubusercontent.com/odota/dotaconstants/master/build';

interface DcHero { id: number; name: string; localized_name: string; primary_attr: string; attack_type: string; roles: string[]; img?: string; icon?: string }
interface DcHeroAbilities { abilities: string[]; talents: { name: string; level: number }[]; facets?: { id: number; name: string; title?: string; description?: string; deprecated?: string | boolean }[] }
interface DcAbility {
  dname?: string; img?: string; desc?: string; behavior?: string | string[]; dmg_type?: string; bkbpierce?: string;
  cd?: string | string[]; mc?: string | string[]; attrib?: { header?: string; key: string; value: string | string[]; generated?: boolean }[];
}
interface DcItem {
  id: number; dname?: string; cost?: number | null; qual?: string; components?: string[] | null; img?: string;
  abilities?: { type: string; title: string; description: string }[]; cd?: number | false; mc?: number | false; notes?: string;
}

const joinVals = (v: string | string[] | undefined) => (Array.isArray(v) ? v.join('/') : v) || null;

/** The parts of an ability the guide writer needs: what it does and its main numbers. */
interface DcAghs {
  hero_id: number; has_scepter: boolean; scepter_desc: string; scepter_skill_name: string; scepter_new_skill: boolean;
  has_shard: boolean; shard_desc: string; shard_skill_name: string; shard_new_skill: boolean;
}

function upgradesOf(a: DcAghs | undefined): HeroUpgrades | null {
  if (!a) return null;
  const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
  return {
    scepter: a.has_scepter ? { ability: a.scepter_skill_name, newAbility: a.scepter_new_skill, desc: clean(a.scepter_desc) } : null,
    shard: a.has_shard ? { ability: a.shard_skill_name, newAbility: a.shard_new_skill, desc: clean(a.shard_desc) } : null,
  };
}

function abilityInfo(a: DcAbility | undefined) {
  if (!a?.desc) return null;
  return {
    desc: a.desc, behavior: joinVals(a.behavior), dmgType: a.dmg_type ?? null, bkbPierce: a.bkbpierce ?? null,
    cd: joinVals(a.cd), mana: joinVals(a.mc),
    values: (a.attrib ?? []).filter((x) => x.header && !x.generated).slice(0, 8).map((x) => `${x.header} ${joinVals(x.value)}`),
  };
}

function itemInfo(it: DcItem) {
  if (!it.abilities?.length) return null;
  return {
    effects: it.abilities.map((x) => `${x.type} ${x.title}: ${x.description.replace(/\s+/g, ' ').trim()}`),
    cd: it.cd || null, mana: it.mc || null, notes: it.notes || null,
  };
}

/** Upsert helper: on conflict, overwrite every column except the key(s). */
function excludedSet(cols: string[]) {
  return Object.fromEntries(cols.map((c) => [c, sql.raw(`excluded.${c.replace(/[A-Z]/g, (m) => '_' + m.toLowerCase())}`)]));
}

async function chunked<T>(rows: T[], size: number, fn: (chunk: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += size) await fn(rows.slice(i, i + size));
}

export async function syncConstants(db: Db) {
  const [heroJson, heroAbilJson, abilityIds, abilityJson, itemJson, clusterJson, regionJson, aghsJson] = await Promise.all([
    fetchJson<Record<string, DcHero>>(`${BASE}/heroes.json`),
    fetchJson<Record<string, DcHeroAbilities>>(`${BASE}/hero_abilities.json`),
    fetchJson<Record<string, string>>(`${BASE}/ability_ids.json`),
    fetchJson<Record<string, DcAbility>>(`${BASE}/abilities.json`),
    fetchJson<Record<string, DcItem>>(`${BASE}/items.json`),
    fetchJson<Record<string, number>>(`${BASE}/cluster.json`),
    fetchJson<Record<string, string>>(`${BASE}/region.json`),
    fetchJson<DcAghs[]>(`${BASE}/aghs_desc.json`),
  ]);
  const aghsByHero = new Map(aghsJson.map((a) => [a.hero_id, a]));

  const heroRows = Object.values(heroJson).map((h) => ({
    id: h.id,
    name: h.name,
    slug: h.name.replace('npc_dota_hero_', ''),
    localizedName: h.localized_name,
    primaryAttr: h.primary_attr,
    attackType: h.attack_type,
    roles: h.roles ?? [],
    img: h.img ?? null,
    icon: h.icon ?? null,
    upgrades: upgradesOf(aghsByHero.get(h.id)),
    updatedAt: new Date(),
  }));

  const abilityRows = Object.entries(abilityIds)
    .filter(([id]) => Number(id) > 0)
    .map(([id, name]) => ({
      id: Number(id),
      name,
      dname: abilityJson[name]?.dname ?? null,
      isTalent: name.startsWith('special_bonus'),
      img: abilityJson[name]?.img ?? null,
      info: abilityInfo(abilityJson[name]),
      updatedAt: new Date(),
    }));
  const abilityIdByName = new Map(abilityRows.map((a) => [a.name, a.id]));
  const heroIdByName = new Map(heroRows.map((h) => [h.name, h.id]));

  const heroAbilityRows: (typeof heroAbilities.$inferInsert)[] = [];
  const facetRows: (typeof heroFacets.$inferInsert)[] = [];
  for (const [heroName, ha] of Object.entries(heroAbilJson)) {
    const heroId = heroIdByName.get(heroName);
    if (heroId == null) continue;
    ha.abilities.forEach((name, sort) => {
      const abilityId = abilityIdByName.get(name);
      if (abilityId != null && name !== 'generic_hidden') heroAbilityRows.push({ heroId, abilityId, kind: 'ability', sort, talentTier: null });
    });
    ha.talents.forEach((t, sort) => {
      const abilityId = abilityIdByName.get(t.name);
      if (abilityId != null) heroAbilityRows.push({ heroId, abilityId, kind: 'talent', sort, talentTier: t.level });
    });
    for (const f of ha.facets ?? []) {
      facetRows.push({
        heroId, facetId: f.id, name: f.name, title: f.title ?? null, description: f.description ?? null,
        deprecated: f.deprecated === true || f.deprecated === 'true', updatedAt: new Date(),
      });
    }
  }

  // Heroes Valve already lists but dotaconstants hasn't added yet (a brand-new hero): use Valve's own data.
  const fallbackHeroes = await valveFallback(new Set(heroRows.map((h) => h.id)));
  const knownAbility = new Set(abilityRows.map((a) => a.id));
  for (const f of fallbackHeroes) {
    heroRows.push(f.heroRow);
    for (const a of f.abilityRows) if (!knownAbility.has(a.id)) { abilityRows.push(a); knownAbility.add(a.id); }
    heroAbilityRows.push(...f.heroAbilityRows);
  }

  const itemRows = Object.entries(itemJson).map(([name, it]) => ({
    id: it.id,
    name,
    dname: it.dname ?? null,
    cost: it.cost ?? null,
    qual: it.qual || null,
    components: it.components ?? null,
    isRecipe: name.startsWith('recipe_'),
    img: it.img ?? null,
    info: itemInfo(it),
    updatedAt: new Date(),
  }));

  const clusterRows = Object.entries(clusterJson).map(([id, regionId]) => ({
    id: Number(id), regionId, regionName: regionJson[String(regionId)] ?? null, isEu: isEuRegion(regionId),
  }));

  await db.transaction(async (tx) => {
    await tx.insert(heroes).values(heroRows).onConflictDoUpdate({
      target: heroes.id, set: excludedSet(['name', 'slug', 'localizedName', 'primaryAttr', 'attackType', 'roles', 'img', 'icon', 'upgrades', 'updatedAt']),
    });
    await chunked(abilityRows, 1000, (c) => tx.insert(abilities).values(c).onConflictDoUpdate({
      target: abilities.id, set: excludedSet(['name', 'dname', 'isTalent', 'img', 'info', 'updatedAt']),
    }));
    // Hero ↔ ability links are fully derived, so replace them.
    await tx.delete(heroAbilities);
    await chunked(heroAbilityRows, 1000, (c) => tx.insert(heroAbilities).values(c).onConflictDoNothing());
    await tx.insert(heroFacets).values(facetRows).onConflictDoUpdate({
      target: [heroFacets.heroId, heroFacets.facetId], set: excludedSet(['name', 'title', 'description', 'deprecated', 'updatedAt']),
    });
    await chunked(itemRows, 1000, (c) => tx.insert(items).values(c).onConflictDoUpdate({
      target: items.id, set: excludedSet(['name', 'dname', 'cost', 'qual', 'components', 'isRecipe', 'img', 'info', 'updatedAt']),
    }));
    await tx.insert(clusters).values(clusterRows).onConflictDoUpdate({
      target: clusters.id, set: excludedSet(['regionId', 'regionName', 'isEu']),
    });
    await tx.insert(syncState).values({ key: 'constants', value: { syncedAt: new Date().toISOString() } })
      .onConflictDoUpdate({ target: syncState.key, set: { value: sql`excluded.value`, updatedAt: new Date() } });
  });

  const summary = {
    heroes: heroRows.length, abilities: abilityRows.length, heroAbilities: heroAbilityRows.length,
    facets: facetRows.length, items: itemRows.length, clusters: clusterRows.length,
    euClusters: clusterRows.filter((c) => c.isEu).length,
    ...(fallbackHeroes.length ? { fromValve: fallbackHeroes.map((f) => f.heroRow.localizedName) } : {}),
  };
  console.log('[sync-constants]', JSON.stringify(summary));
  return summary;
}

const VALVE_FEED = 'https://www.dota2.com/datafeed';

/** Valve-sourced rows for heroes missing from dotaconstants. Never fails the sync: on error it logs and returns none. */
async function valveFallback(known: Set<number>) {
  try {
    const list = await fetchJson<{ result: { data: { heroes: { id: number }[] } } }>(`${VALVE_FEED}/herolist?language=english`);
    const missing = list.result.data.heroes.map((h) => h.id).filter((id) => !known.has(id));
    const out = [];
    for (const id of missing) {
      const d = await fetchJson<{ result: { data: { heroes: ValveHero[] } } }>(`${VALVE_FEED}/herodata?language=english&hero_id=${id}`);
      const h = d.result?.data?.heroes?.[0];
      if (h?.abilities?.length) out.push(valveHeroRows(h));
    }
    return out;
  } catch (err) {
    console.warn('[sync-constants] Valve hero fallback failed:', (err as Error).message);
    return [];
  }
}
