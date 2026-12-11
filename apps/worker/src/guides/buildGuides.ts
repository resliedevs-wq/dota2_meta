import {
  aggGroupTotals, aggHero, aggHeroAbilityPoints, aggHeroDisable, aggHeroDuration, aggHeroItem, aggHeroPair, aggHeroSkillBuild,
  aggHeroProfile, aggHeroSkillPath, aggHeroStartSet, aggHeroTalent, aggLaneMatchup, guides, heroAbilities, type Db,
} from '@dm/db';
import { GUIDE_THRESHOLDS, lowSampleThreshold, ROLE_PROFILES_ENABLED, SHOWN_RANK_GROUPS, type RankGroup } from '@dm/shared';
import { eq } from 'drizzle-orm';
import { buildGuide, type GuideInput, type HeroRow } from './buildGuide.ts';
import { computeProfiles } from './profiles.ts';

/** Positions get their own guide when at least this share of the hero's games are played there. */
const MIN_POSITION_SHARE = 0.1;

const keyOf = (grp: string, heroId: number, position: number) => `${grp}|${heroId}|${position}`;
function groupRows<T extends { grp: string; heroId: number; position: number }>(rows: T[]) {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = keyOf(r.grp, r.heroId, r.position);
    const list = m.get(k);
    if (list) list.push(r);
    else m.set(k, [r]);
  }
  return m;
}

export async function buildGuides(db: Db, patch: string) {
  const [profileRows, disableRows, totals, heroRows, durations, itemRows, startSets, builds, paths, points, talents, pairRows, laneRows, tiers] = await Promise.all([
    db.select().from(aggHeroProfile).where(eq(aggHeroProfile.patch, patch)),
    db.select().from(aggHeroDisable).where(eq(aggHeroDisable.patch, patch)),
    db.select().from(aggGroupTotals).where(eq(aggGroupTotals.patch, patch)),
    db.select().from(aggHero).where(eq(aggHero.patch, patch)),
    db.select().from(aggHeroDuration).where(eq(aggHeroDuration.patch, patch)),
    db.select().from(aggHeroItem).where(eq(aggHeroItem.patch, patch)),
    db.select().from(aggHeroStartSet).where(eq(aggHeroStartSet.patch, patch)),
    db.select().from(aggHeroSkillBuild).where(eq(aggHeroSkillBuild.patch, patch)),
    db.select().from(aggHeroSkillPath).where(eq(aggHeroSkillPath.patch, patch)),
    db.select().from(aggHeroAbilityPoints).where(eq(aggHeroAbilityPoints.patch, patch)),
    db.select().from(aggHeroTalent).where(eq(aggHeroTalent.patch, patch)),
    db.select().from(aggHeroPair).where(eq(aggHeroPair.patch, patch)),
    db.select().from(aggLaneMatchup).where(eq(aggLaneMatchup.patch, patch)),
    db.select({ heroId: heroAbilities.heroId, abilityId: heroAbilities.abilityId, tier: heroAbilities.talentTier }).from(heroAbilities).where(eq(heroAbilities.kind, 'talent')),
  ]);

  const profiles = ROLE_PROFILES_ENABLED ? computeProfiles(profileRows, disableRows) : new Map();
  const hero = new Map(heroRows.map((r) => [keyOf(r.grp, r.heroId, r.position), r]));
  const byDur = groupRows(durations);
  const byItem = groupRows(itemRows);
  const bySet = groupRows(startSets);
  const byBuild = groupRows(builds);
  const pathByKey = new Map(paths.map((r) => [keyOf(r.grp, r.heroId, r.position), r]));
  const byPoints = groupRows(points);
  const byTalent = groupRows(talents);
  const byLane = groupRows(laneRows);
  const pairsByHero = new Map<string, typeof pairRows>();
  for (const p of pairRows) {
    const k = `${p.grp}|${p.heroId}`;
    pairsByHero.set(k, [...(pairsByHero.get(k) ?? []), p]);
  }
  const tiersByHero = new Map<number, { abilityId: number; tier: number }[]>();
  for (const t of tiers) if (t.tier) tiersByHero.set(t.heroId, [...(tiersByHero.get(t.heroId) ?? []), { abilityId: t.abilityId, tier: t.tier }]);

  const out: (typeof guides.$inferInsert)[] = [];
  for (const { id: grp } of SHOWN_RANK_GROUPS) {
    const th = GUIDE_THRESHOLDS[grp as RankGroup];
    const groupMatches = totals.find((t) => t.grp === grp)?.matches ?? 0;
    const lowSample = lowSampleThreshold(grp as RankGroup, groupMatches);
    const heroWinRates = new Map(heroRows.filter((r) => r.grp === grp && r.position === 0 && r.games > 0).map((r) => [r.heroId, r.wins / r.games]));

    for (const r of heroRows) {
      if (r.grp !== grp || r.games < th.minGames) continue;
      const all = hero.get(keyOf(grp, r.heroId, 0))!;
      if (r.position > 0 && r.games / all.games < MIN_POSITION_SHARE) continue;
      const k = keyOf(grp, r.heroId, r.position);
      const input: GuideInput = {
        patch, grp: grp as RankGroup, heroId: r.heroId, position: r.position,
        hero: r as HeroRow, heroAll: all as HeroRow, groupMatches,
        durations: byDur.get(k) ?? [],
        items: (byItem.get(k) ?? []).filter((r) => r.slot !== 'held') as GuideInput['items'],
        gemHeld: (byItem.get(k) ?? []).find((r) => r.slot === 'held') ?? null,
        startSets: bySet.get(k) ?? [],
        builds: byBuild.get(k) ?? [],
        skillPath: pathByKey.get(k) ?? null,
        abilityPoints: byPoints.get(k) ?? [],
        talents: byTalent.get(k) ?? [],
        talentTiers: tiersByHero.get(r.heroId) ?? [],
        pairs: (pairsByHero.get(`${grp}|${r.heroId}`) ?? []) as GuideInput['pairs'],
        heroWinRates,
        lane: byLane.get(k) ?? [],
      };
      out.push({
        patch, grp, heroId: r.heroId, position: r.position,
        sampleSize: r.games, lowSample: r.games < lowSample, data: { ...buildGuide(input), profile: profiles.get(k) ?? null }, summary: null,
      });
    }
  }

  await db.transaction(async (tx) => {
    await tx.delete(guides).where(eq(guides.patch, patch));
    for (let i = 0; i < out.length; i += 200) await tx.insert(guides).values(out.slice(i, i + 200));
  });
  console.log(`[build-guides] ${patch}: ${out.length} guides (${out.filter((g) => g.lowSample).length} low-sample)`);
  return out.length;
}
