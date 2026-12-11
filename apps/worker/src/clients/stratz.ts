import { HttpError, RateLimiter, sleep } from '../lib/rateLimit.ts';

/**
 * STRATZ GraphQL. Limits on the user's token (Phase 0): 8/s, 150/min, 1,500/h, 15,000/day.
 * `matches(ids)` is admin-only, so many `match(id)` fields are aliased into one request,
 * which counts as a single call.
 */
export class StratzClient {
  private limiter = new RateLimiter(1000);
  /** Remaining calls this hour/day according to the last response headers. */
  remaining = { hour: Infinity, day: Infinity };

  /** True when there is budget to spare for history backfill (live collection keeps a reserve). */
  hasSpareBudget() {
    return this.remaining.hour > 300 && this.remaining.day > 4000;
  }
  constructor(private token: string) {}

  async query<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      if (this.remaining.hour < 20) this.limiter.pause(5 * 60_000); // leave headroom; hour window rolls over
      const res = await this.limiter.schedule(() => fetch('https://api.stratz.com/graphql', {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.token}`, 'User-Agent': 'STRATZ_API', 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(60_000),
      }));
      const hour = Number(res.headers.get('x-ratelimit-remaining-hour'));
      const day = Number(res.headers.get('x-ratelimit-remaining-day'));
      if (Number.isFinite(hour) && res.headers.has('x-ratelimit-remaining-hour')) this.remaining.hour = hour;
      if (Number.isFinite(day) && res.headers.has('x-ratelimit-remaining-day')) this.remaining.day = day;

      if (res.ok) {
        const body = (await res.json()) as { data?: T; errors?: { message: string }[] };
        if (body.errors?.length && !body.data) throw new Error(`stratz: ${body.errors.map((e) => e.message).join('; ')}`);
        return body.data as T;
      }
      if ((res.status === 429 || res.status >= 500) && attempt < 5) {
        this.limiter.pause(30_000 * (attempt + 1));
        await sleep(100);
        continue;
      }
      throw new HttpError(res.status, `stratz ${res.status}`);
    }
  }

  /**
   * Fetch several matches in one call (tested: 100 small rank lookups or 50 full detail records).
   * Missing matches come back as null.
   */
  async matches<M>(ids: number[], fields: string): Promise<Map<number, M | null>> {
    if (ids.length > 100) throw new Error('max 100 matches per call');
    const q = `{${ids.map((id, i) => `m${i}:match(id:${Math.trunc(id)}){${fields}}`).join(' ')}}`;
    const data = await this.query<Record<string, M | null>>(q);
    return new Map(ids.map((id, i) => [id, data?.[`m${i}`] ?? null]));
  }
}
