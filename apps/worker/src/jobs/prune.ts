import { discoveredMatches, matches, patches, players, type Db } from '@dm/db';
import { and, desc, isNotNull, lt, sql } from 'drizzle-orm';

/** Raw match rows are kept for this many gameplay patches (the current one and the one before). */
const KEEP_PATCHES = Number(process.env.RAW_KEEP_PATCHES) || 2;
/** Account ids are only needed for rank classification; forget players not seen for this long. */
const PLAYER_KEEP_DAYS = 90;
const BATCH = 5000;

/**
 * Daily retention. Per-match rows (players, items, skill builds, bans) of older gameplay patches are
 * deleted; their aggregates and guides stay (the aggregate job never rebuilds a patch without matches).
 */
export async function prune(db: Db) {
  const majors = await db.select({ v: patches.majorVersion, first: sql<Date>`min(${patches.releasedAt})` })
    .from(patches).groupBy(patches.majorVersion).orderBy(desc(sql`min(${patches.releasedAt})`)).limit(KEEP_PATCHES);
  const keep = majors.map((m) => m.v);
  if (keep.length < KEEP_PATCHES) return { keep, matchesDeleted: 0, playersDeleted: 0 }; // patch list not synced yet

  let matchesDeleted = 0;
  for (;;) {
    // Batches keep transactions short; match_players and picks/bans go with them (on delete cascade).
    const res = await db.execute(sql`
      delete from ${matches} where id in (
        select m.id from ${matches} m join ${patches} p on p.id = m.patch_id
        where not (p.major_version = any(${`{${keep.join(',')}}`}::text[]))
        limit ${BATCH})`);
    const n = Number((res as unknown as { count?: number }).count ?? 0);
    matchesDeleted += n;
    if (n < BATCH) break;
  }

  const cutoff = new Date(Date.now() - PLAYER_KEEP_DAYS * 86_400_000);
  const gone = await db.delete(players).where(and(isNotNull(players.lastSeenAt), lt(players.lastSeenAt, cutoff))).returning({ id: players.accountId });

  // Discovery memory only needs to outlive the backfill window.
  const seen = await db.delete(discoveredMatches).where(lt(discoveredMatches.discoveredAt, new Date(Date.now() - 30 * 86_400_000))).returning({ id: discoveredMatches.id });

  const result = { keep, matchesDeleted, playersDeleted: gone.length, discoveredForgotten: seen.length };
  console.log('[prune]', JSON.stringify(result));
  return result;
}
