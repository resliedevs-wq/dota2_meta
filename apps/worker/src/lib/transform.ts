import type { matchPicksBans, matchPlayers } from '@dm/db';

type PlayerRow = typeof matchPlayers.$inferInsert;
type PickBanRow = typeof matchPicksBans.$inferInsert;

/** Steam/STRATZ player_slot: 0–4 Radiant, 128–132 Dire → our slot 0–9. */
export const toSlot = (playerSlot: number) => (playerSlot >= 128 ? playerSlot - 128 + 5 : playerSlot);

/** STRATZ leaver enum in Valve's numeric order (anything above 1 = left the game). */
const LEAVER_CODES = ['NONE', 'DISCONNECTED', 'DISCONNECTED_TOO_LONG', 'ABANDONED', 'AFK', 'NEVER_CONNECTED', 'NEVER_CONNECTED_TOO_LONG'];
export const leaverCode = (s: string | null | undefined) => Math.max(0, LEAVER_CODES.indexOf(s ?? 'NONE'));

/** The STRATZ match fields the pipeline stores (one GraphQL selection, 50 matches per call). */
export const STRATZ_MATCH_FIELDS = `id parsedDateTime topLaneOutcome midLaneOutcome bottomLaneOutcome
  pickBans { isPick heroId bannedHeroId isRadiant }
  players { playerSlot heroId isRadiant isVictory steamAccountId steamAccount { isAnonymous seasonRank }
    kills deaths assists numLastHits numDenies goldPerMinute experiencePerMinute networth level leaverStatus
    item0Id item1Id item2Id item3Id item4Id item5Id backpack0Id backpack1Id backpack2Id neutral0Id variant
    position lane abilities { abilityId time } heroDamage towerDamage heroHealing
    stats { itemPurchases { itemId time } heroDamagePerMinute killEvents { time }
      heroDamageReport { dealtTotal { physicalDamage magicalDamage pureDamage stunCount stunDuration disableCount disableDuration slowCount slowDuration }
        dealtSourceAbility { abilityId count amount } dealtSourceItem { itemId count amount } } } }`;

export interface StratzPlayer {
  playerSlot: number; heroId: number; isRadiant: boolean; isVictory: boolean;
  steamAccountId: number | null; steamAccount: { isAnonymous: boolean | null; seasonRank: number | null } | null;
  kills: number; deaths: number; assists: number; numLastHits: number; numDenies: number;
  goldPerMinute: number; experiencePerMinute: number; networth: number | null; level: number; leaverStatus: string | null;
  item0Id: number | null; item1Id: number | null; item2Id: number | null; item3Id: number | null; item4Id: number | null; item5Id: number | null;
  backpack0Id: number | null; backpack1Id: number | null; backpack2Id: number | null; neutral0Id: number | null; variant: number | null;
  position: string | null; lane: LaneEnum | null;
  abilities: { abilityId: number; time: number }[] | null;
  heroDamage?: number | null; towerDamage?: number | null; heroHealing?: number | null;
  stats: {
    itemPurchases: { itemId: number; time: number }[] | null;
    heroDamagePerMinute?: number[] | null;
    killEvents?: { time: number }[] | null;
    heroDamageReport?: {
      dealtTotal: {
        physicalDamage: number | null; magicalDamage: number | null; pureDamage: number | null;
        stunCount: number | null; stunDuration: number | null; disableCount: number | null; disableDuration: number | null;
        slowCount: number | null; slowDuration: number | null;
      } | null;
      dealtSourceAbility: { abilityId: number; count: number; amount: number }[] | null;
      dealtSourceItem: { itemId: number; count: number; amount: number }[] | null;
    } | null;
  } | null;
}

export interface StratzMatch {
  id: number;
  parsedDateTime: number | null;
  topLaneOutcome: LaneOutcomeEnum | null; midLaneOutcome: LaneOutcomeEnum | null; bottomLaneOutcome: LaneOutcomeEnum | null;
  pickBans: { isPick: boolean; heroId: number | null; bannedHeroId: number | null; isRadiant: boolean | null }[] | null;
  players: StratzPlayer[] | null;
}

/**
 * STRATZ match → our player and pick/ban rows. Position, lane result and timed purchases are only
 * filled for parsed matches. Skill times are game-clock seconds (negative = before the horn).
 */
export function stratzMatchToRows(d: StratzMatch) {
  const parsed = !!d.parsedDateTime;
  const outcomes = { top: d.topLaneOutcome, mid: d.midLaneOutcome, bottom: d.bottomLaneOutcome };
  const players: PlayerRow[] = (d.players ?? []).map((p) => {
    const skills = [...(p.abilities ?? [])].filter((a) => a.abilityId > 0).sort((a, b) => a.time - b.time);
    const purchases = parsed ? [...(p.stats?.itemPurchases ?? [])].sort((a, b) => a.time - b.time) : [];
    return {
      matchId: d.id,
      slot: toSlot(p.playerSlot),
      accountId: p.steamAccountId ?? null,
      accountPublic: !!p.steamAccountId && p.steamAccount?.isAnonymous === false,
      heroId: p.heroId,
      facetId: p.variant ?? null,
      isRadiant: p.isRadiant,
      win: p.isVictory,
      kills: p.kills, deaths: p.deaths, assists: p.assists,
      lastHits: p.numLastHits, denies: p.numDenies,
      gpm: p.goldPerMinute, xpm: p.experiencePerMinute,
      netWorth: p.networth ?? null,
      level: p.level,
      finalItems: [p.item0Id, p.item1Id, p.item2Id, p.item3Id, p.item4Id, p.item5Id].map((i) => i ?? 0),
      backpack: [p.backpack0Id, p.backpack1Id, p.backpack2Id].map((i) => i ?? 0),
      neutralItem: p.neutral0Id || null,
      leaverStatus: leaverCode(p.leaverStatus),
      position: parsed ? positionNumber(p.position) : null,
      lane: parsed && p.lane && p.lane !== 'UNKNOWN' ? p.lane : null,
      laneOutcome: parsed ? laneOutcomeFor(p.isRadiant, p.lane, outcomes) : null,
      purchaseItemIds: purchases.length ? purchases.map((x) => x.itemId) : null,
      purchaseTimes: purchases.length ? purchases.map((x) => x.time) : null,
      skillAbilityIds: skills.map((s) => s.abilityId),
      skillTimes: skills.map((s) => s.time),
      ...combatStats(parsed ? p : null),
    };
  });
  const picksBans: PickBanRow[] = (d.pickBans ?? []).flatMap((pb, order) => {
    const heroId = pb.isPick ? pb.heroId : pb.bannedHeroId;
    return heroId ? [{ matchId: d.id, order, heroId, isPick: pb.isPick, isRadiant: pb.isRadiant }] : [];
  });
  return { players, picksBans, parsed, hasLeaver: players.some((p) => (p.leaverStatus ?? 0) > 1) };
}

/** STRATZ's combat stats for a parsed match's player; all null otherwise. */
export function combatStats(p: StratzPlayer | null) {
  const r = p?.stats?.heroDamageReport;
  const t = r?.dealtTotal;
  const abil = (r?.dealtSourceAbility ?? []).filter((a) => a.abilityId > 0);
  const item = (r?.dealtSourceItem ?? []).filter((a) => a.itemId > 0);
  const n = (x: number | null | undefined) => (x == null ? null : Math.round(x));
  return {
    heroDamage: n(p?.heroDamage), towerDamage: n(p?.towerDamage), heroHealing: n(p?.heroHealing),
    dmgPhysical: n(t?.physicalDamage), dmgMagical: n(t?.magicalDamage), dmgPure: n(t?.pureDamage),
    stunCount: n(t?.stunCount), stunCs: n(t?.stunDuration),
    disableCount: n(t?.disableCount), disableCs: n(t?.disableDuration),
    slowCount: n(t?.slowCount), slowCs: n(t?.slowDuration),
    heroDamagePerMin: p?.stats?.heroDamagePerMinute?.map((x) => Math.round(x ?? 0)) ?? null,
    abilityDmgIds: r ? abil.map((a) => a.abilityId) : null, abilityDmgHits: r ? abil.map((a) => a.count) : null, abilityDmg: r ? abil.map((a) => a.amount) : null,
    itemDmgIds: r ? item.map((a) => a.itemId) : null, itemDmgHits: r ? item.map((a) => a.count) : null, itemDmg: r ? item.map((a) => a.amount) : null,
    killTimes: p?.stats?.killEvents?.map((k) => k.time) ?? null,
  };
}

/** The cast fields of a player in OpenDota's parsed match (keys: ability and hero internal names). */
export interface OdCastPlayer {
  ability_uses?: Record<string, number> | null;
  ability_targets?: Record<string, Record<string, number>> | null;
  hero_hits?: Record<string, number> | null;
}

/**
 * Per ability, from OpenDota's replay parse: damage hits on heroes (every damage instance, so a
 * damage-over-time disable counts each tick), casts aimed at an enemy hero, all casts, and the
 * ability's average level over the game from its first point on: Σ(end − tᵢ) / (end − t₁) over the
 * times tᵢ its points were learned (STRATZ's skill times), so a level reached late counts for little
 * (0 = never learned, e.g. Shard-granted). Abilities we don't know the id of are left out.
 */
export function odCastStats(p: OdCastPlayer, enemyHeroNames: Set<string>, abilityIds: Map<string, number>,
  skills: { abilityId: number; time: number }[], durationS: number) {
  const by = new Map<number, { hits: number; targeted: number; casts: number }>();
  const get = (name: string) => {
    const id = abilityIds.get(name);
    return id == null ? null : by.get(id) ?? by.set(id, { hits: 0, targeted: 0, casts: 0 }).get(id)!;
  };
  for (const [name, n] of Object.entries(p.ability_uses ?? {})) { const x = get(name); if (x) x.casts += n; }
  for (const [name, n] of Object.entries(p.hero_hits ?? {})) { const x = get(name); if (x) x.hits += n; }
  for (const [name, targets] of Object.entries(p.ability_targets ?? {})) {
    const x = get(name);
    if (x) for (const [hero, n] of Object.entries(targets)) if (enemyHeroNames.has(hero)) x.targeted += n;
  }
  const ids = [...by.keys()].sort((a, b) => a - b);
  return {
    castAbilityIds: ids,
    castEnemyHits: ids.map((id) => by.get(id)!.hits),
    castTargeted: ids.map((id) => by.get(id)!.targeted),
    castCount: ids.map((id) => by.get(id)!.casts),
    castAvgLevel: ids.map((id) => avgLevel(skills.filter((s) => s.abilityId === id).map((s) => s.time), durationS)),
  };
}

export function avgLevel(times: number[], end: number) {
  if (!times.length) return 0;
  const t1 = Math.min(...times);
  if (end <= t1) return times.length;
  return Math.round(times.reduce((sum, t) => sum + Math.max(0, end - t), 0) / (end - t1) * 100) / 100;
}

export type LaneOutcomeEnum = 'TIE' | 'RADIANT_VICTORY' | 'RADIANT_STOMP' | 'DIRE_VICTORY' | 'DIRE_STOMP';
export type LaneEnum = 'SAFE_LANE' | 'MID_LANE' | 'OFF_LANE' | 'JUNGLE' | 'ROAMING' | 'UNKNOWN';

/**
 * Map a player's lane to the map lane: Radiant safe = bottom, Radiant off = top, Dire the reverse.
 * Returns the lane result from that player's point of view.
 */
export function laneOutcomeFor(
  isRadiant: boolean,
  lane: LaneEnum | null | undefined,
  outcomes: { top?: LaneOutcomeEnum | null; mid?: LaneOutcomeEnum | null; bottom?: LaneOutcomeEnum | null },
): string | null {
  let mapLane: 'top' | 'mid' | 'bottom' | null = null;
  if (lane === 'MID_LANE') mapLane = 'mid';
  else if (lane === 'SAFE_LANE') mapLane = isRadiant ? 'bottom' : 'top';
  else if (lane === 'OFF_LANE') mapLane = isRadiant ? 'top' : 'bottom';
  const o = mapLane ? outcomes[mapLane] : null;
  if (!o) return null;
  if (o === 'TIE') return 'draw';
  const radiantWon = o.startsWith('RADIANT');
  const stomp = o.endsWith('STOMP');
  const won = radiantWon === isRadiant;
  return `${stomp ? 'stomp_' : ''}${won ? 'win' : 'loss'}`;
}

/** STRATZ POSITION_3 → 3 */
export function positionNumber(pos: string | null | undefined): number | null {
  const m = pos?.match(/^POSITION_([1-5])$/);
  return m ? Number(m[1]) : null;
}
