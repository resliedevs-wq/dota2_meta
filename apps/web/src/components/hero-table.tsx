'use client';
/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import { useMemo, useState } from 'react';

export interface HeroTableRow {
  slug: string; name: string; img: string | undefined;
  games: number; winRate: number; pickRate: number; banRate: number | null; laneScore: number | null; lowSample: boolean;
}

type Key = 'name' | 'games' | 'winRate' | 'pickRate' | 'banRate' | 'laneScore';
const pct = (x: number | null) => (x == null ? '—' : `${(x * 100).toFixed(1)}%`);
const wrClass = (wr: number) => (wr >= 0.52 ? 'text-buff' : wr <= 0.48 ? 'text-nerf' : '');

export function HeroTable({ rows, query, pickLabel }: { rows: HeroTableRow[]; query: string; pickLabel: string }) {
  const [sort, setSort] = useState<{ key: Key; desc: boolean }>({ key: 'winRate', desc: true });
  const [filter, setFilter] = useState('');
  // Hide small samples by default, unless that would hide everything (early in a patch).
  const [hideFew, setHideFew] = useState(() => rows.some((r) => !r.lowSample));
  const sorted = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return rows.filter((r) => (!f || r.name.toLowerCase().includes(f)) && (!hideFew || !r.lowSample)).toSorted((a, b) => {
      const av = a[sort.key] ?? -1;
      const bv = b[sort.key] ?? -1;
      const c = typeof av === 'string' ? av.localeCompare(bv as string) : (av as number) - (bv as number);
      return sort.desc ? -c : c;
    });
  }, [rows, sort, filter, hideFew]);

  const maxGames = Math.max(1, ...rows.map((r) => r.games));
  const head = (key: Key, label: string, right = true) => (
    <th className={`cursor-pointer select-none px-3 py-2 ${right ? 'text-right' : ''}`}
      onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : key !== 'name' }))}>
      {label}{sort.key === key ? (sort.desc ? ' ▾' : ' ▴') : ''}
    </th>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-4">
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter heroes…"
          className="w-full max-w-xs rounded-md border border-line bg-panel px-3 py-1.5 text-sm outline-none focus:border-accent" />
        <label className="flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" checked={hideFew} onChange={(e) => setHideFew(e.target.checked)} className="accent-accent" />
          Hide heroes with few games ({rows.filter((r) => r.lowSample).length})
        </label>
      </div>
      <div className="overflow-x-auto rounded-lg border border-line">
        <table className="w-full text-sm">
          <thead className="bg-panel-2 text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              {head('name', 'Hero', false)}
              {head('winRate', 'Win rate')}
              {head('pickRate', pickLabel)}
              {head('banRate', 'Ban rate')}
              {head('laneScore', 'Lane')}
              {head('games', 'Games')}
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.slug} className="border-t border-line bg-panel hover:bg-panel-2">
                <td className="px-3 py-1.5">
                  <Link href={`/heroes/${r.slug}${query}`} className="flex items-center gap-2 font-medium hover:text-accent">
                    {r.img && <img src={r.img} alt="" className="h-6 w-[42px] rounded object-cover" loading="lazy" />}
                    {r.name}
                    {r.lowSample && <span className="rounded bg-panel-2 px-1.5 text-[10px] font-normal text-muted" title="Small sample: treat with care">few games</span>}
                  </Link>
                </td>
                <td className={`px-3 py-1.5 text-right tabular-nums font-medium ${wrClass(r.winRate)}`}>{pct(r.winRate)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{pct(r.pickRate)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums text-muted">{pct(r.banRate)}</td>
                <td className={`px-3 py-1.5 text-right tabular-nums ${r.laneScore == null ? 'text-muted' : wrClass(r.laneScore)}`}>{pct(r.laneScore)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums text-muted">
                  <div className="ml-auto flex w-28 items-center justify-end gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded bg-panel-2"><div className="h-full bg-accent/60" style={{ width: `${(100 * r.games) / maxGames}%` }} /></div>
                    {r.games.toLocaleString('en')}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
