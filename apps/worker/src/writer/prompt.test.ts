import type { GuideData, GuideWriteup } from '@dm/shared';
import { describe, expect, it } from 'vitest';
import { buildUserPrompt, isSituationalItem, popularTalents, sanitizeWriteup, writeupInputHash, type WriterContext } from './prompt.ts';

const item = (itemId: number, share: number) => ({ itemId, games: 100, share, winRate: 0.5, winRateDelta: 0.02, medianTimeS: 600 });
const guide: GuideData = {
  version: 1, patch: '7.42', grp: 'divine_plus', heroId: 14, position: 0, games: 300, parsedGames: 280, winRate: 0.5, pickRate: 0.1, banRate: 0.05,
  startingItems: [{ items: [1, 2], games: 50, share: 0.2, winRate: 0.52 }],
  items: { early: [item(1, 0.6)], mid: [item(3, 0.5)], late: [item(4, 0.06)] },
  skills: {
    top: { build: [10, 11, 11, 12, 11, 13, 11, 12, 12, 12], games: 80, share: 0.27, winRate: 0.49 }, alternatives: [],
    maxOrder: [{ abilityId: 11, avgPointsAt12: 3.9 }, { abilityId: 12, avgPointsAt12: 2.9 }, { abilityId: 10, avgPointsAt12: 3.2 }],
    talents: [{ tier: 1, options: [{ abilityId: 90, games: 60, pickRate: 0.67, winRate: 0.48 }, { abilityId: 91, games: 30, pickRate: 0.33, winRate: 0.45 }] }],
  },
  allies: { best: [{ heroId: 30, games: 40, winRate: 0.6, expected: 0.52, score: 0.08 }], worst: [] },
  enemies: { best: [], worst: [] }, lane: null,
};
const names: Record<number, string> = { 1: 'Tranquil Boots', 2: 'Iron Branch', 3: 'Blink Dagger', 4: "Shiva's Guard", 10: 'Meat Hook', 11: 'Rot', 12: 'Meat Shield', 13: 'Dismember', 90: '+5 Armor', 91: '+10% Rot Slow', 30: 'Witch Doctor' };
const ctx: WriterContext = {
  hero: { name: 'Pudge', roles: ['Disabler'], primaryAttr: 'str', attackType: 'Melee' },
  abilities: [{ id: 11, name: 'Rot', info: { desc: 'Deals %damage% damage around Pudge.', behavior: 'No Target', dmgType: 'Magical', bkbPierce: null, cd: null, mana: null, values: [] } }],
  abilityName: (id) => names[id] ?? '?', heroName: (id) => names[id] ?? '?',
  item: (id) => (names[id] ? { name: names[id]!, cost: 100, info: id === 3 ? { effects: ['active Blink: Teleport.'], cd: 15, mana: null, notes: null } : null } : undefined),
  isSituational: (id) => id === 3,
  positionLabel: 'All positions', groupLabel: 'Divine+', patchChanges: ['7.42 Dismember: damage reduced'], lowSample: false,
  upgrades: ["Aghanim's Scepter (upgrades Rot): more radius."], positionMix: ['soft support 55%'],
};

describe('buildUserPrompt', () => {
  const text = buildUserPrompt(guide, ctx);
  it('names abilities, items, talents and pairs instead of ids', () => {
    for (const s of ['1 Meat Hook, 2 Rot', 'Tranquil Boots — 60% of games', 'Witch Doctor (+8.0)', 'Blink Dagger (CD 15s): active Blink', 'Positions played: soft support 55%', "Aghanim's Scepter (upgrades Rot)"]) {
      expect(text).toContain(s);
    }
  });
  it('offers rare finished items (e.g. Divine Rapier) as situational candidates only', () => {
    const t = buildUserPrompt({ ...guide, items: { ...guide.items, rare: [item(133, 0.02), item(2, 0.02)] } },
      { ...ctx, item: (id) => (id === 133 ? { name: 'Divine Rapier', cost: 5600, info: null } : ctx.item(id)), isSituational: (id) => id === 3 || id === 133 });
    expect(t).toContain('Rarer finished items (situational only, never core):\n- Divine Rapier');
    expect(t).toMatch(/SITUATIONAL CANDIDATES[^\n]*Divine Rapier/);
    expect(t).not.toMatch(/Rarer finished items[^]*Iron Branch — 2%/);
  });
  it('removes unresolved %placeholders% from descriptions', () => expect(text).not.toMatch(/%damage%/));
});

describe('writeupInputHash', () => {
  it('ignores small number changes but reacts to a different core item', () => {
    const h = writeupInputHash(guide, false);
    expect(writeupInputHash({ ...guide, games: 999, winRate: 0.55 }, false)).toBe(h);
    expect(writeupInputHash({ ...guide, items: { ...guide.items, mid: [item(5, 0.5)] } }, false)).not.toBe(h);
  });
  it('ignores popularity swaps among the top 3 items and changes past them', () => {
    const g = { ...guide, items: { ...guide.items, late: [item(4, 0.3), item(6, 0.2), item(7, 0.1)] } };
    const h = writeupInputHash(g, false);
    expect(writeupInputHash({ ...g, items: { ...g.items, late: [item(7, 0.3), item(4, 0.2), item(6, 0.1), item(8, 0.05)] } }, false)).toBe(h);
  });
});

describe('popular talents', () => {
  it('takes the most-picked option, not the higher win rate', () => {
    expect(popularTalents(guide).map((t) => [t.level, t.abilityId])).toEqual([[10, 90]]);
  });
  it('lists the fixed pick in the prompt', () => expect(buildUserPrompt(guide, ctx)).toContain('level 10: PICK +5 Armor (67% picked'));
});

describe('isSituationalItem', () => {
  const ing = new Set(['ogre_axe', 'blink', 'kaya', 'force_staff', 'pavise', 'phase_boots', 'travel_boots', 'arcane_boots', 'heavens_halberd', 'tranquil_boots']);
  const mk = (name: string, cost = 2000, extra = {}) => ({ name, cost, qual: 'rare', isRecipe: false, isNeutral: false, ...extra });
  it('allows finished items of 1000+ gold, the listed exceptions, and Gem', () => {
    expect(isSituationalItem(mk('black_king_bar', 4050), ing)).toBe(true);
    expect(isSituationalItem(mk('blink', 2250), ing)).toBe(true);
    expect(isSituationalItem(mk('force_staff', 2200), ing)).toBe(true);
    expect(isSituationalItem(mk('gem', 900), ing)).toBe(true);
  });
  it('allows upgradable boots (Travel, Arcane, Phase) but not Halberd or sub-1000 Tranquils', () => {
    for (const [n, c] of [['travel_boots', 2500], ['arcane_boots', 1500], ['phase_boots', 1450]] as const) expect(isSituationalItem(mk(n, c), ing)).toBe(true);
    expect(isSituationalItem(mk('heavens_halberd', 2400), ing)).toBe(false);
    expect(isSituationalItem(mk('tranquil_boots', 900), ing)).toBe(false);
  });
  it('rejects cheap buys, intermediates, Pavise, recipes, consumables and neutrals', () => {
    expect(isSituationalItem(mk('magic_wand', 460), ing)).toBe(false);
    expect(isSituationalItem(mk('kaya'), ing)).toBe(false);
    expect(isSituationalItem(mk('pavise', 1250), ing)).toBe(false);
    expect(isSituationalItem(mk('recipe_x', 1500, { isRecipe: true }), ing)).toBe(false);
    expect(isSituationalItem(mk('dust', 80, { qual: 'consumable' }), ing)).toBe(false);
    expect(isSituationalItem(mk('trinket', 0, { isNeutral: true }), ing)).toBe(false);
  });
});

describe('sanitizeWriteup', () => {
  it('drops disallowed items and abilities, and enforces the popular talents', () => {
    const w: GuideWriteup = {
      summary: 's',
      items: { start: { items: ['Iron Branch', 'Tango'], note: '' }, early: [{ item: 'Tranquil Boots', why: 'a' }, { item: 'Iron Branch', why: '' }], mid: [{ item: 'Divine Rapier', why: '' }], late: [], situational: [] },
      skills: { maxOrder: ['Rot', 'Fireball'], talents: [{ level: 10, pick: '+10% Rot Slow', why: 'slow' }, { level: 15, pick: '+x', why: 'y' }] },
      combos: { basic: null, advanced: null },
    };
    const out = sanitizeWriteup(w, { start: new Set(['Iron Branch']), roadmap: new Set(['Tranquil Boots']), situational: new Set(['Blink Dagger']), abilities: new Set(['Rot']) }, [{ level: 10, name: '+5 Armor' }]);
    expect(out.writeup.items.start.items).toEqual(['Iron Branch']);
    expect(out.writeup.items.early.map((i) => i.item)).toEqual(['Tranquil Boots']);
    expect(out.writeup.items.mid).toEqual([]);
    expect(out.writeup.skills.maxOrder).toEqual(['Rot']);
    expect(out.writeup.skills.talents).toEqual([{ level: 10, pick: '+5 Armor', why: '' }]);
    expect(out.dropped.toSorted()).toEqual(['Divine Rapier', 'Fireball', 'Iron Branch', 'Tango', 'talent 10: +10% Rot Slow → +5 Armor']);
  });
});
