import { syncState, type Db } from '@dm/db';
import { like } from 'drizzle-orm';
import { notify } from '../lib/notify.ts';
import { getState, setState } from '../lib/state.ts';

/** A loop that hasn't completed an iteration for this long is considered stuck. */
const LOOP_STALE_MS = 20 * 60_000;
/** Newest discovered match: OpenDota trails real time a little; alert when it is further behind than this. */
const FEED_LAG_MS = 3 * 3600_000;
const LOOPS = ['discover', 'stratz-screen', 'stratz-details'];

interface LoopHealth { lastOkAt?: string; lastError?: string; lastErrorAt?: string }

/** Problems found right now, keyed so an ongoing problem is reported once (and its recovery once). */
export function findProblems(loops: Map<string, LoopHealth>, newestStart: string | undefined, now = Date.now()): Map<string, string> {
  const out = new Map<string, string>();
  for (const name of LOOPS) {
    const h = loops.get(name);
    const ok = h?.lastOkAt ? Date.parse(h.lastOkAt) : 0;
    if (now - ok > LOOP_STALE_MS) {
      const err = h?.lastError && h.lastErrorAt && Date.parse(h.lastErrorAt) > ok ? ` Last error: ${h.lastError.slice(0, 200)}` : '';
      out.set(`loop:${name}`, `Loop ${name} has not completed since ${h?.lastOkAt ?? 'never'}.${err}`);
    }
  }
  if (newestStart && now - Date.parse(newestStart) > FEED_LAG_MS) {
    out.set('feed-lag', `No new EU matches found for ${Math.round((now - Date.parse(newestStart)) / 3600_000)} h (OpenDota discovery).`);
  }
  return out;
}

/** Every 10 minutes: alert (log + Discord) when collection stalls, and again when it recovers. */
export async function watchdog(db: Db) {
  const rows = await db.select().from(syncState).where(like(syncState.key, 'loop:%'));
  const loops = new Map(rows.map((r) => [r.key.slice('loop:'.length), r.value as LoopHealth]));
  const discover = await getState<{ newestStart?: string }>(db, 'discover');
  const problems = findProblems(loops, discover?.newestStart);

  const prev = new Set((await getState<{ open: string[] }>(db, 'watchdog'))?.open ?? []);
  for (const [key, text] of problems) if (!prev.has(key)) await notify('watchdog', `⚠️ ${text}`);
  for (const key of prev) if (!problems.has(key)) await notify('watchdog', `✅ Recovered: ${key}`);
  await setState(db, 'watchdog', { open: [...problems.keys()], messages: [...problems.values()], checkedAt: new Date().toISOString() });
  return { problems: [...problems.values()] };
}
