import { HERO_NOTES, type GuideData, type GuideWriteup } from '@dm/shared';
import { describe, expect, it } from 'vitest';
import type { Picks } from './picks.ts';
import { applyPicks, buildUserPrompt, fixedGuide, isSituationalItem, popularTalents, writeupInputHash, type WriterContext } from './prompt.ts';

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
const names: Record<number, string> = { 133: 'Divine Rapier', 5: 'Black King Bar', 1: 'Tranquil Boots', 2: 'Iron Branch', 3: 'Blink Dagger', 4: "Shiva's Guard", 10: 'Meat Hook', 11: 'Rot', 12: 'Meat Shield', 13: 'Dismember', 90: '+5 Armor', 91: '+10% Rot Slow', 30: 'Witch Doctor' };
const ctx: WriterContext = {
  hero: { name: 'Pudge', roles: ['Disabler'], primaryAttr: 'str', attackType: 'Melee' },
  abilities: [{ id: 11, name: 'Rot', info: { desc: 'Deals %damage% damage around Pudge.', behavior: 'No Target', dmgType: 'Magical', bkbPierce: null, cd: null, mana: null, values: [] } }],
  abilityName: (id) => names[id] ?? '?', heroName: (id) => names[id] ?? '?',
  item: (id) => (names[id] ? { name: names[id]!, cost: 100, info: id === 3 ? { effects: ['active Blink: Teleport.'], cd: 15, mana: null, notes: null } : null } : undefined),
  gemName: 'Gem of True Sight',
  picks: { early: [1], mid: [3], late: [4], situational: [133], shard: null, gem: true },
  positionLabel: 'All positions', groupLabel: 'Divine+', patchChanges: ['7.42 Dismember: damage reduced'], lowSample: false,
  upgrades: ["Aghanim's Scepter (upgrades Rot): more radius."], positionMix: ['soft support 55%'],
};

describe('buildUserPrompt', () => {
  const text = buildUserPrompt(guide, ctx);
  it('names abilities, fixed picks, talents and pairs instead of ids', () => {
    for (const s of ['MAX ORDER (fixed): Rot > Meat Shield > Meat Hook', 'STARTING ITEMS (fixed): Tranquil Boots, Iron Branch', '- Tranquil Boots (60% of games, around 10:00)',
      'Witch Doctor (+8.0)', 'Blink Dagger (CD 15s): active Blink', 'Positions played: soft support 55%', "Aghanim's Scepter (upgrades Rot)"]) {
      expect(text).toContain(s);
    }
  });
  it('lists situational picks with Gem, then Divine Rapier last', () => {
    expect(text).toMatch(/SITUATIONAL \(fixed, in this order\):\n- Gem of True Sight\n- Divine Rapier/);
    const t = buildUserPrompt(guide, { ...ctx, picks: { ...ctx.picks, situational: [133, 5] } });
    expect(t).toMatch(/SITUATIONAL[^\n]*\n- Black King Bar\n- Gem of True Sight\n- Divine Rapier/);
  });
  it('removes unresolved %placeholders% from descriptions', () => expect(text).not.toMatch(/%damage%/));
});

describe('writeupInputHash', () => {
  const picks: Picks = { early: [1], mid: [3], late: [4], situational: [], shard: null, gem: false };
  it('ignores number changes but reacts to a different pick', () => {
    const h = writeupInputHash(guide, false, picks);
    expect(writeupInputHash({ ...guide, games: 999, winRate: 0.55 }, false, picks)).toBe(h);
    expect(writeupInputHash(guide, false, { ...picks, mid: [5] })).not.toBe(h);
    expect(writeupInputHash(guide, false, { ...picks, gem: true })).not.toBe(h);
  });
  it('ignores a change in buy order', () => {
    expect(writeupInputHash(guide, false, { ...picks, late: [4, 6] })).toBe(writeupInputHash(guide, false, { ...picks, late: [6, 4] }));
  });
});

describe('popular talents', () => {
  it('takes the most-picked option, not the higher win rate', () => {
    expect(popularTalents(guide).map((t) => [t.level, t.abilityId])).toEqual([[10, 90]]);
  });
  it('lists the fixed pick in the prompt', () => expect(buildUserPrompt(guide, ctx)).toContain('level 10: PICK +5 Armor | other: +10% Rot Slow'));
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

describe('applyPicks', () => {
  const fixed = fixedGuide(guide, ctx);
  it('builds the fixed guide from the picks', () => {
    expect(fixed).toEqual({
      start: ['Tranquil Boots', 'Iron Branch'], early: ['Tranquil Boots'], mid: ['Blink Dagger'], late: ["Shiva's Guard"],
      situational: ['Gem of True Sight', 'Divine Rapier'], maxOrder: ['Rot', 'Meat Shield', 'Meat Hook'], talents: [{ level: 10, name: '+5 Armor' }],
    });
  });
  it('keeps the picks and attaches the text by name, then by position', () => {
    const w: GuideWriteup = {
      summary: 's',
      items: {
        start: { items: ['Tango'], note: 'n' },
        early: [{ item: 'Iron Branch', why: 'extra' }, { item: 'tranquil boots', why: 'sustain' }],
        mid: [{ item: 'Blink', why: 'initiate' }],
        late: [],
        situational: [{ item: 'Divine Rapier', when: 'stalemate' }, { item: 'Gem of True Sight', when: 'invisible heroes' }],
      },
      skills: { maxOrder: ['Fireball'], talents: [{ level: 10, pick: '+10% Rot Slow', why: 'slow' }] },
      combos: { basic: null, advanced: null },
    };
    const out = applyPicks(w, fixed);
    expect(out.writeup.items.start).toEqual({ items: ['Tranquil Boots', 'Iron Branch'], note: 'n' });
    expect(out.writeup.items.early).toEqual([{ item: 'Tranquil Boots', why: 'sustain' }]);
    expect(out.writeup.items.mid).toEqual([{ item: 'Blink Dagger', why: 'initiate' }]);
    expect(out.writeup.items.late).toEqual([{ item: "Shiva's Guard", why: '' }]);
    expect(out.writeup.items.situational).toEqual([{ item: 'Gem of True Sight', when: 'invisible heroes' }, { item: 'Divine Rapier', when: 'stalemate' }]);
    expect(out.writeup.skills).toEqual({ maxOrder: ['Rot', 'Meat Shield', 'Meat Hook'], talents: [{ level: 10, pick: '+5 Armor', why: '' }] });
    expect(out.issues).toEqual(['mid: Blink → Blink Dagger', "late: no text for Shiva's Guard", 'talent: no text for +5 Armor']);
  });
});

describe('hero notes', () => {
  const note = HERO_NOTES.npc_dota_hero_invoker!;
  it('go into the prompt, with the skill order labelled by skill point', () => {
    const t = buildUserPrompt(guide, { ...ctx, heroNote: note });
    expect(t).toContain('HERO NOTES (verified for this patch)');
    expect(t).toContain('Forge Spirit');
    expect(t).toContain('Skill order (most common; skill point: pick): 1 Meat Hook, 2 Rot');
    expect(t).toContain('not in the match data');
  });
  it('label standard heroes by hero level, continuing past 10', () => {
    const path = { build: [...guide.skills.top!.build, 11, 12, 13, 12, 90, 13, 12], games: 20, share: 0.4, winRate: 0.5 };
    const t = buildUserPrompt({ ...guide, skills: { ...guide.skills, path } }, ctx);
    expect(t).toContain('15 +5 Armor, 16 Dismember, 18 Meat Shield');
  });
  it('change the hash only for heroes that have one', () => {
    const picks: Picks = { early: [1], mid: [3], late: [4], situational: [], shard: null, gem: false };
    expect(writeupInputHash(guide, false, picks, null)).toBe(writeupInputHash(guide, false, picks));
    expect(writeupInputHash(guide, false, picks, note)).not.toBe(writeupInputHash(guide, false, picks));
  });
});

