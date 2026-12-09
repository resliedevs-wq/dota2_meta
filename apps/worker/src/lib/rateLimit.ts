export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Serialises calls and keeps at least `minIntervalMs` between them; `pause()` backs everyone off. */
export class RateLimiter {
  private next = 0;
  private chain: Promise<unknown> = Promise.resolve();
  constructor(private minIntervalMs: number) {}

  schedule<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(async () => {
      const wait = this.next - Date.now();
      if (wait > 0) await sleep(wait);
      this.next = Date.now() + this.minIntervalMs;
      return fn();
    });
    this.chain = run.catch(() => {});
    return run;
  }

  pause(ms: number) {
    this.next = Math.max(this.next, Date.now() + ms);
  }
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
