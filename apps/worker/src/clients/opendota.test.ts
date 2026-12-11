import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpenDotaClient } from './opendota.ts';

/** Fake OpenDota: `free` keyless calls succeed, then 429 with a negative day count; keyed calls succeed. */
function fakeApi(free: number) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    calls.push(url);
    if (url.includes('api_key=')) return new Response('{"ok":true}', { status: 200 });
    free--;
    const headers = { 'x-rate-limit-remaining-day': String(free) };
    return free >= 0 ? new Response('{"ok":true}', { status: 200, headers }) : new Response('{}', { status: 429, headers });
  }));
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('OpenDotaClient paid overflow', () => {
  it('uses free calls first, then the key, and stops at the paid cap', async () => {
    const calls = fakeApi(2);
    const od = new OpenDotaClient({ spacingMs: 0, key: 'k', paidMax: 2 });
    for (let i = 0; i < 4; i++) await od.get('/x');
    expect(calls.map((u) => u.includes("api_key="))).toEqual([false, false, true, true]);
    expect(od.paidToday).toBe(2);
    expect(od.exhausted).toBe(true);
  });

  it('without a key it never sends one and reports exhaustion', async () => {
    const calls = fakeApi(1);
    const od = new OpenDotaClient({ spacingMs: 0, paidMax: 5 });
    await od.get('/x');
    await expect(od.get('/x')).rejects.toThrow('429');
    expect(calls.some((u) => u.includes('api_key='))).toBe(false);
    expect(od.exhausted).toBe(true);
  });

  it('after a restart, a failed free call is retried at once with the key', async () => {
    const calls = fakeApi(0);
    const od = new OpenDotaClient({ spacingMs: 0, key: 'k' });
    await expect(od.get('/x')).resolves.toEqual({ ok: true });
    expect(calls.map((u) => u.includes('api_key='))).toEqual([false, true]);
  });

  it('keeps free-only calls off the key', async () => {
    fakeApi(0);
    const od = new OpenDotaClient({ spacingMs: 0, key: 'k' });
    await expect(od.get('/players/1', { paid: false })).rejects.toThrow('429');
    expect(od.paidToday).toBe(0);
  });
});
