import { guideInfographics, guideWriteups, heroes, patches, type Db } from '@dm/db';
import { INFOGRAPHIC_THEMES, INFOGRAPHIC_VERSION, loadInfographicData, renderInfographic } from '@dm/infographic';
import type { RankGroup } from '@dm/shared';
import { desc, eq } from 'drizzle-orm';

/** Guides per run (each rendered in every theme). */
const PER_RUN = Number(process.env.INFOGRAPHIC_PER_RUN) || 60;

/**
 * Renders the infographics (dark and light) of every written guide of the current patch whose image is missing, older than
 * its text, or made by an older renderer (INFOGRAPHIC_VERSION), and stores it. Runs after each
 * write-guides run, so a bump of INFOGRAPHIC_VERSION re-renders everything within a few runs.
 * Images that come out wider than the canvas (cut off) are reported in `overflowing`.
 */
export async function renderInfographics(db: Db) {
  const [latest] = await db.select({ major: patches.majorVersion }).from(patches).orderBy(desc(patches.releasedAt)).limit(1);
  if (!latest) return { rendered: 0 };
  const patch = latest.major;
  const [written, stored] = await Promise.all([
    db.select({ grp: guideWriteups.grp, heroId: guideWriteups.heroId, position: guideWriteups.position, createdAt: guideWriteups.createdAt, sampleSize: guideWriteups.sampleSize })
      .from(guideWriteups).where(eq(guideWriteups.patch, patch)),
    db.select({ grp: guideInfographics.grp, heroId: guideInfographics.heroId, position: guideInfographics.position, theme: guideInfographics.theme, writeupAt: guideInfographics.writeupAt, version: guideInfographics.version })
      .from(guideInfographics).where(eq(guideInfographics.patch, patch)),
  ]);
  const have = new Map(stored.map((s) => [`${s.grp}|${s.heroId}|${s.position}|${s.theme}`, s]));
  const isStale = (w: (typeof written)[number], theme: string) => {
    const s = have.get(`${w.grp}|${w.heroId}|${w.position}|${theme}`);
    return !s || s.version !== INFOGRAPHIC_VERSION || s.writeupAt.getTime() !== w.createdAt.getTime();
  };
  // Only what hero pages show: role guides, and the all-roles guide only for a hero without any.
  const hasRoles = new Set(written.filter((w) => w.position > 0).map((w) => `${w.grp}|${w.heroId}`));
  const stale = written
    .filter((w) => w.position > 0 || !hasRoles.has(`${w.grp}|${w.heroId}`))
    .filter((w) => INFOGRAPHIC_THEMES.some((t) => isStale(w, t))).toSorted((a, b) => b.sampleSize - a.sampleSize);
  const todo = stale.slice(0, PER_RUN);

  const names = new Map((await db.select({ id: heroes.id, name: heroes.localizedName }).from(heroes)).map((h) => [h.id, h.name]));
  const overflowing: string[] = [];
  let rendered = 0;
  for (const w of todo) {
    const key = { patch, grp: w.grp as RankGroup, heroId: w.heroId, position: w.position };
    const label = `${names.get(w.heroId) ?? w.heroId}/${w.grp}/${w.position}`;
    try {
      const data = await loadInfographicData(db, key);
      if (!data) continue;
      for (const theme of INFOGRAPHIC_THEMES.filter((t) => isStale(w, t))) {
        const r = await renderInfographic(data, { theme });
        const row = { ...key, theme, writeupAt: data.writeupAt, version: INFOGRAPHIC_VERSION, png: r.png, width: r.width, height: r.height, overflow: r.overflow, createdAt: new Date() };
        await db.insert(guideInfographics).values(row).onConflictDoUpdate({
          target: [guideInfographics.patch, guideInfographics.grp, guideInfographics.heroId, guideInfographics.position, guideInfographics.theme],
          set: { writeupAt: row.writeupAt, version: row.version, png: row.png, width: row.width, height: row.height, overflow: row.overflow, createdAt: row.createdAt },
        });
        rendered++;
        if (r.overflow > 0) overflowing.push(`${label}/${theme} +${r.overflow}px`);
      }
    } catch (e) {
      console.warn(`[render-infographics] ${label}: ${(e as Error).message.slice(0, 200)}`);
    }
  }
  if (overflowing.length) console.warn(`[render-infographics] cut off: ${overflowing.join(', ')}`);
  return { rendered, pending: stale.length - todo.length, overflowing };
}

