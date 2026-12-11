import { existsSync, readFileSync } from 'node:fs';
import { HttpError, RateLimiter, sleep } from '../lib/rateLimit.ts';

const utcDay = () => new Date().toISOString().slice(0, 10);
function readKey(file: string | undefined) {
  if (!file || !existsSync(file)) return undefined;
  return readFileSync(file, 'utf8').trim() || undefined;
}

/**
 * OpenDota free tier: 60/min and 3,000/day per IP (remaining shown in x-rate-limit-remaining-day; resets at
 * 00:00 UTC). Calls are spaced 1.5 s (40/min) to stay clear of the minute limit.
 *
 * Optional paid overflow: with OPENDOTA_API_KEY_FILE set, calls stay keyless (free) until today's free
 * quota is spent, then carry the key ($0.0001 per call) for the rest of the UTC day, up to
 * OPENDOTA_PAID_DAILY_MAX calls (default 4,000 ≈ $0.40). The key is never logged.
 */
export class OpenDotaClient {
  private limiter: RateLimiter;
  private key: string | undefined;
  private paidMax: number;
  private day = utcDay();
  /** Free calls left today (keyless responses only). */
  remainingDay = Infinity;
  /** Paid calls made today (in memory; a restart resets it, so the cap is per process-day). */
  paidToday = 0;
  /** Extra paid calls allowed today on top of paidMax (a bounded one-off catch-up, see allowPaid). */
  private extraPaid = 0;

  constructor(opts: { spacingMs?: number; key?: string; paidMax?: number } = {}) {
    this.limiter = new RateLimiter(opts.spacingMs ?? 1500);
    this.key = opts.key ?? readKey(process.env.OPENDOTA_API_KEY_FILE);
    this.paidMax = opts.paidMax ?? (Number(process.env.OPENDOTA_PAID_DAILY_MAX) || 4000);
  }

  get hasKey() { return !!this.key; }
  /** Paid calls can still be made today. */
  get paidAvailable() { this.rollDay(); return !!this.key && this.paidToday < this.paidMax + this.extraPaid; }
  /** Lets today's paid calls go n past OPENDOTA_PAID_DAILY_MAX (the caller bounds its own total). */
  allowPaid(n: number) { this.rollDay(); this.extraPaid += n; }
  /** Nothing left today, free or paid: further calls only fail (and still count), so wait for the reset. */
  get exhausted() { this.rollDay(); return this.remainingDay <= 0 && !this.paidAvailable; }

  private rollDay() {
    const d = utcDay();
    if (d !== this.day) { this.day = d; this.remainingDay = Infinity; this.paidToday = 0; this.extraPaid = 0; }
  }

  /**
   * `paid: false` keeps a call on the free quota (low-priority work never spends money); `paidOnly`
   * always uses the key (bulk work that mustn't eat the free quota discovery and lookups need).
   */
  async get<T>(path: string, { paid = true, paidOnly = false }: { paid?: boolean; paidOnly?: boolean } = {}): Promise<T> {
    this.rollDay();
    if (paidOnly && !this.paidAvailable) throw new HttpError(429, `opendota paid calls unavailable (${path})`);
    for (let attempt = 0; ; attempt++) {
      const usePaid = paidOnly || (paid && this.remainingDay <= 0 && this.paidAvailable);
      if (!usePaid && this.remainingDay <= 0 && attempt === 0 && !paid) throw new HttpError(429, `opendota free quota spent (${path})`);
      const url = `https://api.opendota.com/api${path}${usePaid ? `${path.includes('?') ? '&' : '?'}api_key=${encodeURIComponent(this.key!)}` : ''}`;
      const res = await this.limiter.schedule(() => fetch(url, { signal: AbortSignal.timeout(30_000) }));
      if (usePaid) {
        if (res.ok) this.paidToday++;
        if (this.paidToday === 1 && res.ok) console.log('[opendota] free quota spent: using the paid key for the rest of the UTC day');
      } else {
        const day = res.headers.get('x-rate-limit-remaining-day');
        if (day != null) this.remainingDay = Number(day);
      }
      if (res.ok) return (await res.json()) as T;
      // Free quota just ran out: retry at once with the key (failed calls aren't billed or useful).
      if (res.status === 429 && !usePaid && this.remainingDay <= 0 && paid && this.paidAvailable && attempt < 3) continue;
      if (res.status === 429 && (usePaid || this.remainingDay > 0) && attempt < 3) {
        this.limiter.pause(61_000); // minute window
        await sleep(100);
        continue;
      }
      if (res.status >= 500 && attempt < 3) {
        this.limiter.pause(10_000 * (attempt + 1));
        continue;
      }
      throw new HttpError(res.status, `opendota ${res.status}${usePaid ? ' (paid)' : ''} for ${path}`);
    }
  }

  /** EU leaderboard rank as shown on the player's profile card (null = not on the leaderboard). */
  async player(accountId: number) {
    // Low priority: profile lookups only ever use free calls.
    return this.get<{ rank_tier?: number | null; leaderboard_rank?: number | null; profile?: { personaname?: string } }>(`/players/${accountId}`, { paid: false });
  }

  /** Read-only SQL over OpenDota's public tables (one call, however many rows). */
  async explorer<T>(query: string): Promise<T[]> {
    const res = await this.get<{ rows?: T[]; err?: string | null }>(`/explorer?sql=${encodeURIComponent(query)}`);
    if (res.err) throw new Error(`opendota explorer: ${res.err}`);
    return res.rows ?? [];
  }
}
