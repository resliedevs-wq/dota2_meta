import { HttpError, RateLimiter, sleep } from '../lib/rateLimit.ts';

/**
 * OpenDota free tier: 60/min and 3,000/day per IP (remaining shown in x-rate-limit-remaining-day; resets at
 * 00:00 UTC). Calls are spaced 1.5 s (40/min) to stay clear of the minute limit.
 */
export class OpenDotaClient {
  private limiter = new RateLimiter(1500);
  remainingDay = Infinity;

  /** True once today's quota is spent: further calls only fail (and still count), so wait for the reset. */
  get exhausted() { return this.remainingDay <= 0; }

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

  /** Read-only SQL over OpenDota's public tables (one call, however many rows). */
  async explorer<T>(query: string): Promise<T[]> {
    const res = await this.get<{ rows?: T[]; err?: string | null }>(`/explorer?sql=${encodeURIComponent(query)}`);
    if (res.err) throw new Error(`opendota explorer: ${res.err}`);
    return res.rows ?? [];
  }
}
