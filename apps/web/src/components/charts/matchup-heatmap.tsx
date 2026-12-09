'use client';
/* eslint-disable @next/next/no-img-element */
import { expectedPairWinRate, pairAdvantage } from '@dm/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { C, divergingScale, TipRow, Tooltip, useWidth } from './core';

export interface MatrixHero { id: number; name: string; slug: string; img: string | undefined; winRate: number }

/** Advantage (percentage points) at which the colour reaches its pole. */
const SATURATE = 0.08;
const LABEL_W = 116;
const HEADER_H = 104;
const MIN_CELL = 9;

/**
 * Hero × hero heatmap. Rows are "this hero", columns "against / with that hero". A cell shows how
 * much better the row hero does than expected from both heroes' overall win rates (shrunk toward
 * zero when the pair has few games). Empty cells = no games together.
 */
export function MatchupHeatmap({ heroes, games, wins, relation, query }: {
  heroes: MatrixHero[]; games: number[]; wins: number[]; relation: 'ally' | 'enemy'; query: string;
}) {
  const router = useRouter();
  const [wrapRef, width] = useWidth<HTMLDivElement>(1000);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState<{ r: number; c: number } | null>(null);
  const [find, setFind] = useState('');
  const n = heroes.length;
  const color = useMemo(() => divergingScale(), []);

  const adv = useMemo(() => {
    const out = new Float32Array(n * n).fill(Number.NaN);
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const g = games[r * n + c] ?? 0;
        if (!g || r === c) continue;
        const expected = expectedPairWinRate(heroes[r]!.winRate, heroes[c]!.winRate, relation);
        out[r * n + c] = pairAdvantage(wins[r * n + c] ?? 0, g, expected);
      }
    }
    return out;
  }, [heroes, games, wins, relation, n]);

  const cell = Math.max(MIN_CELL, Math.floor((width - LABEL_W - 8) / Math.max(1, n)));
  const font = Math.min(11, cell);
  const cw = LABEL_W + n * cell + 8;
  const ch = HEADER_H + n * cell + 4;
  const findIdx = useMemo(() => {
    const f = find.trim().toLowerCase();
    return f ? heroes.findIndex((h) => h.name.toLowerCase().startsWith(f)) : -1;
  }, [find, heroes]);
  const focus = hover ?? (findIdx >= 0 ? { r: findIdx, c: -1 } : null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = cw * dpr;
    canvas.height = ch * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    const gap = cell >= 12 ? 2 : 1;

    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const a = adv[r * n + c]!;
        if (Number.isNaN(a)) continue;
        ctx.fillStyle = color(a / SATURATE);
        ctx.fillRect(LABEL_W + c * cell, HEADER_H + r * cell, cell - gap, cell - gap);
      }
    }

    ctx.font = `${font}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    for (let i = 0; i < n; i++) {
      const strong = focus && (focus.r === i || focus.c === i);
      ctx.fillStyle = strong ? C.text : C.axis;
      ctx.textAlign = 'right';
      ctx.fillText(heroes[i]!.name, LABEL_W - 6, HEADER_H + i * cell + (cell - 1) / 2, LABEL_W - 8);
      ctx.save();
      ctx.translate(LABEL_W + i * cell + (cell - 1) / 2, HEADER_H - 6);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'left';
      ctx.fillText(heroes[i]!.name, 0, 0, HEADER_H - 8);
      ctx.restore();
    }

    if (focus) {
      ctx.strokeStyle = C.axis;
      ctx.lineWidth = 1;
      ctx.strokeRect(LABEL_W - 0.5, HEADER_H + focus.r * cell - 0.5, n * cell, cell);
      if (focus.c >= 0) {
        ctx.strokeRect(LABEL_W + focus.c * cell - 0.5, HEADER_H - 0.5, cell, n * cell);
        ctx.strokeStyle = C.text;
        ctx.lineWidth = 2;
        ctx.strokeRect(LABEL_W + focus.c * cell - 1, HEADER_H + focus.r * cell - 1, cell + 1, cell + 1);
      }
    }
  }, [adv, n, cell, cw, ch, font, heroes, color, focus]);

  function cellAt(e: React.MouseEvent<HTMLCanvasElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    const c = Math.floor((x - LABEL_W) / cell);
    const r = Math.floor((y - HEADER_H) / cell);
    if (x < LABEL_W && r >= 0 && r < n) return { r, c: -1 }; // row label
    if (r < 0 || r >= n || c < 0 || c >= n) return null;
    return { r, c };
  }

  const tip = hover && hover.c >= 0 ? (() => {
    const i = hover.r * n + hover.c;
    const g = games[i] ?? 0;
    const row = heroes[hover.r]!;
    const col = heroes[hover.c]!;
    const expected = expectedPairWinRate(row.winRate, col.winRate, relation);
    return { row, col, g, wr: g ? (wins[i] ?? 0) / g : null, expected, adv: adv[i]! };
  })() : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-muted">
        <DivergingLegend color={color} relation={relation} />
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block size-3 rounded-sm border border-line" /> No games
        </span>
        <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find hero…" aria-label="Highlight a hero's row"
          className="ml-auto w-40 rounded-md border border-line bg-panel px-2 py-1 text-sm text-text placeholder:text-muted" />
      </div>
      <div ref={wrapRef} className="relative w-full overflow-x-auto">
        <canvas ref={canvasRef} style={{ width: cw, height: ch, cursor: hover ? 'pointer' : 'default' }}
          role="img" aria-label={`${relation === 'enemy' ? 'Counter' : 'Synergy'} heatmap of ${n} heroes`}
          onPointerMove={(e) => setHover(cellAt(e))} onPointerLeave={() => setHover(null)}
          onClick={(e) => { const h = cellAt(e); if (h) router.push(`/heroes/${heroes[h.r]!.slug}${query}`); }} />
        {tip && (
          <Tooltip x={LABEL_W + hover!.c * cell + cell} y={HEADER_H + hover!.r * cell} width={Math.max(width, cw)}>
            <div className="mb-1.5 flex items-center gap-1.5 font-semibold">
              {tip.row.img && <img src={tip.row.img} alt="" className="h-5 w-9 rounded object-cover" />}
              <span>{tip.row.name}</span>
              <span className="font-normal text-muted">{relation === 'enemy' ? 'vs' : 'with'}</span>
              <span>{tip.col.name}</span>
            </div>
            {tip.g ? (
              <>
                <TipRow label="Win rate together" value={`${(tip.wr! * 100).toFixed(1)}%`} />
                <TipRow label="Expected" value={`${(tip.expected * 100).toFixed(1)}%`} />
                <TipRow label="Advantage" value={`${tip.adv >= 0 ? '+' : '−'}${Math.abs(tip.adv * 100).toFixed(1)}%`} />
                <TipRow label="Games" value={tip.g.toLocaleString('en')} />
              </>
            ) : <div className="text-muted">No games together yet</div>}
          </Tooltip>
        )}
      </div>
    </div>
  );
}

function DivergingLegend({ color, relation }: { color: (t: number) => string; relation: 'ally' | 'enemy' }) {
  const stops = Array.from({ length: 11 }, (_, i) => `${color(i / 5 - 1)} ${i * 10}%`).join(', ');
  const pp = Math.round(SATURATE * 100);
  return (
    <div className="flex items-center gap-2">
      <span>{relation === 'enemy' ? 'Row hero loses' : 'Bad together'}</span>
      <div className="w-40">
        <div className="h-2.5 rounded-sm" style={{ background: `linear-gradient(to right, ${stops})` }} />
        <div className="mt-0.5 flex justify-between text-[10px] tabular-nums">
          <span>−{pp}%</span><span>0</span><span>+{pp}%</span>
        </div>
      </div>
      <span>{relation === 'enemy' ? 'Row hero wins' : 'Good together'}</span>
    </div>
  );
}
