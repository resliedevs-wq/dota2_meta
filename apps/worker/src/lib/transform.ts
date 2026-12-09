import type { matches, matchPicksBans, matchPlayers } from '@dm/db';
import { ANONYMOUS_ACCOUNT_ID, type SteamMatch } from '../clients/steam.ts';

type MatchRow = typeof matches.$inferInsert;
type PlayerRow = typeof matchPlayers.$inferInsert;
type PickBanRow = typeof matchPicksBans.$inferInsert;

/** Steam/STRATZ player_slot: 0–4 Radiant, 128–132 Dire → our slot 0–9. */
export const toSlot = (playerSlot: number) => (playerSlot >= 128 ? playerSlot - 128 + 5 : playerSlot);

export function steamMatchToRows(m: SteamMatch, extra: { patchId: number | null; rankTier: number | null; divinePlus: boolean }) {
  const match: MatchRow = {
    id: m.match_id,
    seqNum: m.match_seq_num,
    startTime: new Date(m.start_time * 1000),
    durationS: m.duration,
    clusterId: m.cluster,
    lobbyType: m.lobby_type,
    gameMode: m.game_mode,
    radiantWin: m.radiant_win,
    patchId: extra.patchId,
    rankTier: extra.rankTier,
    divinePlus: extra.divinePlus,
    hasLeaver: m.players.some((p) => (p.leaver_status ?? 0) > 1),
  };

  const players: PlayerRow[] = m.players.map((p) => {
    const isRadiant = p.player_slot < 128;
    const skills = [...(p.ability_upgrades ?? [])].sort((a, b) => a.level - b.level);
    return {
      matchId: m.match_id,
      slot: toSlot(p.player_slot),
      accountId: p.account_id && p.account_id !== ANONYMOUS_ACCOUNT_ID ? p.account_id : null,
      heroId: p.hero_id,
      facetId: p.hero_variant ?? null,
      isRadiant,
      win: isRadiant === m.radiant_win,
      kills: p.kills,
      deaths: p.deaths,
      assists: p.assists,
      lastHits: p.last_hits,
      denies: p.denies,
      gpm: p.gold_per_min,
      xpm: p.xp_per_min,
      netWorth: p.net_worth ?? null,
      level: p.level,
      finalItems: [p.item_0, p.item_1, p.item_2, p.item_3, p.item_4, p.item_5],
      backpack: [p.backpack_0 ?? 0, p.backpack_1 ?? 0, p.backpack_2 ?? 0],
      neutralItem: p.item_neutral || null,
      leaverStatus: p.leaver_status ?? 0,
      skillAbilityIds: skills.map((s) => s.ability),
      skillTimes: skills.map((s) => s.time),
    };
  });

  const picksBans: PickBanRow[] = (m.picks_bans ?? []).map((pb) => ({
    matchId: m.match_id, order: pb.order, heroId: pb.hero_id, isPick: pb.is_pick, isRadiant: pb.team === 0,
  }));

  return { match, players, picksBans };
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
