const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** fetch + JSON with retries on network errors, 429 and 5xx (exponential backoff). */
export async function fetchJson<T>(url: string, init: RequestInit = {}, attempts = 4): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
      if (res.ok) return (await res.json()) as T;
      lastError = new Error(`${res.status} ${res.statusText} for ${redact(url)}`);
      if (res.status !== 429 && res.status < 500) break;
    } catch (err) {
      lastError = err;
    }
    await sleep(2000 * 2 ** i);
  }
  throw lastError;
}

/** Never log API keys that travel in query strings. */
export function redact(url: string): string {
  return url.replace(/([?&]key=)[^&]+/, '$1***');
}
