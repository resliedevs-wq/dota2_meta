import { describe, expect, it } from 'vitest';
import type { SteamMatch } from '../clients/steam.ts';
import { isWanted } from '../loops/steamIngest.ts';
import { laneOutcomeFor, positionNumber, steamMatchToRows, toSlot } from './transform.ts';

const player = (slot: number, extra: Partial<SteamMatch['players'][number]> = {}) => ({
  account_id: 4294967295, player_slot: slot, hero_id: 10 + slot, hero_variant: 1,
  item_0: 1, item_1: 2, item_2: 0, item_3: 0, item_4: 0, item_5: 0, item_neutral: 1500,
  kills: 1, deaths: 2, assists: 3, last_hits: 4, denies: 5, gold_per_min: 400, xp_per_min: 500, level: 20,
  ability_upgrades: [{ ability: 7, time: 300, level: 2 }, { ability: 5, time: 100, level: 1 }],
  ...extra,
});

const match: SteamMatch = {
  match_id: 1, match_seq_num: 2, start_time: 1_800_000_000, duration: 2400, radiant_win: false,
  cluster: 186, lobby_type: 7, game_mode: 22, human_players: 10,
  players: [0, 1, 2, 3, 4, 128, 129, 130, 131, 132].map((s) => player(s, s === 129 ? { account_id: 42, leaver_status: 2 } : {})),
  picks_bans: [{ is_pick: false, hero_id: 99, team: 1, order: 0 }],
};

describe('steamMatchToRows', () => {
  const rows = steamMatchToRows(match, { patchId: 3, rankTier: 75, divinePlus: true });

  it('maps slots, teams, wins and anonymous accounts', () => {
    expect(rows.players.map((p) => p.slot)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(rows.players[0]).toMatchObject({ isRadiant: true, win: false, accountId: null, facetId: 1, neutralItem: 1500 });
    expect(rows.players[6]).toMatchObject({ isRadiant: false, win: true, accountId: 42 });
  });

  it('orders the skill build by hero level', () => {
    expect(rows.players[0]!.skillAbilityIds).toEqual([5, 7]);
    expect(rows.players[0]!.skillTimes).toEqual([100, 300]);
  });

  it('flags leavers and maps bans', () => {
    expect(rows.match).toMatchObject({ id: 1, hasLeaver: true, patchId: 3, rankTier: 75, durationS: 2400 });
    expect(rows.picksBans).toEqual([{ matchId: 1, order: 0, heroId: 99, isPick: false, isRadiant: false }]);
  });
});

describe('isWanted', () => {
  const eu = new Set([186]);
  it('keeps EU ranked All Pick with 10 humans only', () => {
    expect(isWanted(match, eu)).toBe(true);
    expect(isWanted({ ...match, cluster: 121 }, eu)).toBe(false);
    expect(isWanted({ ...match, game_mode: 23 }, eu)).toBe(false);
    expect(isWanted({ ...match, lobby_type: 0 }, eu)).toBe(false);
    expect(isWanted({ ...match, human_players: 9 }, eu)).toBe(false);
  });
});

describe('laneOutcomeFor', () => {
  const outcomes = { top: 'DIRE_STOMP', mid: 'TIE', bottom: 'RADIANT_VICTORY' } as const;
  it('maps safe/off lanes to map lanes per team', () => {
    expect(laneOutcomeFor(true, 'SAFE_LANE', outcomes)).toBe('win'); // radiant safe = bottom
    expect(laneOutcomeFor(true, 'OFF_LANE', outcomes)).toBe('stomp_loss'); // radiant off = top
    expect(laneOutcomeFor(false, 'SAFE_LANE', outcomes)).toBe('stomp_win'); // dire safe = top
    expect(laneOutcomeFor(false, 'OFF_LANE', outcomes)).toBe('loss'); // dire off = bottom
    expect(laneOutcomeFor(false, 'MID_LANE', outcomes)).toBe('draw');
    expect(laneOutcomeFor(true, 'JUNGLE', outcomes)).toBeNull();
  });
});

describe('small helpers', () => {
  it('toSlot / positionNumber', () => {
    expect(toSlot(3)).toBe(3);
    expect(toSlot(130)).toBe(7);
    expect(positionNumber('POSITION_4')).toBe(4);
    expect(positionNumber('UNKNOWN')).toBeNull();
  });
});
