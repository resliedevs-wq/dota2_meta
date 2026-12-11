import { dailyIngestStats, matches, pendingMatches, players, syncState } from '@dm/db';
import { and, count, desc, gt, isNull, like, lte, sql } from 'drizzle-orm';
import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Status' };

interface LoopHealth { lastOkAt?: string; lastError?: string; lastErrorAt?: string; totals?: Record<string, number> }

const ago = (iso?: string | Date | null) => {
  if (!iso) return '—';
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 90) return `${s}s ago`;
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 172800) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
};

export default async function StatusPage() {
  const since24h = new Date(Date.now() - 86_400_000);
  const [states, pending, m24, backlog, playerStats, days] = await Promise.all([
    db.select().from(syncState),
    db.select({ total: count(), due: sql<number>`count(*) filter (where ${pendingMatches.nextScreenAt} <= now())::int` }).from(pendingMatches),
    db.select({
      divine: count(),
      immortal: sql<number>`count(*) filter (where ${matches.rankTier} >= 80)::int`,
      top1000: sql<number>`count(*) filter (where ${matches.top1000})::int`,
      parsed: sql<number>`count(*) filter (where ${matches.isParsed})::int`,
    }).from(matches).where(gt(matches.startTime, since24h)),
    db.select({ n: count() }).from(matches).where(and(isNull(matches.detailsFetchedAt), lte(matches.nextDetailsAt, new Date()))),
    db.select({
      tracked: count(),
      checked: sql<number>`count(*) filter (where ${players.rankCheckedAt} is not null)::int`,
      top1000: sql<number>`count(*) filter (where ${players.leaderboardRank} between 1 and 1000)::int`,
    }).from(players),
    db.select({
      day: dailyIngestStats.day,
      total: sql<number>`sum(${dailyIngestStats.n})::int`,
      divine: sql<number>`sum(${dailyIngestStats.n}) filter (where ${dailyIngestStats.bucket} in ('rank_7x', 'rank_80'))::int`,
      immortal: sql<number>`sum(${dailyIngestStats.n}) filter (where ${dailyIngestStats.bucket} = 'rank_80')::int`,
      unranked: sql<number>`sum(${dailyIngestStats.n}) filter (where ${dailyIngestStats.bucket} in ('no_rank', 'stratz_missing'))::int`,
    }).from(dailyIngestStats).where(like(dailyIngestStats.day, '20%')).groupBy(dailyIngestStats.day).orderBy(desc(dailyIngestStats.day)).limit(7),
  ]);

  const state = new Map(states.map((s) => [s.key, s.value as Record<string, unknown>]));
  const loops = states.filter((s) => s.key.startsWith('loop:')).map((s) => ({ name: s.key.slice(5), ...(s.value as LoopHealth) }));
  const discover = state.get('discover') as { newestStart?: string; lastRunAt?: string } | undefined;
  const backfill = state.get('backfill') as { fromVersion: string; from: number; upper: number; to: number; found: number; queued: number; done: boolean } | undefined;
  const backfillPct = backfill && backfill.to > backfill.from ? (backfill.to - backfill.upper) / (backfill.to - backfill.from) : 0;
  const od = state.get('opendota:usage') as { day?: string; used?: number } | undefined;
  const m = m24[0]!;
  const watch = state.get('watchdog') as { messages?: string[]; checkedAt?: string } | undefined;
  const today = new Date().toISOString().slice(0, 10);
  const odp = state.get('od-purchases') as { day?: string; calls?: number; paid?: number; parsed?: number; totalChecked?: number; totalParsed?: number; catchupLeft?: number } | undefined;
  const sources = state.get('item-source') as Record<string, Record<string, { source: string; odMatches: number }>> | undefined;
  const itemPatch = Object.keys(sources ?? {}).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))[0];
  const itemSrc = itemPatch ? sources![itemPatch]!['divine_plus'] : undefined;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Data collection status</h1>

      {watch?.messages?.length ? (
        <section role="alert" className="rounded-lg border border-nerf/60 bg-nerf/10 p-4 text-sm">
          <div className="font-semibold">⚠ Watchdog: collection problem</div>
          <ul className="mt-1 list-disc pl-5">{watch.messages.map((t) => <li key={t}>{t}</li>)}</ul>
          <div className="mt-1 text-xs text-muted">Checked {ago(watch.checkedAt)}</div>
        </section>
      ) : watch?.checkedAt ? (
        <p className="text-sm text-muted">✓ Watchdog: no problems (checked {ago(watch.checkedAt)})</p>
      ) : null}

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Newest match found" value={ago(discover?.newestStart)} hint={`Start of the newest EU match on OpenDota · checked ${ago(discover?.lastRunAt)}`} />
        <Tile label="Waiting for rank" value={pending[0]?.total ?? 0} hint={`${pending[0]?.due ?? 0} due now`} />
        <Tile label="Waiting for details" value={backlog[0]?.n ?? 0} hint="Divine+ matches due for STRATZ details" />
        <Tile label="OpenDota calls today" value={od?.day === new Date().toISOString().slice(0, 10) ? od.used ?? 0 : 0} hint="Leaderboard-rank lookups" />
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Stored matches, last 24 h</h2>
        <div className="grid gap-3 sm:grid-cols-4">
          <Tile label="Divine+" value={m.divine} />
          <Tile label="Immortal" value={m.immortal} />
          <Tile label="Top 1000 (≥5/10)" value={m.top1000} />
          <Tile label="With parsed details" value={m.divine ? `${Math.round((100 * m.parsed) / m.divine)}%` : '—'} />
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Item timings</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <Tile label={`Source, patch ${itemPatch ?? '—'}`} value={itemSrc ? (itemSrc.source === 'opendota' ? 'OpenDota' : 'STRATZ') : '—'}
            hint="Item timings and starting items switch to OpenDota purchase logs (complete: Bottle, new items) once a patch has 15,000 sampled matches" />
          <Tile label="OpenDota-parsed matches this patch" value={itemSrc?.odMatches ?? 0} hint={`${(odp?.totalParsed ?? 0).toLocaleString('en')} of ${(odp?.totalChecked ?? 0).toLocaleString('en')} looked up had a parse`} />
          <Tile label="Purchase-log lookups today" value={odp?.day === today ? odp.calls ?? 0 : 0} hint={`${odp?.day === today ? odp.parsed ?? 0 : 0} parsed · ${odp?.day === today ? odp.paid ?? 0 : 0} paid (rest free) · matches 2–12 days old${odp?.catchupLeft ? ` · catch-up: ${odp.catchupLeft.toLocaleString('en')} left` : ''}`} />
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Candidate matches ranked per day</h2>
        <p className="text-xs text-muted">EU ranked All Pick matches whose OpenDota average rank is Legend or higher (every Divine+ match qualifies), ranked by STRATZ.</p>
        <Table head={['Day (UTC)', 'Ranked', 'Divine+', 'Divine+ share', 'Immortal', 'No rank']}
          rows={days.map((d) => [d.day, d.total, d.divine ?? 0, d.total ? `${((100 * (d.divine ?? 0)) / d.total).toFixed(1)}%` : '—', d.immortal ?? 0, d.unranked ?? 0])} />
      </section>

      {backfill && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">History backfill (since {backfill.fromVersion})</h2>
          <div className="rounded-lg border border-line bg-panel p-4 text-sm">
            <div className="h-2 overflow-hidden rounded-full bg-panel-2" role="progressbar" aria-valuenow={Math.round(backfillPct * 100)} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-accent" style={{ width: `${Math.round(backfillPct * 100)}%` }} />
            </div>
            <p className="mt-2 text-muted">
              {backfill.done ? 'All history windows read' : `Read back to ${new Date(backfill.upper * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC (${Math.round(backfillPct * 100)}%)`}
              {' · '}{backfill.found.toLocaleString('en')} candidates found, {backfill.queued.toLocaleString('en')} new · ranked and fetched with spare STRATZ budget after live games
            </p>
          </div>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Loops</h2>
        <Table head={['Loop', 'Last success', 'Last error', 'Totals since start']}
          rows={loops.map((l) => [
            l.name,
            ago(l.lastOkAt),
            l.lastErrorAt && (!l.lastOkAt || l.lastErrorAt > l.lastOkAt) ? `${ago(l.lastErrorAt)}: ${l.lastError}` : '—',
            Object.entries(l.totals ?? {}).map(([k, v]) => `${k} ${v}`).join(' · '),
          ])} />
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Leaderboard tracking</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <Tile label="Immortal players tracked" value={playerStats[0]?.tracked ?? 0} />
          <Tile label="Rank looked up" value={playerStats[0]?.checked ?? 0} />
          <Tile label="In EU top 1000" value={playerStats[0]?.top1000 ?? 0} />
        </div>
      </section>
    </div>
  );
}

function Tile({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-lg border border-line bg-panel p-4">
      <div className="text-xs uppercase tracking-wide text-muted">{label}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums">{value}</div>
      {hint && <div className="mt-1 text-xs text-muted">{hint}</div>}
    </div>
  );
}

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line">
      <table className="w-full text-sm">
        <thead className="bg-panel-2 text-left text-xs uppercase tracking-wide text-muted">
          <tr>{head.map((h) => <th key={h} className="px-3 py-2">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.length ? rows.map((r, i) => (
            <tr key={i} className="border-t border-line bg-panel">{r.map((c, j) => <td key={j} className="px-3 py-2 tabular-nums">{c}</td>)}</tr>
          )) : <tr className="border-t border-line bg-panel"><td className="px-3 py-2 text-muted" colSpan={head.length}>No data yet</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
