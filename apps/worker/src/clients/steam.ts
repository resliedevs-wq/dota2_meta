import { redact } from '../lib/http.ts';
import { HttpError, RateLimiter, sleep } from '../lib/rateLimit.ts';

export interface SteamPlayer {
  account_id?: number;
  player_slot: number;
  team_number?: number;
  hero_id: number;
  hero_variant?: number;
  item_0: number; item_1: number; item_2: number; item_3: number; item_4: number; item_5: number;
  backpack_0?: number; backpack_1?: number; backpack_2?: number;
  item_neutral?: number;
  kills: number; deaths: number; assists: number;
  leaver_status?: number;
  last_hits: number; denies: number;
  gold_per_min: number; xp_per_min: number;
  level: number;
  net_worth?: number;
  ability_upgrades?: { ability: number; time: number; level: number }[];
}

export interface SteamMatch {
  match_id: number;
  match_seq_num: number;
  start_time: number;
  duration: number;
  radiant_win: boolean;
  cluster: number;
  lobby_type: number;
  game_mode: number;
  human_players?: number;
  players: SteamPlayer[];
  picks_bans?: { is_pick: boolean; hero_id: number; team: number; order: number }[];
}

/** Anonymous accounts show up with this id in the Steam API. */
export const ANONYMOUS_ACCOUNT_ID = 4294967295;

/**
 * GetMatchHistoryBySequenceNum throttles hard (~10% HTTP 429 at one call per 2 s in Phase 0),
 * so calls are spaced 2.5 s apart and a 429 pauses the client for a while.
 */
export class SteamClient {
  private limiter = new RateLimiter(2500);
  constructor(private key: string) {}

  async matchesBySeq(startSeq: number, count = 100): Promise<SteamMatch[]> {
    const url = `https://api.steampowered.com/IDOTA2Match_570/GetMatchHistoryBySequenceNum/v1/?key=${this.key}&start_at_match_seq_num=${startSeq}&matches_requested=${count}`;
    for (let attempt = 0; ; attempt++) {
      const res = await this.limiter.schedule(() => fetch(url, { signal: AbortSignal.timeout(30_000) }));
      if (res.ok) {
        const body = (await res.json()) as { result?: { status: number; matches?: SteamMatch[] } };
        return body.result?.matches ?? [];
      }
      if ((res.status === 429 || res.status >= 500) && attempt < 6) {
        const backoff = 10_000 * (attempt + 1);
        this.limiter.pause(backoff);
        await sleep(100);
        continue;
      }
      throw new HttpError(res.status, `steam ${res.status} for ${redact(url)}`);
    }
  }
}
