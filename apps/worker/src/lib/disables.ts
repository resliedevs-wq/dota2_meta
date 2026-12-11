import type { DisableKind } from '@dm/shared';
import type { ValveAbility, ValveSpecial } from './valveHeroes.ts';

/**
 * What an ability does to the enemy heroes it hits: the kind of disable and its duration per ability
 * level (and the movement slow per level, for slows). From Valve's ability data: a value's label says
 * the kind ("STUN DURATION:", "FEAR DURATION:", "LATCH ROOT DURATION:"), and when it only says
 * "DURATION:" the description does ("transforms … into a harmless beast" → hex). DISABLE_OVERRIDES
 * corrects what these rules get wrong.
 */
export interface AbilityDisable { kind: DisableKind; durations: number[]; slowPct?: number[] }

const clean = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

/** Label words → kind, checked in order. */
const LABEL_KINDS: [RegExp, DisableKind][] = [
  [/STUN|BASH/, 'stun'],
  [/\bHEX/, 'hex'],
  [/\bTAUNT/, 'taunt'],
  [/\bFEAR/, 'fear'],
  [/\bSLEEP/, 'sleep'],
  [/\bSILENCE/, 'silence'],
  [/\b(ROOT|ENSNARE|ENTANGLE)/, 'root'],
  [/\bDISARM/, 'disarm'],
  [/\b(LIFT|CYCLONE|BANISH)/, 'cyclone'],
  [/\bSLOW DURATION/, 'slow'],
];

/** Value names that say the kind when the label is empty (e.g. Chaotic Offering's stun_duration). */
const NAME_KINDS: [RegExp, DisableKind][] = [
  [/^(hero_)?stun_duration$|^bash_duration$|^ministun(_duration)?$/, 'stun'],
  [/^hex_duration$/, 'hex'],
  [/^silence_duration$/, 'silence'],
  [/^root_duration$|^ensnare_duration$/, 'root'],
  [/^fear_duration$/, 'fear'],
  [/^sleep_duration$/, 'sleep'],
  [/^disarm_duration$/, 'disarm'],
  [/^taunt_duration$/, 'taunt'],
  [/^slow_duration$/, 'slow'],
];

/** Description words → kinds, for abilities whose duration label is just "DURATION:". */
const DESC_KINDS: [RegExp, DisableKind][] = [
  [/\bstun|lock (an enemy|the) unit in time|trapping all units|cannot move,? (or )?attack|disabling it|cannot act|sucks in nearby enemy/i, 'stun'],
  [/\bhex|transforms? (an enemy|the target|enemies)[^.]*into/i, 'hex'],
  [/\btaunt|forc(ing them|ed) to attack/i, 'taunt'],
  [/\bfear|terrif|hypnoti/i, 'fear'],
  [/\bsleep/i, 'sleep'],
  [/\bcyclone|suspending them/i, 'cyclone'],
  [/\bsilenc|prevents? enemy units[^.]* from casting/i, 'silence'],
  [/\broot|entangl|ensnar|anchoring them in place|prohibiting movement|traps? (them|it) in place|trapping it in place/i, 'root'],
  [/\bdisarm|prohibiting movement and attack/i, 'disarm'],
];

const isDurationLabel = (s: ValveSpecial) => /DURATION|LIFT TIME|^MAX DURATION/.test(label(s)) || /^Ability(Duration|ChannelTime)$|^channel_time$/.test(s.name);
const label = (s: ValveSpecial) => clean(s.heading_loc ?? '').toUpperCase();
const isSlowPct = (s: ValveSpecial) => /MOVEMENT SLOW|MOVE SPEED SLOW|^SLOW:|MOVESPEED SLOW/.test(label(s))
  || /^(movespeed_slow|movement_slow|slow_movement_speed_pct|slow_pct|ms_slow|move_slow|movement_speed_slow)$/.test(s.name);
const positive = (vs: number[]) => vs.length > 0 && vs.some((v) => v > 0);

/** Durations must look like a disable: over 0 and at most 15 s (longer ones are buffs or zones). */
const plausible = (vs: number[]) => positive(vs) && vs.every((v) => v <= 15);

export function classifyAbility(a: ValveAbility): AbilityDisable[] {
  const out: AbilityDisable[] = [];
  const sv = a.special_values.filter((s) => s.values_float?.length);
  const slowPct = sv.find(isSlowPct)?.values_float.map((v) => Math.abs(v));
  const add = (kind: DisableKind, durations: number[]) => {
    if (!plausible(durations) || out.some((o) => o.kind === kind)) return;
    out.push(kind === 'slow' ? { kind, durations, slowPct: slowPct ?? durations.map(() => 20) } : { kind, durations });
  };
  // 1. Stuns given as a range (e.g. Chaos Bolt, Sacred Arrow: longer with distance): the average.
  const stunMin = sv.find((s) => /STUN MIN|MINIMUM STUN/.test(label(s)) || /^(min_stun|stun_min)$/.test(s.name));
  const stunMax = sv.find((s) => /STUN MAX|MAXIMUM STUN|^MAX STUN/.test(label(s)) || /^(max_stun|stun_max)$/.test(s.name));
  if (stunMin && stunMax) {
    const n = Math.max(stunMin.values_float.length, stunMax.values_float.length);
    const at = (vs: number[], i: number) => vs[Math.min(i, vs.length - 1)]!;
    add('stun', Array.from({ length: n }, (_, i) => (at(stunMin.values_float, i) + at(stunMax.values_float, i)) / 2));
  }
  // 2. Durations whose label names the kind.
  let generic: ValveSpecial | undefined;
  for (const s of sv) {
    if (!isDurationLabel(s)) continue;
    const kind = LABEL_KINDS.find(([re]) => re.test(label(s)))?.[1];
    if (kind) add(kind, s.values_float);
    else if (!generic && /^(MAX )?DURATION:?$/.test(label(s))) generic = s;
  }
  // 2b. Failing that, value names (unlabelled values are often facet/shard extras, so only as a fallback).
  if (!out.length) {
    for (const s of sv) {
      const kind = NAME_KINDS.find(([re]) => re.test(s.name))?.[1];
      if (kind && (!label(s) || isDurationLabel(s))) add(kind, s.values_float);
    }
  }
  // 3. A plain "DURATION:" takes its kinds from the description, unless a labelled duration was found.
  if (!out.length && generic) {
    const desc = clean(a.desc_loc);
    for (const [re, kind] of DESC_KINDS) if (re.test(desc)) add(kind, generic.values_float);
    if (!out.length && slowPct && /\bslow/i.test(desc)) add('slow', generic.values_float);
  }
  return out;
}

/**
 * Corrections by ability name: replaces the rules' result for that ability ([] = no disable). Each
 * entry says why.
 */
export const DISABLE_OVERRIDES: Record<string, AbilityDisable[]> = {
  // Freezes the target and forces its allies around it to attack it: a taunt on everyone it hits.
  // Duration grows with heroes cursed (2 s minimum, 6 s maximum): ~3.5 s typical.
  winter_wyvern_winters_curse: [{ kind: 'taunt', durations: [3.5] }],
  // The pulled target can't act during the pull ("DURATION" unlabelled in the rules' terms).
  storm_spirit_electric_vortex: [{ kind: 'stun', durations: [1.1, 1.4, 1.7, 2] }],
  dark_seer_vacuum: [{ kind: 'stun', durations: [0.3, 0.4, 0.5, 0.6] }],
  // The tossed unit is helpless in the air (1.1 s).
  tiny_toss: [{ kind: 'stun', durations: [1.1] }],
  // Silence, longer at night (when Night Stalker usually fights).
  night_stalker_crippling_fear: [{ kind: 'silence', durations: [4.5, 5, 5.5, 6] }],
  // A banish: disabled but also untouchable, like a cyclone.
  obsidian_destroyer_astral_imprisonment: [{ kind: 'cyclone', durations: [1.75, 2.5, 3.25, 4] }],
  // Enemies can't act but can't be attacked either: a cyclone, not a stun.
  naga_siren_song_of_the_siren: [{ kind: 'cyclone', durations: [7] }],
  // Prevents moving, blinking and attacking: root + disarm.
  treant_overgrowth: [{ kind: 'root', durations: [3, 4, 5] }, { kind: 'disarm', durations: [3, 4, 5] }],
  // The value is named disarm_duration, but the ability silences (description).
  huskar_inner_fire: [{ kind: 'silence', durations: [1.5, 2, 2.5, 3] }],
  // Silence (and no healing); longer than the rules' 15 s plausibility cap.
  doom_bringer_doom: [{ kind: 'silence', durations: [12, 14, 16] }],
  // Lifted (can't act, can be hit) then stunned on landing: one continuous stun.
  rubick_telekinesis: [{ kind: 'stun', durations: [1.85, 2.3, 2.75, 3.2] }],
  // The grabbed target is held for the whole channel (the 0.2 s is the splash ministun).
  primal_beast_pulverize: [{ kind: 'stun', durations: [2.3] }],
  // Phantom's Embrace silences while latched.
  grimstroke_ink_creature: [{ kind: 'silence', durations: [5] }],
  // The pulled unit can't act during the pull.
  void_spirit_aether_remnant: [{ kind: 'stun', durations: [1, 1.2, 1.4, 1.6] }],
  // Each "on" flicker hypnotizes for 1 s (a forced walk, like fear); each hit counts one flicker.
  keeper_of_the_light_will_o_wisp: [{ kind: 'fear', durations: [1] }],
  // Disables only Primal Beast himself.
  primal_beast_trample: [],
  // "Strikes fear" is flavour: armor and damage reduction, no fear.
  lycan_howl: [],
  // No silence in the current ability (an unused value).
  earth_spirit_magnetize: [],
  // Escape Act boxes Ringmaster or an ally: the mute/disarm is on his own side.
  ringmaster_the_box: [],
};

export function abilityDisables(a: ValveAbility): AbilityDisable[] {
  return DISABLE_OVERRIDES[a.name] ?? classifyAbility(a);
}

/** Unit-target only (behavior bits: unit target 8, without point 16 or area 32). */
export function isSingleTarget(a: ValveAbility) {
  let b: bigint;
  try { b = BigInt(a.behavior); } catch { return false; }
  return (b & 8n) !== 0n && (b & 16n) === 0n && (b & 32n) === 0n;
}

/** Area disables that deal no damage: STRATZ has no hits for them, so each cast counts as one application. */
export const CAST_COUNTED = new Set([
  'faceless_void_chronosphere', 'naga_siren_song_of_the_siren', 'axe_berserkers_call', 'dark_willow_terrorize',
  'silencer_global_silence', 'medusa_stone_gaze', 'meepo_earthbind', 'winter_wyvern_winters_curse', 'riki_smoke_screen',
  'death_prophet_silence', 'drow_ranger_wave_of_silence', 'night_stalker_crippling_fear',
]);

export type CountBy = 'target' | 'damage' | 'cast';
export const countBy = (a: ValveAbility): CountBy => (isSingleTarget(a) ? 'target' : CAST_COUNTED.has(a.name) ? 'cast' : 'damage');

/**
 * Area disables that damage over time: STRATZ counts every damage instance as a hit, so hits are
 * divided by this many instances per application. Set from Valve's tick values where they're clear,
 * and checked against damage hits per cast in real games.
 */
export const DAMAGE_TICKS: Record<string, number> = {
  // Damage every 0.5 s for 1.25–2.75 s.
  ember_spirit_searing_chains: 4,
  // tick_count 5.
  tiny_avalanche: 5,
  // total_ticks 4–7.
  largo_frogstomp: 5.5,
};
