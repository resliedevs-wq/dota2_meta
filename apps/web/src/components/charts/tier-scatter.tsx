'use client';
/* eslint-disable @next/next/no-img-element */
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { C, linear, niceDomain, niceTicks, pctTick, textWidth, TipRow, Tooltip, useMounted, useWidth } from './core';

export interface TierPoint {
  heroId: number; slug: string; name: string; img: string | undefined;
  games: number; wins: number; winRate: number; pickRate: number; lowSample: boolean;
}

const M = { top: 28, right: 20, bottom: 40, left: 48 };
const R = 5; // 10px markers
const HIT = 24; // hover radius in px
const LABEL_SIZE = 10.5;

/** Win rate × pick rate scatter: one dot per hero, each named where its label fits. */
export function TierScatter({ points, query, pickLabel }: { points: TierPoint[]; query: string; pickLabel: string }) {
  const router = useRouter();
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hideFew, setHideFew] = useState(() => points.filter((p) => !p.lowSample).length >= 10);
  const [hover, setHover] = useState<TierPoint | null>(null);
  const mounted = useMounted();

  const shown = useMemo(() => points.filter((p) => !hideFew || !p.lowSample), [points, hideFew]);
  // Tall enough that most dots have room for a name label.
  const height = width < 520 ? 560 : 860;
  const iw = Math.max(10, width - M.left - M.right);
  const ih = height - M.top - M.bottom;

  const [x0, x1] = niceDomain(0, Math.max(0.01, ...shown.map((p) => p.pickRate)));
  const wrs = shown.map((p) => p.winRate);
  const [y0, y1] = niceDomain(Math.min(0.45, ...wrs), Math.max(0.55, ...wrs), 6);
  const sx = linear(x0, x1, 0, iw);
  const sy = linear(y0, y1, ih, 0);
  const xTicks = niceTicks(x0, x1, width < 520 ? 4 : 6);
  const yTicks = niceTicks(y0, y1, 6);
  const xStep = (xTicks[1] ?? 1) - (xTicks[0] ?? 0);
  const yStep = (yTicks[1] ?? 1) - (yTicks[0] ?? 0);

  // Every dot gets a name label where one fits. Heroes with more games are placed first, so when labels
  // would collide (or cover another dot) it is the less-played hero's label that is dropped.
  const labels = useMemo(() => {
    if (!mounted) return []; // labels are measured in the browser
    const placed: { x: number; y: number; w: number; h: number; p: TierPoint | null; anchor: 'start' | 'end' }[] = [];
    // Keep clear of the "50% win rate" reference label.
    if (y0 < 0.5 && y1 > 0.5) placed.push({ x: iw - 84, y: sy(0.5) - 17, w: 84, h: 14, p: null, anchor: 'start' });
    const dots = shown.map((p) => ({ x: sx(p.pickRate), y: sy(p.winRate) }));
    const overlaps = (b: { x: number; y: number; w: number; h: number }) =>
      b.x < 0 || b.x + b.w > iw || b.y < -M.top + 18 || b.y + b.h > ih ||
      placed.some((o) => b.x < o.x + o.w && b.x + b.w > o.x && b.y < o.y + o.h && b.y + b.h > o.y) ||
      dots.some((d) => d.x > b.x - R && d.x < b.x + b.w + R && d.y > b.y - R && d.y < b.y + b.h + R);
    const h = LABEL_SIZE + 3;
    for (const p of shown.toSorted((a, b) => b.games - a.games)) {
      const cx = sx(p.pickRate);
      const cy = sy(p.winRate);
      const w = textWidth(p.name, LABEL_SIZE) + 2;
      const g = R + 2;
      const candidates = [
        { x: cx + g, y: cy - h / 2, anchor: 'start' as const },
        { x: cx - g - w, y: cy - h / 2, anchor: 'end' as const },
        { x: cx - w / 2, y: cy - g - h, anchor: 'start' as const },
        { x: cx - w / 2, y: cy + g, anchor: 'start' as const },
        { x: cx + g - 2, y: cy - g - h + 3, anchor: 'start' as const },
        { x: cx + g - 2, y: cy + g - 3, anchor: 'start' as const },
        { x: cx - g + 2 - w, y: cy - g - h + 3, anchor: 'end' as const },
        { x: cx - g + 2 - w, y: cy + g - 3, anchor: 'end' as const },
      ];
      const spot = candidates.find((c) => !overlaps({ x: c.x, y: c.y, w, h }));
      if (spot) placed.push({ ...spot, w, h, p });
    }
    return placed.filter((l): l is typeof l & { p: TierPoint } => l.p !== null);
  }, [mounted, shown, sx, sy, iw, ih, y0, y1]);
  const hiddenLabels = mounted ? shown.length - labels.length : 0;

  function onMove(e: React.PointerEvent<SVGRectElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - box.left;
    const my = e.clientY - box.top;
    let best: TierPoint | null = null;
    let bestD = HIT * HIT;
    for (const p of shown) {
      const d = (sx(p.pickRate) - mx) ** 2 + (sy(p.winRate) - my) ** 2;
      if (d < bestD) { bestD = d; best = p; }
    }
    setHover(best);
  }

  const fewCount = points.filter((p) => p.lowSample).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5">
          <svg width="12" height="12" aria-hidden><circle cx="6" cy="6" r="5" fill={C.series} /></svg> Hero
        </span>
        <span className="inline-flex items-center gap-1.5">
          <svg width="12" height="12" aria-hidden><circle cx="6" cy="6" r="4.25" fill="none" stroke={C.series} strokeWidth="1.5" /></svg> Few games (wide uncertainty)
        </span>
        <label className="ml-auto inline-flex cursor-pointer items-center gap-2">
          <input type="checkbox" checked={hideFew} onChange={(e) => setHideFew(e.target.checked)} className="accent-accent" />
          Hide few games ({fewCount})
        </label>
        {hiddenLabels > 0 && <span className="w-full sm:w-auto">{hiddenLabels} crowded label{hiddenLabels === 1 ? '' : 's'} hidden (least-played first) · hover a dot for its name</span>}
      </div>
      <div ref={ref} className="relative w-full select-none">
        <svg width={width} height={height} role="img" aria-label={`Win rate against ${pickLabel.toLowerCase()} for ${shown.length} heroes`}>
          <g transform={`translate(${M.left},${M.top})`}>
            {yTicks.map((t) => (
              <g key={`y${t}`}>
                <line x1={0} x2={iw} y1={sy(t)} y2={sy(t)} stroke={C.grid} strokeWidth={1} shapeRendering="crispEdges" />
                <text x={-8} y={sy(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={C.axis}>{pctTick(t, yStep)}</text>
              </g>
            ))}
            {xTicks.map((t) => (
              <text key={`x${t}`} x={sx(t)} y={ih + 18} textAnchor="middle" fontSize={11} fill={C.axis}>{pctTick(t, xStep)}</text>
            ))}
            <line x1={0} x2={iw} y1={ih} y2={ih} stroke={C.axis} strokeWidth={1} shapeRendering="crispEdges" />
            {y0 < 0.5 && y1 > 0.5 && (
              <>
                <line x1={0} x2={iw} y1={sy(0.5)} y2={sy(0.5)} stroke={C.reference} strokeWidth={1.5} />
                <text x={iw} y={sy(0.5) - 5} textAnchor="end" fontSize={11} fill={C.axis}>50% win rate</text>
              </>
            )}
            <text x={iw / 2} y={ih + 34} textAnchor="middle" fontSize={11} fill={C.axis}>{pickLabel} →</text>
            <text x={-M.left + 2} y={-16} fontSize={11} fill={C.axis}>↑ Win rate</text>

            {shown.map((p) => (
              p.lowSample
                ? <circle key={p.heroId} cx={sx(p.pickRate)} cy={sy(p.winRate)} r={R - 0.75} fill="none" stroke={C.series} strokeWidth={1.5} opacity={0.75} />
                : <circle key={p.heroId} cx={sx(p.pickRate)} cy={sy(p.winRate)} r={R} fill={C.series} stroke={C.surface} strokeWidth={2} paintOrder="stroke" />
            ))}
            {labels.map((l) => (
              <text key={`l${l.p.heroId}`} x={l.anchor === 'end' ? l.x + l.w : l.x} y={l.y + l.h / 2} dy="0.32em" textAnchor={l.anchor}
                fontSize={LABEL_SIZE} fill={l.p.lowSample ? C.axis : C.text} stroke={C.surface} strokeWidth={3} paintOrder="stroke">{l.p.name}</text>
            ))}
            {hover && (
              <circle cx={sx(hover.pickRate)} cy={sy(hover.winRate)} r={R + 2} fill={C.series} stroke={C.text} strokeWidth={2} />
            )}
            <rect x={-R} y={-R} width={iw + 2 * R} height={ih + 2 * R} fill="transparent"
              style={{ cursor: hover ? 'pointer' : 'default' }}
              onPointerMove={onMove} onPointerLeave={() => setHover(null)}
              onClick={() => hover && router.push(`/heroes/${hover.slug}${query}`)} />
          </g>
        </svg>
        {hover && (
          <Tooltip x={M.left + sx(hover.pickRate)} y={M.top + sy(hover.winRate)} width={width}>
            <div className="mb-1.5 flex items-center gap-2 font-semibold">
              {hover.img && <img src={hover.img} alt="" className="h-5 w-9 rounded object-cover" />}
              {hover.name}
            </div>
            <TipRow label="Win rate" value={`${(hover.winRate * 100).toFixed(1)}%`} />
            <TipRow label={pickLabel} value={`${(hover.pickRate * 100).toFixed(1)}%`} />
            <TipRow label="Games" value={hover.games.toLocaleString('en')} />
            {hover.lowSample && <div className="mt-1 text-muted">Few games — treat with caution</div>}
            <div className="mt-1 text-muted">Click to open guide</div>
          </Tooltip>
        )}
      </div>
    </div>
  );
}
