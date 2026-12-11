/**
 * Hero role profiles: how much of a nuker, disabler and carry a hero is in real games, from STRATZ's
 * combat stats. Each score is 0–100: the hero's percentile among heroes with enough games at the same
 * position (all roles for position 0), combining the component percentiles with these weights.
 */
export const PROFILE = {
  /** Games with combat stats a hero needs at a position to get (and count towards) scores. */
  minGames: 30,
  nuker: {
    /** Damage to heroes from active (non-passive) abilities, per 10 minutes. */
    abilityDamage: 1,
    /** Best minute of hero damage, times the share of the hero's damage that came from active abilities. */
    spellBurst: 1,
  },
  disabler: {
    /** Weighted disable seconds per 10 minutes: seconds of each kind count this much. */
    stun: 1,
    /** Stuns in a game averaging under shortStunS each (e.g. bashes) count at this weight instead. */
    shortStun: 0.5,
    shortStunS: 0.5,
    /** STRATZ's non-stun disables (e.g. fear, cyclone, silence). */
    other: 0.8,
    slow: 0.2,
  },
  carry: {
    /** (kills + assists / 2) / deaths. */
    kda: 1,
    /** All damage to heroes (attacks and spells), per 10 minutes. */
    heroDamage: 1,
    /** Building damage per 10 minutes. */
    towerDamage: 1.5,
  },
} as const;

export interface GuideProfile {
  /** Games with combat stats behind the numbers. */
  games: number;
  /** Heroes the percentiles compare against (same position, enough games). */
  compared: number;
  /** 0–100 scores. */
  nuker: number; disabler: number; carry: number;
  /** The measured values the scores rank. */
  stats: {
    abilityDamagePer10: number; spellBurst: number;
    stunSPer10: number; disableSPer10: number; slowSPer10: number; weightedDisableSPer10: number;
    kda: number; heroDamagePer10: number; towerDamagePer10: number;
  };
}
