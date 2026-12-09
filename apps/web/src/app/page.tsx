import { heroes, matches, patchChanges, patches } from '@dm/db';
import { RANK_GROUPS } from '@dm/shared';
import { count, desc, eq, sql } from 'drizzle-orm';
import Link from 'next/link';
import { db } from '@/lib/db';
import { daysSince, fmtDate } from '@/lib/format';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const [latest] = await db.select().from(patches).orderBy(desc(patches.releasedAt)).limit(1);
  const heroCount = (await db.select({ n: count() }).from(heroes))[0]?.n ?? 0;
  const matchCount = (await db.select({ n: count() }).from(matches))[0]?.n ?? 0;
  const changed = latest
    ? await db.select({ n: sql<number>`count(distinct ${patchChanges.heroId})::int` }).from(patchChanges).where(eq(patchChanges.patchId, latest.id))
    : [];

  return (
    <div className="space-y-6">
      {latest && (
        <section className="rounded-lg border border-line bg-panel p-5">
          <div className="text-xs uppercase tracking-wide text-muted">Current patch</div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <Link href={`/patches/${latest.version}`} className="text-3xl font-bold hover:text-accent">{latest.version}</Link>
            <span className="text-muted">
              released {fmtDate(latest.releasedAt)} · {daysSince(latest.releasedAt)} days ago · {changed[0]?.n ?? 0} heroes changed
            </span>
          </div>
        </section>
      )}

      <section className="grid gap-4 sm:grid-cols-3">
        <Stat label="Heroes tracked" value={heroCount} />
        <Stat label="EU matches stored" value={matchCount} hint="Match collection starts in Phase 2" />
        <Stat label="Rank groups" value={RANK_GROUPS.map((g) => g.label).join(' · ')} />
      </section>

      <p className="text-sm text-muted">
        Hero tier lists, guides and matchups appear here once match data is flowing (Phases 2–4).
      </p>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-lg border border-line bg-panel p-4">
      <div className="text-xs uppercase tracking-wide text-muted">{label}</div>
      <div className="mt-1 text-xl font-semibold">{value}</div>
      {hint && <div className="mt-1 text-xs text-muted">{hint}</div>}
    </div>
  );
}
