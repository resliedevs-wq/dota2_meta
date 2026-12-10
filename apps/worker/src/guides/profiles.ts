import { PROFILE, type GuideProfile } from '@dm/shared';

/** One hero × position's combat stat sums (agg_hero_profile). */
export interface ProfileRow {
  grp: string; heroId: number; position: number;
  games: number; minutes: number; kills: number; deaths: number; assists: number;
  heroDamage: number; towerDamage: number; abilityDamage: number; spellBurst: number;
  stunS: number; shortStunS: number; disableS: number; slowS: number;
}

type Stats = GuideProfile['stats'];

export function profileStats(r: ProfileRow): Stats {
  const per10 = (x: number) => (r.minutes > 0 ? (x * 10) / r.minutes : 0);
  const w = PROFILE.disabler;
  const longStunS = r.stunS - r.shortStunS;
  return {
    abilityDamagePer10: per10(r.abilityDamage),
    spellBurst: r.games > 0 ? r.spellBurst / r.games : 0,
    stunSPer10: per10(r.stunS),
    disableSPer10: per10(r.disableS),
    slowSPer10: per10(r.slowS),
    weightedDisableSPer10: per10(w.stun * longStunS + w.shortStun * r.shortStunS + w.other * r.disableS + w.slow * r.slowS),
    kda: (r.kills + r.assists / 2) / Math.max(1, r.deaths),
    heroDamagePer10: per10(r.heroDamage),
    towerDamagePer10: per10(r.towerDamage),
  };
}

/** Share of the other values strictly below v, ties counting half: 0–100. */
function percentile(v: number, all: number[]) {
  if (all.length <= 1) return 50;
  let below = 0;
  let equal = 0;
  for (const x of all) {
    if (x < v) below++;
    else if (x === v) equal++;
  }
  return (100 * (below + (equal - 1) / 2)) / (all.length - 1);
}

const weighted = (parts: [number, number][]) => {
  const total = parts.reduce((s, [, w]) => s + w, 0);
  return total > 0 ? parts.reduce((s, [p, w]) => s + p * w, 0) / total : 0;
};

/**
 * Scores every hero × position with at least PROFILE.minGames games, against the others in its rank
 * group and position. Keyed `grp|heroId|position`.
 */
export function computeProfiles(rows: ProfileRow[]): Map<string, GuideProfile> {
  const out = new Map<string, GuideProfile>();
  const groups = new Map<string, ProfileRow[]>();
  for (const r of rows) {
    if (r.games < PROFILE.minGames) continue;
    const k = `${r.grp}|${r.position}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  for (const list of groups.values()) {
    const stats = list.map(profileStats);
    const col = (f: (s: Stats) => number) => stats.map(f);
    const cols = {
      abilityDamage: col((s) => s.abilityDamagePer10), spellBurst: col((s) => s.spellBurst),
      disable: col((s) => s.weightedDisableSPer10),
      kda: col((s) => s.kda), heroDamage: col((s) => s.heroDamagePer10), towerDamage: col((s) => s.towerDamagePer10),
    };
    list.forEach((r, i) => {
      const s = stats[i]!;
      const p = (c: keyof typeof cols, v: number) => percentile(v, cols[c]);
      out.set(`${r.grp}|${r.heroId}|${r.position}`, {
        games: r.games,
        compared: list.length,
        nuker: Math.round(weighted([[p('abilityDamage', s.abilityDamagePer10), PROFILE.nuker.abilityDamage], [p('spellBurst', s.spellBurst), PROFILE.nuker.spellBurst]])),
        disabler: Math.round(p('disable', s.weightedDisableSPer10)),
        carry: Math.round(weighted([
          [p('kda', s.kda), PROFILE.carry.kda], [p('heroDamage', s.heroDamagePer10), PROFILE.carry.heroDamage],
          [p('towerDamage', s.towerDamagePer10), PROFILE.carry.towerDamage],
        ])),
        stats: s,
      });
    });
  }
  return out;
}
