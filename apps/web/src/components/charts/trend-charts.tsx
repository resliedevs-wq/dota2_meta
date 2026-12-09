'use client';
import { useMemo, useState } from 'react';
import { linear, niceDomain, niceTicks, pctTick, TipRow, Tooltip, useChartColors, useWidth } from './core';

export interface TrendDay { day: string; games: number; wins: number; matches: number }
export interface PatchMark { version: string; day: string }

const WINDOW = 3; // trailing days per point
const M = { top: 22, right: 14, bottom: 26, left: 44 };
const H = 200;
const DAY = 86_400_000;

const toTime = (d: string) => Date.parse(`${d}T00:00:00Z`);
const fmtDay = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

interface Point { t: number; games: number; wins: number; matches: number; wr: number | null; pr: number | null }

/** Daily rows → one point per calendar day, each a trailing WINDOW-day sum (null where no data). */
function rolling(days: TrendDay[]): Point[] {
  if (!days.length) return [];
  const byT = new Map(days.map((d) => [toTime(d.day), d]));
  const ts = [...byT.keys()];
  const first = Math.min(...ts);
  const last = Math.max(...ts);
  const out: Point[] = [];
  for (let t = first; t <= last; t += DAY) {
    let games = 0, wins = 0, matches = 0;
    for (let k = 0; k < WINDOW; k++) {
      const d = byT.get(t - k * DAY);
      if (d) { games += d.games; wins += d.wins; matches += d.matches; }
    }
    out.push({ t, games, wins, matches, wr: games ? wins / games : null, pr: matches ? games / matches : null });
  }
  return out;
}

/** Win-rate and pick-rate trends as two aligned charts with a shared crosshair and patch markers. */
export function TrendCharts({ days, patches, pickLabel }: { days: TrendDay[]; patches: PatchMark[]; pickLabel: string }) {
  const points = useMemo(() => rolling(days), [days]);
  const [hoverT, setHoverT] = useState<number | null>(null);
  if (!points.length) return <p className="text-sm text-muted">No games yet.</p>;

  const tMin = points[0]!.t;
  const tMax = points.at(-1)!.t;
  // Pad a short range so a single day still sits mid-chart.
  const domain: [number, number] = tMax - tMin < 6 * DAY ? [tMin - 3 * DAY, tMax + 3 * DAY] : [tMin, tMax];

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <TrendChart title="Win rate" points={points} value={(p) => p.wr} domain={domain} patches={patches}
        hoverT={hoverT} setHoverT={setHoverT} reference={0.5} minRange={0.1} />
      <TrendChart title={pickLabel} points={points} value={(p) => p.pr} domain={domain} patches={patches}
        hoverT={hoverT} setHoverT={setHoverT} zeroBased minRange={0.02} />
    </div>
  );
}

function TrendChart({ title, points, value, domain, patches, hoverT, setHoverT, reference, zeroBased, minRange }: {
  title: string; points: Point[]; value: (p: Point) => number | null; domain: [number, number]; patches: PatchMark[];
  hoverT: number | null; setHoverT: (t: number | null) => void; reference?: number; zeroBased?: boolean; minRange: number;
}) {
  const C = useChartColors();
  const [ref, width] = useWidth<HTMLDivElement>(480);
  const iw = Math.max(10, width - M.left - M.right);
  const ih = H - M.top - M.bottom;
  const vals = points.map(value).filter((v): v is number => v != null);
  let lo = zeroBased ? 0 : Math.min(...vals, reference ?? Infinity);
  let hi = Math.max(...vals, reference ?? -Infinity);
  if (hi - lo < minRange) {
    const mid = zeroBased ? minRange / 2 : (hi + lo) / 2;
    lo = zeroBased ? 0 : mid - minRange / 2;
    hi = mid + minRange / 2;
  }
  const [y0, y1] = niceDomain(Math.max(0, lo), Math.min(1, hi), 4);
  const sx = linear(domain[0], domain[1], 0, iw);
  const sy = linear(y0, y1, ih, 0);
  const yTicks = niceTicks(y0, y1, 4);
  const yStep = (yTicks[1] ?? 1) - (yTicks[0] ?? 0);
  const xTicks = niceTicks(domain[0] / DAY, domain[1] / DAY, width < 420 ? 3 : 5).map((d) => Math.round(d) * DAY);

  // Line segments, broken at days without data.
  const segments: string[] = [];
  let cur = '';
  for (const p of points) {
    const v = value(p);
    if (v == null) { if (cur) segments.push(cur); cur = ''; continue; }
    cur += `${cur ? 'L' : 'M'}${sx(p.t).toFixed(1)},${sy(v).toFixed(1)}`;
  }
  if (cur) segments.push(cur);
  const showMarkers = points.length <= 14;
  const hovered = hoverT == null ? null : points.find((p) => p.t === hoverT) ?? null;
  const hv = hovered ? value(hovered) : null;
  const marks = patches.map((p) => ({ ...p, t: toTime(p.day) })).filter((p) => p.t >= domain[0] && p.t <= domain[1]);

  function onMove(e: React.PointerEvent<SVGRectElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const t = domain[0] + ((e.clientX - box.left) / iw) * (domain[1] - domain[0]);
    let best: Point | null = null;
    for (const p of points) if (!best || Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
    setHoverT(best && Math.abs(best.t - t) <= Math.max(DAY, (domain[1] - domain[0]) / 20) ? best.t : null);
  }

  return (
    <figure className="min-w-0 rounded-lg border border-line bg-panel p-3">
      <figcaption className="mb-1 text-sm font-semibold">{title} <span className="font-normal text-muted">· {WINDOW}-day rolling</span></figcaption>
      <div ref={ref} className="relative w-full select-none">
        <svg width={width} height={H} role="img" aria-label={`${title} by day`}>
          <g transform={`translate(${M.left},${M.top})`}>
            {yTicks.map((t) => (
              <g key={t}>
                <line x1={0} x2={iw} y1={sy(t)} y2={sy(t)} stroke={C.grid} strokeWidth={1} shapeRendering="crispEdges" />
                <text x={-8} y={sy(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={C.axis}>{pctTick(t, yStep)}</text>
              </g>
            ))}
            {xTicks.filter((t) => t >= domain[0] && t <= domain[1]).map((t) => (
              <text key={t} x={sx(t)} y={ih + 18} textAnchor="middle" fontSize={11} fill={C.axis}>{fmtDay(t)}</text>
            ))}
            <line x1={0} x2={iw} y1={ih} y2={ih} stroke={C.axis} strokeWidth={1} shapeRendering="crispEdges" />
            {reference != null && reference > y0 && reference < y1 && (
              <line x1={0} x2={iw} y1={sy(reference)} y2={sy(reference)} stroke={C.reference} strokeWidth={1.5} />
            )}
            {marks.map((m) => (
              <g key={m.version}>
                <line x1={sx(m.t)} x2={sx(m.t)} y1={-6} y2={ih} stroke={C.reference} strokeWidth={1} />
                <text x={sx(m.t) + 3} y={-10} fontSize={10} fill={C.axis}>{m.version}</text>
              </g>
            ))}
            {segments.map((d, i) => (
              <path key={i} d={d} fill="none" stroke={C.series} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            ))}
            {showMarkers && points.map((p) => {
              const v = value(p);
              return v == null ? null : <circle key={p.t} cx={sx(p.t)} cy={sy(v)} r={4} fill={C.series} stroke={C.surface} strokeWidth={2} paintOrder="stroke" />;
            })}
            {hovered && (
              <>
                <line x1={sx(hovered.t)} x2={sx(hovered.t)} y1={0} y2={ih} stroke={C.axis} strokeWidth={1} />
                {hv != null && <circle cx={sx(hovered.t)} cy={sy(hv)} r={5} fill={C.series} stroke={C.text} strokeWidth={2} />}
              </>
            )}
            <rect x={0} y={0} width={iw} height={ih} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHoverT(null)} />
          </g>
        </svg>
        {hovered && (
          <Tooltip x={M.left + sx(hovered.t)} y={M.top + (hv != null ? sy(hv) : 0)} width={width}>
            <div className="mb-1 font-semibold">{fmtDay(Math.max(points[0]!.t, hovered.t - (WINDOW - 1) * DAY))} – {fmtDay(hovered.t)}</div>
            <TipRow label={title} value={hv == null ? '—' : `${(hv * 100).toFixed(1)}%`} />
            <TipRow label="Games" value={hovered.games.toLocaleString('en')} />
          </Tooltip>
        )}
      </div>
    </figure>
  );
}
