import { disableHitValue, disableKindWeight } from '@dm/shared';
import { describe, expect, it } from 'vitest';
import { abilityDisables, classifyAbility, countBy } from './disables.ts';
import type { ValveAbility, ValveSpecial } from './valveHeroes.ts';

const sv = (name: string, heading: string, values: number[]): ValveSpecial =>
  ({ name, heading_loc: heading, values_float: values, is_percentage: false, bonuses: [] });
const ability = (name: string, specials: ValveSpecial[], desc = '', behavior = '4'): ValveAbility => ({
  id: 1, name, name_loc: name, desc_loc: desc, shard_loc: '', scepter_loc: '', behavior, damage: 2, immunity: 0,
  cooldowns: [], mana_costs: [], special_values: specials,
  ability_has_shard: false, ability_has_scepter: false, ability_is_granted_by_shard: false, ability_is_granted_by_scepter: false,
});

describe('classifyAbility', () => {
  it('reads the kind from the duration label', () => {
    expect(classifyAbility(ability('rp', [sv('hero_stun_duration', 'STUN DURATION:', [2.5, 3, 3.5])]))).toEqual([{ kind: 'stun', durations: [2.5, 3, 3.5] }]);
  });
  it('reads a plain DURATION from the description', () => {
    const hex = ability('hex', [sv('duration', 'DURATION:', [2, 2.4])], 'Transforms an enemy unit into a harmless beast.');
    expect(classifyAbility(hex)).toEqual([{ kind: 'hex', durations: [2, 2.4] }]);
  });
  it('averages a min/max stun', () => {
    const bolt = ability('bolt', [sv('stun_min', 'STUN MIN:', [1, 2]), sv('stun_max', 'STUN MAX:', [3, 4])]);
    expect(classifyAbility(bolt)).toEqual([{ kind: 'stun', durations: [2, 3] }]);
  });
  it('uses value names only when no label names a kind', () => {
    expect(classifyAbility(ability('offering', [sv('stun_duration', '', [0.8])]))).toEqual([{ kind: 'stun', durations: [0.8] }]);
    const horn = ability('horn', [sv('stun_duration', 'STUN DURATION:', [0.75]), sv('slow_duration', '', [2])]);
    expect(classifyAbility(horn)).toEqual([{ kind: 'stun', durations: [0.75] }]);
  });
  it('attaches the movement slow to slows', () => {
    const s = ability('slow', [sv('movement_slow', 'MOVEMENT SLOW:', [-20, -40]), sv('slow_duration', 'SLOW DURATION:', [3])]);
    expect(classifyAbility(s)).toEqual([{ kind: 'slow', durations: [3], slowPct: [20, 40] }]);
  });
  it('ignores implausible durations', () => {
    expect(classifyAbility(ability('aura', [sv('duration', 'STUN DURATION:', [40])]))).toEqual([]);
  });
});

describe('abilityDisables', () => {
  it('lets overrides win', () => {
    expect(abilityDisables(ability('primal_beast_trample', [sv('duration', 'DISARM DURATION:', [5.5])]))).toEqual([]);
    expect(abilityDisables(ability('treant_overgrowth', [])).map((d) => d.kind)).toEqual(['root', 'disarm']);
  });
});

describe('countBy', () => {
  it('counts unit-target abilities by targeted casts, no-damage areas by casts, the rest by damage', () => {
    expect(countBy(ability('lion_voodoo', [], '', String(8)))).toBe('target');
    expect(countBy(ability('lion_impale', [], '', String(8 | 16)))).toBe('damage');
    expect(countBy(ability('faceless_void_chronosphere', [], '', String(16 | 32)))).toBe('cast');
  });
});

describe('disable weights', () => {
  it('scales slows from 0.05 at 10% to 0.1 at 100%', () => {
    expect(disableKindWeight('slow', 10)).toBeCloseTo(0.05);
    expect(disableKindWeight('slow', 55)).toBeCloseTo(0.075);
    expect(disableKindWeight('slow', 150)).toBeCloseTo(0.1);
    expect(disableKindWeight('slow', 5)).toBeCloseTo(0.05);
  });
  it('makes longer disables worth more than their length', () => {
    expect(disableHitValue('stun', 4)).toBeCloseTo(8);
    expect(disableHitValue('stun', 4)).toBeGreaterThan(2 * disableHitValue('stun', 2));
    expect(disableHitValue('silence', 4)).toBeCloseTo(3.2);
  });
});
