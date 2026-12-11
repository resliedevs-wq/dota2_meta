import { describe, expect, it } from 'vitest';
import { classifyNote, flattenPatchNotes, majorVersion } from './patchNotes.ts';

describe('classifyNote', () => {
  it.each([
    ['Max Stacks increased from 10 to 12', 'buff'],
    ['Mana Cost decreased from 120 to 110', 'buff'],
    ['Cooldown increased from 18/16/14/12 to 20/18/16/14', 'nerf'],
    ['Damage decreased from 100/150/200 to 90/140/190', 'nerf'],
    ['Base Attack Time reduced from 1.7 to 1.6', 'buff'],
    ['Item cost increased from 2250 to 2300', 'nerf'],
    ['Base hero Health increased from 120 to 200', 'buff'],
    ['Level 10 Talent +200 Mana Void Radius replaced with +10% Mana Break Mana Burned As Damage', 'unknown'],
    ['Can now be cast on allies', 'unknown'],
    ['Slow increased', 'buff'],
    ['Cooldown increased from 45.75s - 0.75s per level to 45.5s - 0.5s per level', 'nerf'],
    ['Damage rescaled from 10/20/30 to 12/24/36', 'buff'],
  ] as const)('%s → %s', (note, expected) => {
    expect(classifyNote(note)).toBe(expected);
  });
});

describe('flattenPatchNotes', () => {
  it('flattens every section and keeps hero ids on ability/talent notes', () => {
    const rows = flattenPatchNotes({
      general_notes: [{ title: 'Global Mechanics', generic: [
        { indent_level: 1, hide_dot: true, note: '<span class="Subtitle">Hero Stats</span>' },
        { indent_level: 1, note: 'Base hero Health increased from 120 to 200' },
      ] }],
      items: [
        { ability_id: -1, title: 'Basic Items', is_general_note: true },
        { ability_id: 1, ability_notes: [{ note: 'Cost decreased from 2250 to 2150', indent_level: 1 }] },
      ],
      heroes: [{
        hero_id: 8,
        hero_notes: [{ note: 'Base Armor increased by 1' }],
        abilities: [{ ability_id: 1210, ability_notes: [{ note: 'Max Stacks increased from 10 to 12' }] }],
        talent_notes: [{ note: 'Level 15 Talent +10 Damage replaced with +5 Armor' }],
      }],
    });
    expect(rows.map((r) => [r.entityType, r.entityId, r.heroId, r.section, r.direction])).toEqual([
      ['general', null, null, 'Global Mechanics', 'neutral'],
      ['general', null, null, 'Global Mechanics', 'buff'],
      ['item', 1, null, 'Basic Items', 'buff'],
      ['hero', 8, 8, null, 'buff'],
      ['ability', 1210, 8, null, 'buff'],
      ['talent', null, 8, null, 'unknown'],
    ]);
    expect(rows[0]!.note).toBe('Hero Stats');
  });
});

it('folds the Spirit Bear entry into Lone Druid', () => {
  const rows = flattenPatchNotes({ heroes: [{ hero_id: 1961, hero_notes: [{ note: 'Armor increased by 1' }] }] });
  expect(rows[0]).toMatchObject({ entityType: 'hero', heroId: 80, section: 'Spirit Bear' });
});

describe('majorVersion', () => {
  it('strips the letter', () => {
    expect(majorVersion('7.42a')).toBe('7.42');
    expect(majorVersion('7.42')).toBe('7.42');
  });
});
