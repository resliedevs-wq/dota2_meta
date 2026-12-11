/**
 * Hero role profiles: how much of a nuker, disabler and carry a hero is in real games, from STRATZ's
 * combat stats and cast reports. Each score is 0–100: the hero's percentile among all heroes (their
 * all-positions rows), combining the component percentiles with these weights.
 */
/**
 * Role profiles are postponed (too much fine-tuning for now): when false, nothing computes, stores or
 * shows them — no aggregate steps, no sync-disables job, no OpenDota cast data. The code and tables
 * stay for a later attempt.
 */
export const ROLE_PROFILES_ENABLED = false;

export const PROFILE = {
  version: 2,
  /** Games with combat stats a hero needs at a position to get (and count towards) scores. */
  minGames: 30,
  /** Damage in a short window, any damage type. Both are relative to players in games of similar length (5-minute buckets). */
  nuker: {
    /** Best single minute of damage to heroes. */
    peakMinute: 0.7,
    /** Damage to heroes per minute over the game. */
    perMinute: 0.3,
  },
  /**
   * Per enemy-hero hit: kind weight × duration^durationExp (longer disables are worth more than
   * their length: a 4 s stun beats two 2 s stuns), summed per 10 minutes.
   */
  disabler: {
    durationExp: 1.5,
    kinds: { stun: 1, hex: 0.9, taunt: 0.9, fear: 0.9, sleep: 0.3, cyclone: 0.3, silence: 0.4, root: 0.4, disarm: 0.3 },
    /** Slows scale with the movement slow: 10% → 0.05, 100% → 0.1 (a 100% slow leaves the 100 minimum move speed). */
    slow: { minPct: 10, minWeight: 0.05, maxPct: 100, maxWeight: 0.1 },
  },
  carry: {
    /** (kills + assists / 2) / deaths. */
    kda: 0.2,
    /** All damage to heroes (attacks and spells), per 10 minutes. */
    heroDamage: 0.6,
    /** Building damage per 10 minutes. */
    towerDamage: 0.2,
  },
} as const;

export type DisableKind = 'stun' | 'hex' | 'taunt' | 'fear' | 'sleep' | 'cyclone' | 'silence' | 'root' | 'disarm' | 'slow';

/** A disable's weight per hit before the duration term (slowPct: the movement slow, for slows). */
export function disableKindWeight(kind: DisableKind, slowPct = 20) {
  if (kind !== 'slow') return PROFILE.disabler.kinds[kind];
  const s = PROFILE.disabler.slow;
  const f = Math.min(1, Math.max(0, (slowPct - s.minPct) / (s.maxPct - s.minPct)));
  return s.minWeight + f * (s.maxWeight - s.minWeight);
}

/** Value of one hit: kind weight × duration^durationExp. */
export function disableHitValue(kind: DisableKind, durationS: number, slowPct?: number) {
  return disableKindWeight(kind, slowPct) * Math.max(0, durationS) ** PROFILE.disabler.durationExp;
}

export interface GuideProfile {
  /** Games with combat stats behind the numbers. */
  games: number;
  /** Heroes the percentiles compare against (all heroes' all-positions rows with enough games). */
  compared: number;
  /** 0–100 scores. */
  /** disabler: null until enough games have cast data. */
  nuker: number; disabler: number | null; carry: number;
  /** The measured values the scores rank. */
  stats: {
    /** Best minute and per-minute damage to heroes, vs the median player in games of the same length (1 = median). */
    peakMinuteIdx: number; perMinuteIdx: number;
    /** Disable value (see PROFILE.disabler) and seconds of non-slow disables on enemy heroes, per 10 minutes. */
    disableValuePer10: number; hardDisableSPer10: number;
    /** Abilities contributing most to the disable value, with their share of it (0–1). */
    topDisables: { abilityId: number; kind: DisableKind; share: number }[];
    kda: number; heroDamagePer10: number; towerDamagePer10: number;
  };
}
