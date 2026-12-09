'use client';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';

/**
 * Chart colours per theme. Series, diverging and attribute colours come from the dataviz reference palette
 * and are validated with validate_palette.js against each theme's panel surface (dark #161b22, light #f8f9fa):
 * attributes pass all-pairs in both (red↔green CVD ΔE 7.2 dark / 8.3 light, so each attribute also has
 * its own marker shape).
 */
const DARK = {
  surface: '#161b22',
  grid: '#2a313c',
  axis: '#8b95a3',
  text: '#e6e9ee',
  series: '#338ced', // categorical slot 1 (blue)
  reference: '#5b6573',
  divNeg: '#eb6263', // diverging pole: red
  divMid: '#383838', // diverging midpoint: neutral gray
  divPos: '#338ced', // diverging pole: blue
  attrs: { str: '#f0605a', agi: '#2d9d4a', int: '#338ced', all: '#7a4bd8' },
};
const LIGHT: typeof DARK = {
  surface: '#f8f9fa',
  grid: '#dde1e6',
  axis: '#57616b',
  text: '#1b1f24',
  series: '#257de0',
  reference: '#9aa3ad',
  divNeg: '#ec4647',
  divMid: '#efefef',
  divPos: '#257de0',
  attrs: { str: '#ec4647', agi: '#008a17', int: '#257de0', all: '#6d28a8' },
};
export type ChartColors = typeof DARK;

/** The theme in effect: the user's choice (html[data-theme]) or the system's. */
function resolvedTheme(): 'light' | 'dark' {
  const t = document.documentElement.dataset.theme;
  if (t === 'light' || t === 'dark') return t;
  return matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}
function subscribeTheme(cb: () => void) {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const mq = matchMedia('(prefers-color-scheme: light)');
  mq.addEventListener('change', cb);
  return () => { mo.disconnect(); mq.removeEventListener('change', cb); };
}
/** Chart colours for the current theme (dark during server rendering); re-renders when the theme changes. */
export function useChartColors(): ChartColors {
  return useSyncExternalStore(subscribeTheme, resolvedTheme, () => 'dark') === 'light' ? LIGHT : DARK;
}

/** Primary attributes (Dota convention; universal = dark purple); colours per theme in ChartColors.attrs. */
export const ATTRS = [
  { key: 'str', label: 'Strength', shape: 'square' },
  { key: 'agi', label: 'Agility', shape: 'triangle' },
  { key: 'int', label: 'Intelligence', shape: 'circle' },
  { key: 'all', label: 'Universal', shape: 'diamond' },
] as const;
export type AttrKey = (typeof ATTRS)[number]['key'];
export const attrOf = (key: string) => ATTRS.find((a) => a.key === key) ?? ATTRS[3];

/** A data marker of radius r: filled (with a surface ring) or hollow. */
export function Marker({ shape, x, y, r, color, hollow = false, ring, ringWidth = 2 }: {
  shape: (typeof ATTRS)[number]['shape']; x: number; y: number; r: number; color: string; hollow?: boolean; ring?: string; ringWidth?: number;
}) {
  const surface = useChartColors().surface;
  const paint = hollow
    ? { fill: 'none', stroke: color, strokeWidth: 1.5 }
    : { fill: color, stroke: ring ?? surface, strokeWidth: ringWidth, paintOrder: 'stroke' as const };
  const rr = hollow ? r - 0.75 : r;
  if (shape === 'circle') return <circle cx={x} cy={y} r={rr} {...paint} />;
  if (shape === 'square') { const s = rr * 0.9; return <rect x={x - s} y={y - s} width={2 * s} height={2 * s} rx={1.5} {...paint} />; }
  const pts = shape === 'triangle'
    ? [[x, y - rr * 1.2], [x + rr * 1.1, y + rr * 0.8], [x - rr * 1.1, y + rr * 0.8]]
    : [[x, y - rr * 1.25], [x + rr * 1.25, y], [x, y + rr * 1.25], [x - rr * 1.25, y]];
  return <polygon points={pts.map((p) => p.join(',')).join(' ')} strokeLinejoin="round" {...paint} />;
}

/** Width of a container element, kept in sync with ResizeObserver. */
export function useWidth<T extends HTMLElement>(initial = 640) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e && setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    setWidth(Math.round(el.getBoundingClientRect().width));
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** "Nice" tick values covering [min, max] with roughly `count` steps. */
export function niceTicks(min: number, max: number, count = 5): number[] {
  if (!(max > min)) return [min];
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + 1e-9; v += step) out.push(Number(v.toPrecision(12)));
  return out;
}

/** Expand [min, max] outward to tick boundaries. */
export function niceDomain(min: number, max: number, count = 5): [number, number] {
  if (!(max > min)) return [min - 0.01, max + 0.01];
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  return [Math.floor(min / step) * step, Math.ceil(max / step) * step];
}

export const linear = (d0: number, d1: number, r0: number, r1: number) => (v: number) =>
  d1 === d0 ? (r0 + r1) / 2 : r0 + ((v - d0) / (d1 - d0)) * (r1 - r0);

/** False during server render and hydration, true after mount (for browser-only measurements). */
export function useMounted() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted;
}

let measureCtx: CanvasRenderingContext2D | null | undefined;
/** Rendered width of a label in the page font (falls back to an estimate during SSR). */
export function textWidth(text: string, size = 11, weight = 400, family?: string): number {
  if (typeof document === 'undefined') return text.length * size * 0.58;
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * size * 0.58;
  measureCtx.font = `${weight} ${size}px ${family ?? getComputedStyle(document.body).fontFamily}`;
  return measureCtx.measureText(text).width;
}

export const pctTick = (v: number, step: number) => `${(v * 100).toFixed(step < 0.01 ? 1 : 0)}%`;

/** Floating tooltip positioned inside a `relative` chart container; flips to stay inside it. */
/** Hover card next to (x, y); opens to the right unless near the right edge, or on the given side. */
export function Tooltip({ x, y, width, side, children }: { x: number; y: number; width: number; side?: 'left' | 'right'; children: ReactNode }) {
  const onLeft = side ? side === 'left' : x > width - 220;
  const left = onLeft ? undefined : x + 14;
  const right = onLeft ? width - x + 14 : undefined;
  return (
    <div role="status" className="pointer-events-none absolute z-10 min-w-40 max-w-64 rounded-md border border-line bg-panel-2 px-3 py-2 text-xs text-text shadow-lg"
      style={{ left, right, top: Math.max(0, y - 12) }}>
      {children}
    </div>
  );
}

export function TipRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-muted">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

/* ── Colour interpolation in OKLab (perceptually even steps for the diverging scale) ── */

type Lab = [number, number, number];
const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLin = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

function hexToOklab(hex: string): Lab {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => toLin(v / 255)) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToHex([L, a, b]: Lab): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((c) => Math.round(Math.min(1, Math.max(0, fromLin(c))) * 255));
  return `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/** Diverging colour for t in [−1, 1]: red ← gray → blue. */
export function divergingScale(neg: string, mid: string, pos: string) {
  const [N, M, P] = [hexToOklab(neg), hexToOklab(mid), hexToOklab(pos)];
  const cache = new Map<number, string>();
  return (t: number) => {
    const k = Math.round(Math.max(-1, Math.min(1, t)) * 50); // 101 discrete steps
    let hex = cache.get(k);
    if (!hex) {
      const u = Math.abs(k) / 50;
      const end = k < 0 ? N : P;
      hex = oklabToHex([M[0] + (end[0] - M[0]) * u, M[1] + (end[1] - M[1]) * u, M[2] + (end[2] - M[2]) * u]);
      cache.set(k, hex);
    }
    return hex;
  };
}
