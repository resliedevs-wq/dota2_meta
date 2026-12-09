/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import { Segmented } from '@/components/filters';
import { HeroImg, ItemImg } from '@/components/icons';
import { bigNameComparison, bigNameTotals, followedPlayers, MIN_BIG_GAMES, MIN_BIG_PLAYERS, MIN_DIFF } from '@/lib/bigNames';
import { currentPatch, heroMap, itemMap } from '@/lib/data';
import { mmss, parsePosition, pct, POSITIONS, positionLabel, signedPct, wrClass } from '@/lib/labels';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Big names' };

export default async function BigNamesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const position = parsePosition(sp.pos);
  const patch = await currentPatch();
  if (!patch) return <p className="text-muted">No data yet.</p>;

  const [compare, totals, followed, heroes, items] = await Promise.all([
    bigNameComparison(patch, position), bigNameTotals(), followedPlayers(patch), heroMap(), itemMap(),
  ]);
  const bigGames = compare.reduce((s, h) => s + h.big.games, 0);
  const compared = compare.filter((h) => h.big.games >= MIN_BIG_GAMES && h.big.players >= MIN_BIG_PLAYERS);
  const diffs = compared.flatMap((h) => h.items.map((i) => ({ hero: h, item: i })));
  const significant = diffs.filter((d) => d.item.significant).sort((a, b) => a.item.p - b.item.p);
  const leads = diffs.filter((d) => !d.item.significant && Math.abs(d.item.diff) >= MIN_DIFF).sort((a, b) => a.item.p - b.item.p).slice(0, 10);
  const mostPlayed = compare.filter((h) => h.big.games > 0).sort((a, b) => b.big.games - a.big.games).slice(0, 15);

  const DiffTable = ({ rows, muted }: { rows: typeof diffs; muted?: boolean }) => (
    <div className="overflow-x-auto rounded-lg border border-line">
      <table className={`w-full text-sm ${muted ? 'text-muted' : ''}`}>
        <thead className="bg-panel-2 text-left text-xs uppercase tracking-wide text-muted">
          <tr><th className="px-3 py-2">Hero</th><th className="px-3 py-2">Item</th><th className="px-3 py-2 text-right">Big names</th><th className="px-3 py-2 text-right">Rest of Divine+</th><th className="px-3 py-2 text-right">Difference</th><th className="px-3 py-2 text-right">Median timing</th></tr>
        </thead>
        <tbody>
          {rows.map(({ hero, item }) => {
            const h = heroes.get(hero.heroId);
            const it = items.get(item.itemId);
            return (
              <tr key={`${hero.heroId}:${item.itemId}`} className="border-t border-line bg-panel">
                <td className="px-3 py-2">
                  <Link href={`/heroes/${h?.slug}${position ? `?pos=${position}` : ''}#big-names`} className="flex items-center gap-2 hover:underline">
                    <HeroImg hero={h} size="sm" /> <span className="whitespace-nowrap">{h?.localizedName}</span>
                  </Link>
                </td>
                <td className="px-3 py-2"><span className="flex items-center gap-2"><ItemImg item={it} size="sm" /> <span className="whitespace-nowrap">{it?.dname ?? it?.name}</span></span></td>
                <td className="px-3 py-2 text-right tabular-nums">{pct(item.bigShare, 0)} <span className="text-xs text-muted">({item.bigGames}/{hero.big.games})</span></td>
                <td className="px-3 py-2 text-right tabular-nums">{pct(item.baseShare, 0)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{signedPct(item.diff, 0)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-muted">
                  {item.bigMedianS != null && item.baseMedianS != null ? `${mmss(item.bigMedianS)} vs ${mmss(item.baseMedianS)}` : '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Big names</h1>
          <p className="text-sm text-muted">
            Patch {patch} · {positionLabel(position)} · {totals.pros} verified pros{totals.leaderboard ? ` + EU top-100 players we’ve identified` : ''} · their EU Divine+ games vs everyone else’s
          </p>
        </div>
        <Segmented options={POSITIONS.map((p) => ({ key: String(p.id), label: p.id === 0 ? 'All' : `${p.id} · ${p.label}` }))}
          active={String(position)} href={(p) => `/big-names${p !== '0' ? `?pos=${p}` : ''}`} />
      </div>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile label="Big names seen" value={followed.seen} hint="Followed players in this patch’s games" />
        <Tile label="Their games" value={bigGames.toLocaleString('en')} hint="Parsed, with item timings" />
        <Tile label="Heroes compared" value={compared.length} hint={`≥${MIN_BIG_GAMES} games by ≥${MIN_BIG_PLAYERS} big names`} />
        <Tile label="Significant differences" value={significant.length} />
      </section>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Where big names build differently</h2>
        <p className="text-sm text-muted">
          Share of games in which an item is bought at all (after the horn). Listed when the gap is at least {Math.round(MIN_DIFF * 100)} points
          and stays significant after correcting for the hundreds of hero × item comparisons (Fisher’s exact test, Benjamini–Hochberg at a 5% false-discovery rate).
        </p>
        {significant.length ? <DiffTable rows={significant} /> : (
          <div className="rounded-lg border border-line bg-panel p-4 text-sm text-muted">
            No significant differences yet: big names have only played {bigGames.toLocaleString('en')} parsed games this patch, and a hero needs
            at least {MIN_BIG_GAMES} games from {MIN_BIG_PLAYERS}+ different big names to be compared. This fills in as data (and the 7.42a history backfill) comes in.
          </div>
        )}
        {leads.length > 0 && (
          <details className="rounded-lg border border-line bg-panel p-3">
            <summary className="cursor-pointer text-sm">Largest gaps that are not significant yet ({leads.length}) — likely noise, shown for curiosity</summary>
            <div className="mt-3"><DiffTable rows={leads} muted /></div>
          </details>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">What they play most</h2>
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full text-sm">
            <thead className="bg-panel-2 text-left text-xs uppercase tracking-wide text-muted">
              <tr><th className="px-3 py-2">Hero</th><th className="px-3 py-2 text-right">Big-name games</th><th className="px-3 py-2 text-right">Different players</th><th className="px-3 py-2 text-right">Their win rate</th><th className="px-3 py-2 text-right">Divine+ win rate</th></tr>
            </thead>
            <tbody>
              {mostPlayed.map((h) => {
                const hero = heroes.get(h.heroId);
                const wr = h.big.wins / h.big.games;
                const baseWr = h.base.games ? h.base.wins / h.base.games : null;
                return (
                  <tr key={h.heroId} className="border-t border-line bg-panel">
                    <td className="px-3 py-2"><Link href={`/heroes/${hero?.slug}#big-names`} className="flex items-center gap-2 hover:underline"><HeroImg hero={hero} size="sm" /> {hero?.localizedName}</Link></td>
                    <td className="px-3 py-2 text-right tabular-nums">{h.big.games}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{h.big.players}</td>
                    <td className={`px-3 py-2 text-right tabular-nums ${h.big.games >= 20 ? wrClass(wr) : ''}`}>{pct(wr)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted">{pct(baseWr)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Pros seen this patch</h2>
        <p className="text-sm text-muted">
          Verified pros (OpenDota’s pro directory) with public match data. {followed.seen - followed.listed.length > 0 && `${followed.seen - followed.listed.length} more big names (hidden profiles or leaderboard players) count toward the numbers above but aren’t listed.`}
        </p>
        {followed.listed.length ? (
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {followed.listed.map((p) => (
              <li key={p.accountId} className="flex items-center justify-between gap-3 rounded-lg border border-line bg-panel px-3 py-2">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{p.name}</span>
                  <span className="block truncate text-xs text-muted">{p.team ?? 'No team'} · {p.games} game{p.games === 1 ? '' : 's'}</span>
                </span>
                <span className="flex shrink-0 gap-1">{p.heroIds.map((id) => <HeroImg key={id} hero={heroes.get(id)} size="sm" />)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="rounded-lg border border-line bg-panel p-4 text-sm text-muted">None with public match data yet.</p>}
      </section>
    </div>
  );
}

function Tile({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-lg border border-line bg-panel p-4">
      <div className="text-xs uppercase tracking-wide text-muted">{label}</div>
      <div className="mt-1 text-2xl font-semibold">{value}</div>
      {hint && <div className="mt-1 text-xs text-muted">{hint}</div>}
    </div>
  );
}
