'use client';
/* eslint-disable @next/next/no-img-element */
import { useState } from 'react';
import { TipRow } from './core';

/** Categorical slots 1 and 2, validated as a pair against each theme's panel (CSS vars in globals.css). */
const BASE = 'var(--color-chart-base)';
const BIG = 'var(--color-chart-big)';

export interface ItemCompareRow {
  itemId: number; name: string; img: string | undefined;
  bigShare: number; baseShare: number; bigGames: number;
  bigMedianS: number | null; baseMedianS: number | null;
  p: number; significant: boolean;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Dot shapes differ too (circle vs diamond), so the two cohorts never rely on colour alone. */
function Mark({ kind, size = 10 }: { kind: 'base' | 'big'; size?: number }) {
  return kind === 'base'
    ? <span className="inline-block rounded-full" style={{ width: size, height: size, background: BASE, boxShadow: '0 0 0 2px var(--color-panel)' }} />
    : <span className="inline-block rotate-45" style={{ width: size - 1, height: size - 1, background: BIG, boxShadow: '0 0 0 2px var(--color-panel)' }} />;
}

export function ItemCompareLegend() {
  return (
    <div className="flex flex-wrap items-center gap-4 text-xs text-muted">
      <span className="inline-flex items-center gap-1.5"><Mark kind="big" /> Pros</span>
      <span className="inline-flex items-center gap-1.5"><Mark kind="base" /> Rest of Divine+</span>
      <span>★ = significant difference</span>
    </div>
  );
}

/** Dumbbell rows: share of games in which each item is bought, pros vs the rest of Divine+. */
export function ItemCompare({ rows, bigGames, baseGames }: { rows: ItemCompareRow[]; bigGames: number; baseGames: number }) {
  const [hover, setHover] = useState<number | null>(null);
  return (
    <div className="space-y-3">
      <ItemCompareLegend />
      <ul className="space-y-0.5" aria-label="Item purchase rates, pros versus the rest of Divine+">
        {rows.map((r) => {
          const lo = Math.min(r.bigShare, r.baseShare);
          const hi = Math.max(r.bigShare, r.baseShare);
          const open = hover === r.itemId;
          const timing = r.bigMedianS != null && r.baseMedianS != null ? r.bigMedianS - r.baseMedianS : null;
          return (
            <li key={r.itemId} className="relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded px-1 py-1 hover:bg-panel-2 sm:grid-cols-[minmax(0,12rem)_1fr_auto]"
              onPointerEnter={() => setHover(r.itemId)} onPointerLeave={() => setHover(null)}>
              <span className="flex min-w-0 items-center gap-2 text-sm">
                {r.img ? <img src={r.img} alt="" className="h-6 w-[33px] shrink-0 rounded object-cover" /> : <span className="h-6 w-[33px] shrink-0 rounded bg-panel-2" />}
                <span className="truncate">{r.name}</span>
              </span>
              <span className="relative order-last col-span-2 h-5 sm:order-none sm:col-span-1 sm:h-6" aria-hidden>
                <span className="absolute inset-x-0 top-1/2 h-px bg-line" />
                <span className="absolute top-1/2 h-0.5 -translate-y-1/2 bg-muted/60" style={{ left: `${lo * 100}%`, width: `${(hi - lo) * 100}%` }} />
                <span className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 leading-none" style={{ left: `${r.baseShare * 100}%` }}><Mark kind="base" /></span>
                <span className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 leading-none" style={{ left: `${r.bigShare * 100}%` }}><Mark kind="big" /></span>
              </span>
              <span className="w-24 text-right text-xs tabular-nums">
                <span className="text-text">{pct(r.bigShare)}</span>
                <span className="text-muted"> vs {pct(r.baseShare)}</span>
                <span className={r.significant ? 'ml-1 text-text' : 'ml-1 invisible'} title="Significant difference">★</span>
              </span>
              {open && (
                <div role="status" className="pointer-events-none absolute right-0 top-full z-10 mt-1 w-64 rounded-md border border-line bg-panel-2 px-3 py-2 text-xs shadow-lg">
                  <div className="mb-1 font-semibold">{r.name}</div>
                  <TipRow label="Pros buy it" value={`${pct(r.bigShare)} (${r.bigGames} of ${bigGames})`} />
                  <TipRow label="Rest of Divine+" value={`${pct(r.baseShare)} of ${baseGames.toLocaleString('en')}`} />
                  {timing != null && <TipRow label="Median timing" value={`${mmss(r.bigMedianS!)} vs ${mmss(r.baseMedianS!)}`} />}
                  <TipRow label="p-value" value={r.p < 0.001 ? '< 0.001' : r.p.toFixed(3)} />
                  <div className="mt-1 text-muted">{r.significant ? 'Significant after correcting for many comparisons.' : 'Not a significant difference (yet).'}</div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="flex justify-between px-1 text-[10px] text-muted sm:pl-[calc(12rem+1rem)] sm:pr-[calc(6rem+1rem)]" aria-hidden>
        <span>0%</span><span>50%</span><span>100%</span>
      </div>
    </div>
  );
}
