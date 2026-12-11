import { RANK_GROUPS, SHOWN_RANK_GROUPS, type RankGroup } from '@dm/shared';

export const POSITIONS = [
  { id: 0, short: 'All', label: 'All positions' },
  { id: 1, short: 'Carry', label: 'Carry' },
  { id: 2, short: 'Mid', label: 'Mid' },
  { id: 3, short: 'Offlane', label: 'Offlane' },
  { id: 4, short: 'Soft sup.', label: 'Soft support' },
  { id: 5, short: 'Hard sup.', label: 'Hard support' },
] as const;

export const positionLabel = (p: number) => POSITIONS.find((x) => x.id === p)?.label ?? 'Unknown role';

export function parseGroup(v: string | string[] | undefined): RankGroup {
  return SHOWN_RANK_GROUPS.some((g) => g.id === v) ? (v as RankGroup) : 'divine_plus';
}
export function parsePosition(v: string | string[] | undefined): number {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 5 ? n : 0;
}
export const groupLabel = (g: RankGroup) => RANK_GROUPS.find((x) => x.id === g)?.label ?? g;

export const pct = (x: number | null | undefined, digits = 1) => (x == null || !Number.isFinite(x) ? '—' : `${(x * 100).toFixed(digits)}%`);
export function signedPct(x: number, digits = 1) {
  const v = Math.abs(x * 100).toFixed(digits);
  if (Number(v) === 0) return `±${v}%`;
  return `${x > 0 ? '+' : '−'}${v}%`;
}
export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.abs(s) % 60).padStart(2, '0')}`;

/** Text colour for a win rate: red below 48%, green above 52%. */
export function wrClass(wr: number) {
  if (wr >= 0.52) return 'text-buff';
  if (wr <= 0.48) return 'text-nerf';
  return 'text-text';
}
