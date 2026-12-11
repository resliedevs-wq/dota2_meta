import { describe, expect, it } from 'vitest';
import { findProblems } from './watchdog.ts';

const now = Date.parse('2026-12-09T12:00:00Z');
const ago = (min: number) => new Date(now - min * 60_000).toISOString();
const healthy = new Map([
  ['discover', { lastOkAt: ago(1) }],
  ['stratz-screen', { lastOkAt: ago(2) }],
  ['stratz-details', { lastOkAt: ago(5) }],
]);

describe('watchdog.findProblems', () => {
  it('reports nothing when loops are fresh and the feed is current', () => {
    expect(findProblems(healthy, ago(40), now).size).toBe(0);
  });

  it('flags a stale loop with its latest error, and missing loops', () => {
    const loops = new Map(healthy);
    loops.set('stratz-screen', { lastOkAt: ago(45), lastError: 'HTTP 429', lastErrorAt: ago(1) } as never);
    loops.delete('stratz-details');
    const p = findProblems(loops, ago(40), now);
    expect([...p.keys()].sort()).toEqual(['loop:stratz-details', 'loop:stratz-screen']);
    expect(p.get('loop:stratz-screen')).toContain('HTTP 429');
  });

  it('flags discovery that has found nothing new for hours', () => {
    expect(findProblems(healthy, ago(5 * 60), now).get('feed-lag')).toContain('5 h');
  });
});
