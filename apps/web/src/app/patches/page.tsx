import { patchChanges, patches } from '@dm/db';
import { desc, eq, sql } from 'drizzle-orm';
import Link from 'next/link';
import { db } from '@/lib/db';
import { fmtDate } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Patches' };

export default async function PatchesPage() {
  const rows = await db
    .select({
      version: patches.version,
      releasedAt: patches.releasedAt,
      heroes: sql<number>`count(distinct ${patchChanges.heroId})::int`,
      lines: sql<number>`count(${patchChanges.id})::int`,
      buffs: sql<number>`count(*) filter (where ${patchChanges.direction} = 'buff')::int`,
      nerfs: sql<number>`count(*) filter (where ${patchChanges.direction} = 'nerf')::int`,
    })
    .from(patches)
    .leftJoin(patchChanges, eq(patchChanges.patchId, patches.id))
    .groupBy(patches.id)
    .orderBy(desc(patches.releasedAt));

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Patches</h1>
      <div className="overflow-x-auto rounded-lg border border-line">
        <table className="w-full text-sm">
          <thead className="bg-panel-2 text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-3 py-2">Version</th>
              <th className="px-3 py-2">Released</th>
              <th className="px-3 py-2 text-right">Heroes changed</th>
              <th className="px-3 py-2 text-right">Changes</th>
              <th className="px-3 py-2 text-right">Buffs / nerfs*</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.version} className="border-t border-line bg-panel hover:bg-panel-2">
                <td className="px-3 py-2 font-medium"><Link href={`/patches/${r.version}`} className="hover:text-accent">{r.version}</Link></td>
                <td className="px-3 py-2 text-muted">{fmtDate(r.releasedAt)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{r.heroes}</td>
                <td className="px-3 py-2 text-right tabular-nums">{r.lines}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  <span className="text-buff">{r.buffs}</span> / <span className="text-nerf">{r.nerfs}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">* Buff/nerf is guessed automatically from the wording of each line; unclear lines aren&apos;t counted.</p>
    </div>
  );
}
