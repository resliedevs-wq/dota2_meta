import { clusters, pendingMatches, type Db } from '@dm/db';
import { RANKED_ALL_PICK_GAME_MODE, RANKED_LOBBY_TYPE } from '@dm/shared';
import { eq } from 'drizzle-orm';
import type { OpenDotaClient } from '../clients/opendota.ts';
import type { SteamClient, SteamMatch } from '../clients/steam.ts';
import { getState, setState } from '../lib/state.ts';
import type { LoopResult } from './runner.ts';

const CURSOR_KEY = 'steam:seq';
/** Wait this long after a match ends before asking STRATZ about it. */
/** STRATZ often has no rank yet 10 min after the game (≈45% needed a retry), so wait a bit longer. */
const FIRST_SCREEN_DELAY_MS = 20 * 60_000;

export function isWanted(m: SteamMatch, euClusters: Set<number>): boolean {
  return m.lobby_type === RANKED_LOBBY_TYPE
    && m.game_mode === RANKED_ALL_PICK_GAME_MODE
    && euClusters.has(m.cluster)
    && m.players?.length === 10
    && (m.human_players ?? 10) === 10;
}

/**
 * Walks Valve's global match sequence (every public match, in completion order) and queues
 * EU ranked All Pick matches in `pending_matches` for rank screening.
 */
export function createSteamIngest(db: Db, steam: SteamClient, opendota: OpenDotaClient) {
  let euClusters: Set<number> | null = null;

  return async (): Promise<LoopResult> => {
    euClusters ??= new Set((await db.select({ id: clusters.id }).from(clusters).where(eq(clusters.isEu, true))).map((c) => c.id));
    if (!euClusters.size) throw new Error('no EU clusters in DB yet; run sync-constants first');

    let cursor = (await getState<{ next: number }>(db, CURSOR_KEY))?.next;
    if (cursor == null) {
      cursor = Number(process.env.STEAM_START_SEQ) || (await opendota.latestSeqNum());
      console.log(`[steam-ingest] starting at sequence ${cursor}`);
    }

    const batch = await steam.matchesBySeq(cursor, 100);
    if (!batch.length) return { sleepMs: 30_000, counts: { emptyBatches: 1 } };

    const wanted = batch.filter((m) => isWanted(m, euClusters!));
    if (wanted.length) {
      await db.insert(pendingMatches).values(wanted.map((m) => {
        const endTime = new Date((m.start_time + m.duration) * 1000);
        return { id: m.match_id, endTime, payload: m, nextScreenAt: new Date(endTime.getTime() + FIRST_SCREEN_DELAY_MS) };
      })).onConflictDoNothing();
    }

    const last = batch[batch.length - 1]!;
    await setState(db, CURSOR_KEY, { next: last.match_seq_num + 1, lastEndTime: new Date((last.start_time + last.duration) * 1000).toISOString() });

    // A short batch means we've caught up with live games.
    return { sleepMs: batch.length < 100 ? 30_000 : 0, counts: { seen: batch.length, queued: wanted.length } };
  };
}
