import Link from 'next/link';
import { SHOWN_RANK_GROUPS, type RankGroup } from '@dm/shared';
import { POSITIONS } from '@/lib/labels';

/** Segmented link controls that keep the other query parameters. */
export function Segmented({ options, active, href }: { options: { key: string; label: string }[]; active: string; href: (key: string) => string }) {
  return (
    <div className="inline-flex overflow-hidden rounded-md border border-line text-sm">
      {options.map((o) => (
        <Link key={o.key} href={href(o.key)} scroll={false}
          className={`px-3 py-1.5 ${o.key === active ? 'bg-accent text-white' : 'bg-panel text-muted hover:text-text'} border-l border-line first:border-l-0`}>
          {o.label}
        </Link>
      ))}
    </div>
  );
}

/**
 * Group and position controls. With mergeSupports, positions 4 and 5 are one "Support" option (pos=4).
 */
export function Filters({ base, grp, position, positions = POSITIONS.map((p) => p.id), mergeSupports = false }: {
  base: string; grp: RankGroup; position: number; positions?: number[]; mergeSupports?: boolean;
}) {
  const href = (g: string, p: number) => `${base}?grp=${g}${p ? `&pos=${p}` : ''}`;
  return (
    <div className="flex flex-wrap gap-3">
      {SHOWN_RANK_GROUPS.length > 1 && (
        <Segmented options={SHOWN_RANK_GROUPS.map((g) => ({ key: g.id, label: g.label }))} active={grp} href={(g) => href(g, position)} />
      )}
      <Segmented
        options={POSITIONS.filter((p) => positions.includes(p.id) && !(mergeSupports && p.id === 5))
          .map((p) => ({ key: String(p.id), label: p.id === 0 ? 'All' : mergeSupports && p.id === 4 ? 'Support' : p.label }))}
        active={String(position)} href={(p) => href(grp, Number(p))} />
    </div>
  );
}
