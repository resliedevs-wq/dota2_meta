import { PROFILE, type DisableKind, type GuideProfile } from '@dm/shared';

/** One hero × position's combat stat sums (agg_hero_profile). */
export interface ProfileRow {
  grp: string; heroId: number; position: number;
  games: number; minutes: number; castGames: number; castMinutes: number;
  kills: number; deaths: number; assists: number; heroDamage: number; towerDamage: number;
  peakIdx: number; dpmIdx: number; disableValue: number; hardDisableS: number;
}

/** One ability's disable total for a hero × position (agg_hero_disable). */
export interface DisableRow { grp: string; heroId: number; position: number; abilityId: number; kind: string; value: number }

type Stats = GuideProfile['stats'];

export function profileStats(r: ProfileRow, disables: DisableRow[] = []): Stats {
  const per10 = (x: number, minutes: number) => (minutes > 0 ? (x * 10) / minutes : 0);
  const total = disables.reduce((s, d) => s + d.value, 0);
  return {
    peakMinuteIdx: r.games > 0 ? r.peakIdx / r.games : 0,
    perMinuteIdx: r.games > 0 ? r.dpmIdx / r.games : 0,
    disableValuePer10: per10(r.disableValue, r.castMinutes),
    hardDisableSPer10: per10(r.hardDisableS, r.castMinutes),
    topDisables: total > 0
      ? [...disables].sort((a, b) => b.value - a.value).slice(0, 3)
        .map((d) => ({ abilityId: d.abilityId, kind: d.kind as DisableKind, share: Math.round((d.value / total) * 100) / 100 }))
      : [],
    kda: (r.kills + r.assists / 2) / Math.max(1, r.deaths),
    heroDamagePer10: per10(r.heroDamage, r.minutes),
    towerDamagePer10: per10(r.towerDamage, r.minutes),
  };
}

/**
 * Percentile (0–100) of v among the pool's values, ties counting half. `self` = v is one of the pool's
 * own values (a hero's all-positions row), which isn't compared with itself.
 */
export function percentile(v: number, pool: number[], self: boolean) {
  let below = 0;
  let equal = 0;
  for (const x of pool) {
    if (x < v) below++;
    else if (x === v) equal++;
  }
  if (self) equal--;
  const n = pool.length - (self ? 1 : 0);
  return n > 0 ? (100 * (below + equal / 2)) / n : 50;
}

const weighted = (parts: [number, number][]) => {
  const total = parts.reduce((s, [, w]) => s + w, 0);
  return total > 0 ? parts.reduce((s, [p, w]) => s + p * w, 0) / total : 0;
};

/**
 * Scores every hero × position with at least PROFILE.minGames games against all heroes' all-positions
 * rows (position 0) in its rank group, so a position's score says how it compares with every hero, not
 * only those in the role. The disabler score needs PROFILE.minGames games with cast data (else null).
 * Keyed `grp|heroId|position`.
 */
export function computeProfiles(rows: ProfileRow[], disableRows: DisableRow[] = []): Map<string, GuideProfile> {
  const out = new Map<string, GuideProfile>();
  const key = (r: { grp: string; heroId: number; position: number }) => `${r.grp}|${r.heroId}|${r.position}`;
  const disables = new Map<string, DisableRow[]>();
  for (const d of disableRows) disables.set(key(d), [...(disables.get(key(d)) ?? []), d]);

  const scored = rows.filter((r) => r.games >= PROFILE.minGames).map((r) => ({ r, s: profileStats(r, disables.get(key(r))) }));
  const pools = new Map<string, typeof scored>();
  for (const x of scored) if (x.r.position === 0) pools.set(x.r.grp, [...(pools.get(x.r.grp) ?? []), x]);
  const castOk = (x: ProfileRow) => x.castGames >= PROFILE.minGames;

  for (const { r, s } of scored) {
    const pool = pools.get(r.grp) ?? [];
    const self = r.position === 0;
    const pct = (f: (s: Stats) => number) => percentile(f(s), pool.map((x) => f(x.s)), self);
    const disablePool = pool.filter((x) => castOk(x.r)).map((x) => x.s.disableValuePer10);
    out.set(key(r), {
      games: r.games,
      compared: pool.length,
      nuker: Math.round(weighted([[pct((x) => x.peakMinuteIdx), PROFILE.nuker.peakMinute], [pct((x) => x.perMinuteIdx), PROFILE.nuker.perMinute]])),
      disabler: castOk(r) && disablePool.length > 1 ? Math.round(percentile(s.disableValuePer10, disablePool, self)) : null,
      carry: Math.round(weighted([
        [pct((x) => x.kda), PROFILE.carry.kda], [pct((x) => x.heroDamagePer10), PROFILE.carry.heroDamage],
        [pct((x) => x.towerDamagePer10), PROFILE.carry.towerDamage],
      ])),
      stats: s,
    });
  }
  return out;
}
