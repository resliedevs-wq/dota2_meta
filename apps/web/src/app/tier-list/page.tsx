import Link from 'next/link';
import { lowSampleThreshold, playsRole, ROLE_MIN_MATCH_SHARE, ROLE_MIN_SHARE, ROLE_MIN_SHARE_COMMON, type RankGroup } from '@dm/shared';
import { TierScatter, type TierPoint } from '@/components/charts/tier-scatter';
import { Filters } from '@/components/filters';
import { currentPatch, groupTotals, heroMap, heroPositionGames, heroStats } from '@/lib/data';
import { cdn } from '@/lib/format';
import { groupLabel, parseGroup, parsePosition, positionLabel } from '@/lib/labels';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Tier list' };

export default async function TierListPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const grp = parseGroup(sp.grp);
  // The two support positions are one role here (pos=4; an old pos=5 link lands on it too).
  const position = Math.min(4, parsePosition(sp.pos));
  const support = position === 4;
  const patch = await currentPatch();
  if (!patch) return <p className="text-muted">No data yet.</p>;

  const [stats, heroes, totals, byPosition] = await Promise.all([
    support ? mergeSupportStats(patch, grp) : heroStats(patch, grp, position), heroMap(), groupTotals(patch, grp),
    position > 0 ? heroPositionGames(patch, grp) : null,
  ]);
  const matches = totals?.matches ?? 0;
  const lowSample = lowSampleThreshold(grp, matches);
  // For a role, only heroes that actually play it (supports pooled): not every hero's occasional off-role games.
  const qualified = byPosition ? stats.filter((s) => playsRole(byPosition.get(s.heroId) ?? [], position, matches)) : stats;

  const points: TierPoint[] = qualified.map((s) => {
    const h = heroes.get(s.heroId);
    return {
      heroId: s.heroId, slug: h?.slug ?? String(s.heroId), name: h?.localizedName ?? `Hero ${s.heroId}`, img: cdn(h?.img), attr: h?.primaryAttr ?? 'all',
      games: s.games, wins: s.wins, winRate: s.wins / s.games,
      // Share of all matches with this hero (in this position), so positions compare on one scale.
      pickRate: s.games / Math.max(1, matches),
      lowSample: s.games < lowSample,
      // Support: open the guide of the support position the hero plays more.
      query: 'mainPos' in s ? `?grp=${grp}&pos=${s.mainPos}` : undefined,
    };
  });
  const query = `?grp=${grp}${position ? `&pos=${position}` : ''}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Tier list</h1>
          <p className="text-sm text-muted">
            Patch {patch} · {groupLabel(grp)} · {support ? 'Support' : positionLabel(position)} · {matches.toLocaleString('en')} EU matches
          </p>
        </div>
        <Filters base="/tier-list" grp={grp} position={position} mergeSupports />
      </div>
      {points.length ? (
        // Breaks out of the page column to the full window width: more room for every hero's label.
        <div className="relative left-1/2 w-[calc(100vw-3rem)] -translate-x-1/2 rounded-lg border border-line bg-panel p-3 sm:p-4">
          <TierScatter points={points} query={query} pickLabel={position === 0 ? 'Pick rate' : `Picked as ${support ? 'support' : positionLabel(position).toLowerCase()}`} />
        </div>
      ) : (
        <p className="rounded-lg border border-line bg-panel p-6 text-muted">No matches in this group yet. Data collection runs continuously; check back later.</p>
      )}
      <p className="text-xs text-muted">
        Top-right heroes are popular and winning; top-left are strong but under-picked. Hollow dots have fewer than {lowSample} games.
        {position > 0 && ` Only heroes that play this role are shown: more than ${Math.round(ROLE_MIN_SHARE * 100)}% of their games in it, their most-played role, or played there in at least ${ROLE_MIN_MATCH_SHARE * 100}% of all matches (and ${Math.round(ROLE_MIN_SHARE_COMMON * 100)}% of their games).`}
        Hover a dot for numbers, click it for the guide, or see the <Link href={`/heroes${query}`} className="underline hover:text-text">table view</Link>.
      </p>
    </div>
  );
}

/** Soft and hard support as one role: games and wins summed per hero; mainPos = the one it plays more. */
async function mergeSupportStats(patch: string, grp: RankGroup) {
  const [soft, hard] = await Promise.all([heroStats(patch, grp, 4), heroStats(patch, grp, 5)]);
  const out = new Map<number, { heroId: number; games: number; wins: number; mainPos: number; posGames: number }>();
  for (const [pos, rows] of [[4, soft], [5, hard]] as const) {
    for (const r of rows) {
      const m = out.get(r.heroId) ?? { heroId: r.heroId, games: 0, wins: 0, mainPos: pos, posGames: 0 };
      m.games += r.games;
      m.wins += r.wins;
      if (r.games > m.posGames) { m.mainPos = pos; m.posGames = r.games; }
      out.set(r.heroId, m);
    }
  }
  return [...out.values()];
}
