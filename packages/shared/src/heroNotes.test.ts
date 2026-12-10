import { describe, expect, it } from 'vitest';
import { HERO_NOTES, milestonePoints, skillPointLevel } from './heroNotes.ts';

describe('skillPointLevel', () => {
  it('maps standard points to hero levels (none at 17 and 19)', () => {
    expect([1, 10, 16, 17, 18, 19].map((n) => skillPointLevel(n))).toEqual([1, 10, 16, 18, 20, 25]);
  });
  it('gives no level for heroes with bonus points', () => {
    expect(skillPointLevel(5, HERO_NOTES.npc_dota_hero_invoker)).toBeNull();
  });
});

describe('milestonePoints', () => {
  const names: Record<number, string> = { 1: 'invoker_quas', 2: 'invoker_wex', 3: 'invoker_exort' };
  it('finds where Quas and Exort both reach 4', () => {
    const order = [3, 1, 3, 1, 3, 1, 2, 3, 1, 2];
    expect(milestonePoints(order, HERO_NOTES.npc_dota_hero_invoker, (id) => names[id])).toEqual([{ point: 9, label: '2 Forge Spirits' }]);
  });
  it('is empty without a note', () => expect(milestonePoints([1, 3], null, (id) => names[id])).toEqual([]));
});
