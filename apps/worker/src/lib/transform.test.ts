import { describe, expect, it } from 'vitest';
import { avgLevel, odCastStats, laneOutcomeFor, leaverCode, positionNumber, stratzMatchToRows, toSlot, type StratzMatch, type StratzPlayer } from './transform.ts';

const player = (slot: number, extra: Partial<StratzPlayer> = {}): StratzPlayer => ({
  playerSlot: slot, heroId: 10 + slot, isRadiant: slot < 128, isVictory: slot >= 128,
  steamAccountId: 100 + slot, steamAccount: { isAnonymous: true, seasonRank: 75 },
  kills: 1, deaths: 2, assists: 3, numLastHits: 4, numDenies: 5, goldPerMinute: 400, experiencePerMinute: 500, networth: 9000, level: 20,
  leaverStatus: 'NONE', item0Id: 1, item1Id: 2, item2Id: null, item3Id: null, item4Id: null, item5Id: null,
  backpack0Id: null, backpack1Id: null, backpack2Id: null, neutral0Id: 1500, variant: 1,
  position: 'POSITION_1', lane: 'SAFE_LANE',
  abilities: [{ abilityId: 7, time: 300 }, { abilityId: 5, time: -60 }],
  stats: { itemPurchases: [{ itemId: 63, time: 400 }, { itemId: 29, time: -80 }] },
  ...extra,
});

const match = (parsed: boolean): StratzMatch => ({
  id: 1, parsedDateTime: parsed ? 1_800_000_000 : null,
  topLaneOutcome: 'TIE', midLaneOutcome: 'RADIANT_STOMP', bottomLaneOutcome: 'DIRE_VICTORY',
  pickBans: [{ isPick: false, heroId: null, bannedHeroId: 99, isRadiant: null }, { isPick: true, heroId: 10, bannedHeroId: null, isRadiant: true }],
  players: [0, 1, 2, 3, 4, 128, 129, 130, 131, 132].map((s) => player(s, s === 129 ? { steamAccount: { isAnonymous: false, seasonRank: 80 }, leaverStatus: 'ABANDONED' } : {})),
});

describe('stratzMatchToRows', () => {
  const rows = stratzMatchToRows(match(true));

  it('maps slots, teams, wins and profile visibility', () => {
    expect(rows.players.map((p) => p.slot)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(rows.players[0]).toMatchObject({ isRadiant: true, win: false, accountId: 100, accountPublic: false, facetId: 1, neutralItem: 1500 });
    expect(rows.players[6]).toMatchObject({ isRadiant: false, win: true, accountId: 229, accountPublic: true });
    expect(rows.players[0]!.finalItems).toEqual([1, 2, 0, 0, 0, 0]);
  });

  it('orders skills and purchases by game time', () => {
    expect(rows.players[0]!.skillAbilityIds).toEqual([5, 7]);
    expect(rows.players[0]!.skillTimes).toEqual([-60, 300]);
    expect(rows.players[0]!.purchaseItemIds).toEqual([29, 63]);
  });

  it('fills parsed-only fields and lane results (Radiant safe lane = bottom)', () => {
    expect(rows.players[0]).toMatchObject({ position: 1, lane: 'SAFE_LANE', laneOutcome: 'loss' });
    const unparsed = stratzMatchToRows(match(false));
    expect(unparsed.players[0]).toMatchObject({ position: null, laneOutcome: null, purchaseItemIds: null });
    expect(unparsed.players[0]!.skillAbilityIds).toEqual([5, 7]);
  });

  it('flags leavers and maps picks and bans in draft order', () => {
    expect(rows.hasLeaver).toBe(true);
    expect(rows.picksBans).toEqual([
      { matchId: 1, order: 0, heroId: 99, isPick: false, isRadiant: null },
      { matchId: 1, order: 1, heroId: 10, isPick: true, isRadiant: true },
    ]);
  });
});

describe('helpers', () => {
  it('maps slots, positions and leaver codes', () => {
    expect(toSlot(0)).toBe(0);
    expect(toSlot(132)).toBe(9);
    expect(positionNumber('POSITION_3')).toBe(3);
    expect(positionNumber('UNKNOWN')).toBeNull();
    expect(leaverCode('DISCONNECTED')).toBe(1);
    expect(leaverCode('ABANDONED')).toBe(3);
    expect(leaverCode(null)).toBe(0);
  });

  it('reads lane results from the player side', () => {
    expect(laneOutcomeFor(false, 'SAFE_LANE', { top: 'RADIANT_STOMP' })).toBe('stomp_loss');
    expect(laneOutcomeFor(true, 'MID_LANE', { mid: 'TIE' })).toBe('draw');
    expect(laneOutcomeFor(true, 'JUNGLE', { mid: 'TIE' })).toBeNull();
  });
});

describe('combatStats', () => {
  it('maps STRATZ combat stats and drops unknown sources', async () => {
    const { combatStats } = await import('./transform.ts');
    const p = {
      heroDamage: 25000, towerDamage: 400, heroHealing: 0,
      stats: {
        itemPurchases: null, heroDamagePerMinute: [0, 120, 800], killEvents: [{ time: 300 }, { time: 900 }],
        heroDamageReport: {
          dealtTotal: { physicalDamage: 4000, magicalDamage: 15000, pureDamage: 6000, stunCount: 60, stunDuration: 10400, disableCount: 0, disableDuration: 0, slowCount: 5, slowDuration: 900 },
          dealtSourceAbility: [{ abilityId: 5466, count: 40, amount: 5600 }, { abilityId: 0, count: 3, amount: 10 }],
          dealtSourceItem: [{ itemId: 1, count: 2, amount: 50 }],
        },
      },
    } as unknown as Parameters<typeof combatStats>[0];
    expect(combatStats(p)).toMatchObject({
      heroDamage: 25000, dmgMagical: 15000, stunCount: 60, stunCs: 10400, slowCs: 900, heroDamagePerMin: [0, 120, 800],
      abilityDmgIds: [5466], abilityDmgHits: [40], abilityDmg: [5600], itemDmgIds: [1], killTimes: [300, 900],
    });
    expect(combatStats(null)).toMatchObject({ heroDamage: null, abilityDmgIds: null, killTimes: null });
  });
});

describe('castStats', () => {
  it('weights an ability level by how long it was held', () => {
    expect(avgLevel([0, 100], 200)).toBe(1.5);
    expect(avgLevel([], 200)).toBe(0);
    expect(avgLevel([300], 200)).toBe(1);
  });
  it('counts hero hits, casts at enemy heroes and all casts per known ability', () => {
    const p = {
      ability_uses: { lion_impale: 4, lion_voodoo: 2, ability_lamp_use: 3 },
      hero_hits: { null: 70, lion_impale: 6 },
      ability_targets: { lion_voodoo: { npc_dota_hero_axe: 1, npc_dota_hero_sven: 1 } },
    };
    const ids = new Map([['lion_impale', 7], ['lion_voodoo', 8]]);
    const r = odCastStats(p, new Set(['npc_dota_hero_axe']), ids, [{ abilityId: 8, time: 100 }], 300);
    expect(r).toEqual({ castAbilityIds: [7, 8], castEnemyHits: [6, 0], castTargeted: [0, 1], castCount: [4, 2], castAvgLevel: [0, 1] });
  });
});
