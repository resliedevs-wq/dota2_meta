import { HttpError, RateLimiter, sleep } from '../lib/rateLimit.ts';

/** OpenDota free tier: 60/min, 3,000/day. Calls are spaced 1.5 s (40/min) to stay clear of the minute limit. */
export class OpenDotaClient {
  private limiter = new RateLimiter(1500);
  remainingDay = Infinity;

  async get<T>(path: string): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const res = await this.limiter.schedule(() => fetch(`https://api.opendota.com/api${path}`, { signal: AbortSignal.timeout(30_000) }));
      const day = res.headers.get('x-rate-limit-remaining-day');
      if (day != null) this.remainingDay = Number(day);
      if (res.ok) return (await res.json()) as T;
      if (res.status === 429 && this.remainingDay > 0 && attempt < 3) {
        this.limiter.pause(61_000); // minute window
        await sleep(100);
        continue;
      }
      if (res.status >= 500 && attempt < 3) {
        this.limiter.pause(10_000 * (attempt + 1));
        continue;
      }
      throw new HttpError(res.status, `opendota ${res.status} for ${path}`);
    }
  }

  /** EU leaderboard rank as shown on the player's profile card (null = not on the leaderboard). */
  async player(accountId: number) {
    return this.get<{ rank_tier?: number | null; leaderboard_rank?: number | null; profile?: { personaname?: string } }>(`/players/${accountId}`);
  }

  async latestSeqNum(): Promise<number> {
    const rows = await this.get<{ match_seq_num: number }[]>('/publicMatches');
    const max = Math.max(...rows.map((r) => r.match_seq_num));
    if (!Number.isFinite(max)) throw new Error('no public matches returned');
    return max;
  }
}
