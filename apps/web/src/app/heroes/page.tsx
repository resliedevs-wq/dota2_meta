import { lowSampleThreshold } from '@dm/shared';
import { Filters } from '@/components/filters';
import { HeroTable, type HeroTableRow } from '@/components/hero-table';
import { currentPatch, groupTotals, heroMap, heroStats } from '@/lib/data';
import { cdn } from '@/lib/format';
import { groupLabel, parseGroup, parsePosition, positionLabel } from '@/lib/labels';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Heroes' };

export default async function HeroesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const grp = parseGroup(sp.grp);
  const position = parsePosition(sp.pos);
  const patch = await currentPatch();
  if (!patch) return <p className="text-muted">No data yet.</p>;

  const [stats, heroes, totals] = await Promise.all([heroStats(patch, grp, position), heroMap(), groupTotals(patch, grp)]);
  
  const matches = totals?.matches ?? 0;
  const lowSample = lowSampleThreshold(grp, matches);

  const rows: HeroTableRow[] = stats.map((s) => {
    const h = heroes.get(s.heroId);
    return {
      slug: h?.slug ?? String(s.heroId),
      name: h?.localizedName ?? `Hero ${s.heroId}`,
      img: cdn(h?.img),
      games: s.games,
      winRate: s.wins / s.games,
      pickRate: position === 0 ? s.games / Math.max(1, matches) : s.games / Math.max(1, s.allGames),
      banRate: position === 0 ? s.bans / Math.max(1, matches) : null,
      laneScore: s.laneGames >= 10 ? (s.laneWins + 0.5 * s.laneDraws) / s.laneGames : null,
      lowSample: s.games < lowSample,
    };
  });
  const query = `?grp=${grp}${position ? `&pos=${position}` : ''}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Heroes</h1>
          <p className="text-sm text-muted">
            Patch {patch} · {groupLabel(grp)} · {positionLabel(position)} · {matches.toLocaleString('en')} EU matches
          </p>
        </div>
        <Filters base="/heroes" grp={grp} position={position} />
      </div>
      {rows.length ? (
        <HeroTable rows={rows} query={query} pickLabel={position === 0 ? 'Pick rate' : 'Played here'} />
      ) : (
        <p className="rounded-lg border border-line bg-panel p-6 text-muted">No matches in this group yet. Data collection runs continuously; check back later.</p>
      )}
      <p className="text-xs text-muted">
        Lane = lane win rate (draws count half). {position === 0 ? 'Pick rate = share of matches with the hero.' : 'Played here = share of the hero’s games at this position.'}{' '}
        “Few games” = under {lowSample} games.
      </p>
    </div>
  );
}
