import type { GuideData } from '@dm/shared';
import { describe, expect, it } from 'vitest';
import { pickItems, type PickItemInfo } from './picks.ts';

const item = (itemId: number, share: number, medianTimeS = 600, winRateDelta = 0) => ({ itemId, games: 100, share, winRate: 0.5, winRateDelta, medianTimeS });
const info: Record<number, PickItemInfo> = {
  1: { name: 'magic_wand', finished: false, situational: false, components: [] },
  2: { name: 'blink', finished: true, situational: true, components: [] },
  3: { name: 'black_king_bar', finished: true, situational: true, components: [] },
  4: { name: 'ultimate_scepter', finished: true, situational: true, components: [] },
  5: { name: 'soul_booster', finished: false, situational: false, components: [] },
  6: { name: 'shivas_guard', finished: true, situational: true, components: [] },
  7: { name: 'octarine_core', finished: true, situational: true, components: [5] },
  609: { name: 'aghanims_shard', finished: true, situational: true, components: [] },
  133: { name: 'rapier', finished: true, situational: true, components: [] },
};
const guide = (items: GuideData['items'], gem: GuideData['gem'] = null) => ({ items, gem }) as GuideData;

describe('pickItems', () => {
  it('ranks core by share (Δ never demotes a majority item) and orders by time', () => {
    const p = pickItems(guide({ early: [item(1, 0.7, 500)], mid: [item(4, 0.77, 1500, -0.08), item(2, 0.44, 1100), item(3, 0.3, 1400)], late: [] }), (id) => info[id]);
    expect(p.mid).toEqual([2, 3, 4]);
  });
  it('keeps late picks to finished items', () => {
    const p = pickItems(guide({ early: [], mid: [], late: [item(5, 0.2, 2000), item(7, 0.12, 2200), item(6, 0.1, 2100)] }), (id) => info[id]);
    expect(p.late).toEqual([6, 7]);
  });
  it("adds a popular Aghanim's Shard as a 4th item in the phase it's mostly bought in", () => {
    const mid = [item(2, 0.6, 1000), item(3, 0.5, 1300), item(4, 0.4, 1500), item(609, 0.15, 1100)];
    const p = pickItems(guide({ early: [item(609, 0.05, 850)], mid, late: [item(609, 0.1, 2200)] }), (id) => info[id]);
    expect(p.mid).toEqual([2, 3, 4, 609]);
    expect(p.shard).toBe('mid');
    expect(p.late).toEqual([]);
  });
  it('leaves a rarer Shard to the situational picks, with its all-phase share', () => {
    const p = pickItems(guide({ early: [], mid: [item(2, 0.6), item(609, 0.06)], late: [item(609, 0.06)] }), (id) => info[id]);
    expect(p.shard).toBeNull();
    expect(p.mid).toEqual([2]);
    expect(p.situational).toEqual([609]);
  });
  it('always offers Divine Rapier and Gem when held often enough', () => {
    const p = pickItems(guide({ early: [], mid: [], late: [], rare: [item(133, 0.003)] }, { games: 10, share: 0.03, winRate: 0.6 }), (id) => info[id]);
    expect(p.situational).toEqual([133]);
    expect(p.gem).toBe(true);
  });
});
