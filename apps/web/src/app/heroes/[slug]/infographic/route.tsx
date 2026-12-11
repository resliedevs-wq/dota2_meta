import path from 'node:path';
import { guideInfographics } from '@dm/db';
import { INFOGRAPHIC_SCALE, INFOGRAPHIC_VERSION, infographicFilename, loadInfographicData, renderInfographic, type GuideKey, type InfographicTheme } from '@dm/infographic';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { currentPatch, guidesForHero, heroBySlug, pickRoleGuide } from '@/lib/data';
import { parseGroup, parsePosition } from '@/lib/labels';

export const dynamic = 'force-dynamic';

/** The fonts, traced into the standalone build (next.config outputFileTracingIncludes). */
const FONT_DIR = path.join(process.cwd(), '../../packages/infographic/fonts');

/**
 * The guide infographic (PNG) for ?grp= & ?pos= (same defaults as the hero page). Served from
 * guide_infographics, which the worker fills after each guide (re)write; a missing or outdated image is
 * rendered here and stored. ?theme=light|dark (default dark); ?scale=1..3 renders a one-off at that density.
 */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const sp = new URL(req.url).searchParams;
  const [hero, patch] = await Promise.all([heroBySlug(slug), currentPatch()]);
  if (!hero || !patch) return new Response('Not found', { status: 404 });
  const grp = parseGroup(sp.get('grp') ?? undefined);
  const { pos } = pickRoleGuide(await guidesForHero(patch, grp, hero.id), parsePosition(sp.get('pos') ?? undefined));
  const key: GuideKey = { patch, grp, heroId: hero.id, position: pos };
  const scale = Number(sp.get('scale')) || INFOGRAPHIC_SCALE;
  const theme: InfographicTheme = sp.get('theme') === 'light' ? 'light' : 'dark';

  const data = await loadInfographicData(db, key);
  if (!data) return new Response('No written guide for this hero and role yet', { status: 404 });
  const etag = `"${INFOGRAPHIC_VERSION}-${data.writeupAt.getTime()}-${scale}-${theme}"`;
  if (req.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers: { ETag: etag } });

  const where = and(eq(guideInfographics.patch, patch), eq(guideInfographics.grp, grp), eq(guideInfographics.heroId, hero.id), eq(guideInfographics.position, pos), eq(guideInfographics.theme, theme));
  let png: Buffer | undefined;
  if (scale === INFOGRAPHIC_SCALE) {
    const [stored] = await db.select().from(guideInfographics).where(where);
    if (stored && stored.version === INFOGRAPHIC_VERSION && stored.writeupAt.getTime() === data.writeupAt.getTime()) png = stored.png;
  }
  if (!png) {
    const r = await renderInfographic(data, { fontDir: FONT_DIR, scale: Math.min(3, Math.max(1, scale)), theme });
    png = r.png;
    if (scale === INFOGRAPHIC_SCALE) {
      const row = { ...key, theme, writeupAt: data.writeupAt, version: INFOGRAPHIC_VERSION, png: r.png, width: r.width, height: r.height, overflow: r.overflow, createdAt: new Date() };
      await db.insert(guideInfographics).values(row).onConflictDoUpdate({
        target: [guideInfographics.patch, guideInfographics.grp, guideInfographics.heroId, guideInfographics.position, guideInfographics.theme],
        set: { writeupAt: row.writeupAt, version: row.version, png: row.png, width: row.width, height: row.height, overflow: row.overflow, createdAt: row.createdAt },
      });
    }
  }
  return new Response(new Uint8Array(png), {
    headers: {
      'Content-Type': 'image/png',
      // Revalidate every time (cheap: ETag) so a re-rendered image is never hidden behind a cached one.
      'Cache-Control': 'private, no-cache',
      ETag: etag,
      'Content-Disposition': `inline; filename="${infographicFilename(slug, key, theme)}"`,
    },
  });
}
