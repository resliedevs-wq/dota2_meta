import { describe, expect, it } from 'vitest';
import { valveHeroRows, type ValveAbility, type ValveHero } from './valveHeroes.ts';

const ability = (o: Partial<ValveAbility>): ValveAbility => ({
  id: 1, name: 'x', name_loc: 'X', desc_loc: '', shard_loc: '', scepter_loc: '', behavior: '0', damage: 0, immunity: 0,
  cooldowns: [], mana_costs: [], special_values: [], ability_has_shard: false, ability_has_scepter: false,
  ability_is_granted_by_shard: false, ability_is_granted_by_scepter: false, ...o,
});

const hero: ValveHero = {
  id: 150, name: 'npc_dota_hero_bex', name_loc: 'Bex & Bogg', primary_attr: 2, attack_capability: 2,
  role_levels: [0, 2, 0, 2, 0, 1, 0, 1, 2],
  abilities: [
    ability({
      id: 1970, name: 'bex_eldritch_grasp', name_loc: 'Eldritch Grasp', behavior: '48', damage: 2, immunity: 4,
      desc_loc: 'Snaps beyond %latch_range% units.<br><br>Slows by %slow%%%.', cooldowns: [20, 18, 16, 14], mana_costs: [100, 100, 100, 100],
      special_values: [
        { name: 'latch_range', values_float: [650, 700], is_percentage: false, heading_loc: '', bonuses: [] },
        { name: 'shard_pull', values_float: [0], values_shard: [200], is_percentage: false, heading_loc: '', bonuses: [] },
        { name: 'slow', values_float: [30], is_percentage: true, heading_loc: 'SLOW:', bonuses: [] },
        { name: 'tentacle_range', values_float: [425], is_percentage: false, heading_loc: 'RADIUS:', bonuses: [{ name: 'special_bonus_unique_bex_eldritch_grasp_radius', value: 50, operation: 0 }] },
      ],
      shard_loc: 'Also pulls %shard_pull% further.',
    }),
    ability({ id: 1972, name: 'bex_tendril', name_loc: 'Tendril from Beyond', desc_loc: 'Slams a tentacle.', ability_is_granted_by_scepter: true }),
  ],
  talents: [
    { id: 1958, name: 'special_bonus_unique_bex_eldritch_grasp_radius', name_loc: '+{s:bonus_tentacle_range} Eldritch Grasp Radius' },
    { id: 1959, name: 'special_bonus_other', name_loc: '+{s:bonus_missing} Something' },
    { id: 1960, name: 'special_bonus_third', name_loc: 'Third' },
  ],
};

describe('valveHeroRows', () => {
  const r = valveHeroRows(hero);

  it('maps the hero row like dotaconstants', () => {
    expect(r.heroRow).toMatchObject({
      id: 150, slug: 'bex', localizedName: 'Bex & Bogg', primaryAttr: 'int', attackType: 'Ranged',
      roles: ['Support', 'Disabler', 'Durable', 'Pusher', 'Initiator'], img: '/apps/dota2/images/dota_react/heroes/bex.png?',
    });
  });

  it('fills ability text and numbers', () => {
    const grasp = r.abilityRows.find((a) => a.id === 1970)!;
    expect(grasp.info).toEqual({
      desc: 'Snaps beyond 650/700 units. Slows by 30%.', behavior: 'Point Target/AOE', dmgType: 'Magical', bkbPierce: 'No',
      cd: '20/18/16/14', mana: '100', values: ['SLOW: 30%', 'RADIUS: 425'],
    });
  });

  it('fills talent values from ability bonuses and assigns tiers in pairs', () => {
    expect(r.abilityRows.find((a) => a.id === 1958)!.dname).toBe('+50 Eldritch Grasp Radius');
    expect(r.abilityRows.find((a) => a.id === 1959)!.dname).toBe('+{s:bonus_missing} Something');
    expect(r.heroAbilityRows.filter((a) => a.kind === 'talent').map((a) => a.talentTier)).toEqual([1, 1, 2]);
  });

  it('describes Shard and Scepter', () => {
    expect(r.heroRow.upgrades.shard).toEqual({ ability: 'Eldritch Grasp', newAbility: false, desc: 'Also pulls 200 further.' });
    expect(r.heroRow.upgrades.scepter).toEqual({ ability: 'Tendril from Beyond', newAbility: true, desc: 'Slams a tentacle.' });
  });
});
