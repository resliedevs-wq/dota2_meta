import { bigNames, players, type Db } from '@dm/db';
import { lte } from 'drizzle-orm';
import type { OpenDotaClient } from '../clients/opendota.ts';

/** EU leaderboard players up to this rank count as big names too (shown only in totals, never by name). */
export const BIG_NAME_MAX_LEADERBOARD_RANK = 100;

interface ProPlayer { account_id: number; name: string | null; personaname: string | null; team_name: string | null; is_pro: boolean }

/** Daily: verified pros from OpenDota's pro directory plus the EU top of the leaderboard we know of. */
export async function syncBigNames(db: Db, opendota: OpenDotaClient) {
  const pros = (await opendota.get<ProPlayer[]>('/proPlayers')).filter((p) => p.is_pro && p.account_id);
  const top = await db.select({ accountId: players.accountId, rank: players.leaderboardRank }).from(players)
    .where(lte(players.leaderboardRank, BIG_NAME_MAX_LEADERBOARD_RANK));
  const rankOf = new Map(top.map((t) => [t.accountId, t.rank]));

  const rows = new Map<number, typeof bigNames.$inferInsert>();
  for (const p of pros) {
    rows.set(p.account_id, { accountId: p.account_id, name: p.name || p.personaname, team: p.team_name || null, source: 'pro', leaderboardRank: rankOf.get(p.account_id) ?? null });
  }
  for (const t of top) if (!rows.has(t.accountId)) rows.set(t.accountId, { accountId: t.accountId, name: null, team: null, source: 'leaderboard', leaderboardRank: t.rank });
  if (pros.length < 100) throw new Error(`OpenDota returned only ${pros.length} pros; keeping the old list`);

  await db.transaction(async (tx) => {
    await tx.delete(bigNames);
    const all = [...rows.values()];
    for (let i = 0; i < all.length; i += 1000) await tx.insert(bigNames).values(all.slice(i, i + 1000));
  });
  const result = { pros: pros.length, leaderboard: top.length, total: rows.size };
  console.log('[sync-big-names]', JSON.stringify(result));
  return result;
}
