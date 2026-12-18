import { SHOWN_RANK_GROUPS } from '@dm/shared';
import { MatchupHeatmap, type MatrixHero } from '@/components/charts/matchup-heatmap';
import { Segmented } from '@/components/filters';
import { currentPatch, groupTotals, matchupMatrix } from '@/lib/data';
import { cdn } from '@/lib/format';
import { groupLabel, parseGroup } from '@/lib/labels';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Matchups' };

const RELATIONS = [{ key: 'enemy', label: 'Counters' }, { key: 'ally', label: 'Synergy' }] as const;
const SORTS = [{ key: 'name', label: 'A–Z' }, { key: 'winRate', label: 'By win rate' }] as const;

export default async function MatchupsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const grp = parseGroup(sp.grp);
  const relation = sp.rel === 'ally' ? 'ally' : 'enemy';
  const sort = sp.sort === 'winRate' ? 'winRate' : 'name';
  const patch = await currentPatch();
  if (!patch) return <p className="text-muted">No data yet.</p>;

  const [matrix, totals] = await Promise.all([matchupMatrix(patch, grp, relation, sort), groupTotals(patch, grp)]);
  const href = (o: { grp?: string; rel?: string; sort?: string }) => {
    const q = new URLSearchParams({ grp: o.grp ?? grp, rel: o.rel ?? relation, sort: o.sort ?? sort });
    return `/matchups?${q}`;
  };
  const heroes: MatrixHero[] = matrix.heroes.map((h) => ({ id: h.id, name: h.name, slug: h.slug, img: cdn(h.img), winRate: h.winRate }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Matchups</h1>
          <p className="text-sm text-muted">
            Patch {patch} · {groupLabel(grp)} · {(totals?.matches ?? 0).toLocaleString('en')} EU matches
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          {SHOWN_RANK_GROUPS.length > 1 && <Segmented options={SHOWN_RANK_GROUPS.map((g) => ({ key: g.id, label: g.label }))} active={grp} href={(g) => href({ grp: g })} />}
          <Segmented options={[...RELATIONS]} active={relation} href={(r) => href({ rel: r })} />
          <Segmented options={[...SORTS]} active={sort} href={(s) => href({ sort: s })} />
        </div>
      </div>
      {heroes.length ? (
        // Breaks out of the page column to the full window width so all 127 columns fit without scrolling.
        <div className="relative left-1/2 w-[calc(100vw-3rem)] -translate-x-1/2 rounded-lg border border-line bg-panel p-3 sm:p-4">
          <MatchupHeatmap heroes={heroes} games={matrix.games} wins={matrix.wins} relation={relation} query={`?grp=${grp}`} />
        </div>
      ) : (
        <p className="rounded-lg border border-line bg-panel p-6 text-muted">No matches in this group yet.</p>
      )}
      <p className="text-xs text-muted">
        Each row is a hero; each cell is how much better (blue) or worse (red) it does {relation === 'enemy' ? 'against' : 'alongside'} the column hero
        than both heroes’ overall win rates predict. Pairs with few games are pulled toward zero, so pale cells mean “no clear effect yet”.
        Hover a cell for numbers; click to open the row hero’s guide, which lists the strongest pairs.
      </p>
    </div>
  );
}
