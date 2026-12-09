import { patchChanges, patches } from '@dm/db';
import { GUIDE_THRESHOLDS, wilsonLower } from '@dm/shared';
import { desc, eq, sql } from 'drizzle-orm';
import Link from 'next/link';
import { HeroImg } from '@/components/icons';
import { currentPatch, groupTotals, heroMap, heroStats } from '@/lib/data';
import { db } from '@/lib/db';
import { daysSince, fmtDate } from '@/lib/format';
import { pct, wrClass } from '@/lib/labels';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const [latest] = await db.select().from(patches).orderBy(desc(patches.releasedAt)).limit(1);
  const changed = latest
    ? await db.select({ n: sql<number>`count(distinct ${patchChanges.heroId})::int` }).from(patchChanges).where(eq(patchChanges.patchId, latest.id))
    : [];
  const patch = await currentPatch();
  const [stats, heroes, totals] = patch
    ? await Promise.all([heroStats(patch, 'divine_plus', 0), heroMap(), groupTotals(patch, 'divine_plus')])
    : [[], new Map(), null];
  const matches = totals?.matches ?? 0;
  const enough = stats.filter((s) => s.games >= GUIDE_THRESHOLDS.divine_plus.minGames);

  // Rank by the lower bound of the win rate, so a hero with few lucky games doesn't top the list.
  const best = enough.toSorted((a, b) => wilsonLower(b.wins, b.games) - wilsonLower(a.wins, a.games)).slice(0, 15);
  const picked = stats.toSorted((a, b) => b.allGames - a.allGames).slice(0, 15);
  const banned = stats.toSorted((a, b) => b.bans - a.bans).slice(0, 15);

  const list = (title: string, rows: typeof stats, value: (s: (typeof stats)[number]) => React.ReactNode) => (
    <div className="rounded-lg border border-line bg-panel p-4">
      <h2 className="mb-3 font-semibold">{title}</h2>
      {rows.length === 0 && <p className="text-sm text-muted">Not enough data yet</p>}
      <ol className="space-y-2">
        {rows.map((s, i) => {
          const h = heroes.get(s.heroId);
          return (
            <li key={s.heroId} className="flex items-center gap-2 text-sm">
              <span className="w-5 text-right text-xs tabular-nums text-muted">{i + 1}</span>
              <HeroImg hero={h} size="sm" />
              <Link href={`/heroes/${h?.slug}`} className="flex-1 truncate hover:text-accent">{h?.localizedName}</Link>
              <span className="tabular-nums">{value(s)}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );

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
          <p className="mt-2 text-sm text-muted">
            {matches.toLocaleString('en')} Divine+ EU matches analysed for {patch}.{' '}
            <Link href="/heroes" className="text-text underline hover:text-accent">All heroes →</Link>
          </p>
        </section>
      )}

      <section className="grid gap-3 md:grid-cols-3">
        {list('Highest win rate', best, (s) => <span className={wrClass(s.wins / s.games)}>{pct(s.wins / s.games)}</span>)}
        {list('Most picked', picked, (s) => pct(s.allGames / Math.max(1, matches)))}
        {list('Most banned', banned, (s) => pct(s.bans / Math.max(1, matches)))}
      </section>
      <p className="text-xs text-muted">Divine+ EU, current patch. “Highest win rate” only includes heroes with at least {GUIDE_THRESHOLDS.divine_plus.minGames} games and favours larger samples.</p>
    </div>
  );
}
