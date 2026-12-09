import { patchChanges, patches, type Db } from '@dm/db';
import { createHash } from 'node:crypto';
import { desc, eq, inArray, isNull, like, not, or } from 'drizzle-orm';
import { config } from '../config.ts';
import { fetchJson } from '../lib/http.ts';
import { flattenPatchNotes, majorVersion, PARSER_VERSION, type RawPatchNotes } from '../lib/patchNotes.ts';

const FEED = 'https://www.dota2.com/datafeed';

interface PatchList { patches: { patch_number: string; patch_name: string; patch_timestamp: number }[]; success: boolean }

/** Notes of the newest patches are re-checked every run, because Valve sometimes edits them. */
const RECHECK_LATEST = 2;

export async function patchWatch(db: Db): Promise<{ newPatches: string[]; notesUpdated: string[] }> {
  const list = await fetchJson<PatchList>(`${FEED}/patchnoteslist?language=english`);
  if (!list.success || !list.patches?.length) throw new Error('patch list empty or unsuccessful');

  const existing = new Set((await db.select({ v: patches.version }).from(patches)).map((r) => r.v));
  const isFirstRun = existing.size === 0;

  const rows = list.patches.map((p) => ({
    version: p.patch_number,
    majorVersion: majorVersion(p.patch_number),
    releasedAt: new Date(p.patch_timestamp * 1000),
  }));
  await db.insert(patches).values(rows).onConflictDoNothing({ target: patches.version });
  const newPatches = rows.filter((r) => !existing.has(r.version)).map((r) => r.version);

  // Fetch notes for patches never fetched, plus re-check the latest few.
  const latest = await db.select({ version: patches.version }).from(patches).orderBy(desc(patches.releasedAt)).limit(RECHECK_LATEST);
  // Also re-process every patch whose stored hash came from an older parser version.
  const toFetch = await db.select().from(patches).where(or(
    isNull(patches.notesFetchedAt),
    inArray(patches.version, latest.map((l) => l.version)),
    not(like(patches.notesHash, `v${PARSER_VERSION}:%`)),
  ));

  const notesUpdated: string[] = [];
  for (const p of toFetch) {
    let notes: RawPatchNotes & { success?: boolean };
    try {
      notes = await fetchJson(`${FEED}/patchnotes?version=${encodeURIComponent(p.version)}&language=english`);
    } catch (err) {
      console.warn(`[patch-watch] notes for ${p.version} failed:`, (err as Error).message);
      continue;
    }
    const hash = `v${PARSER_VERSION}:` + createHash('sha256').update(JSON.stringify(notes)).digest('hex');
    if (hash === p.notesHash) {
      await db.update(patches).set({ notesFetchedAt: new Date() }).where(eq(patches.id, p.id));
      continue;
    }
    const changes = flattenPatchNotes(notes);
    await db.transaction(async (tx) => {
      await tx.delete(patchChanges).where(eq(patchChanges.patchId, p.id));
      for (let i = 0; i < changes.length; i += 1000) {
        await tx.insert(patchChanges).values(changes.slice(i, i + 1000).map((c) => ({ ...c, patchId: p.id })));
      }
      await tx.update(patches).set({ notesFetchedAt: new Date(), notesHash: hash }).where(eq(patches.id, p.id));
    });
    notesUpdated.push(p.version);
    await new Promise((r) => setTimeout(r, 250)); // be polite to dota2.com on the first backfill
  }

  if (newPatches.length && !isFirstRun) await notify(newPatches);
  console.log('[patch-watch]', JSON.stringify({ firstRun: isFirstRun, newPatches: isFirstRun ? newPatches.length : newPatches, notesUpdated: notesUpdated.length }));
  return { newPatches: isFirstRun ? [] : newPatches, notesUpdated };
}

async function notify(versions: string[]) {
  const text = `New Dota 2 patch: ${versions.join(', ')} — https://www.dota2.com/patches/${versions[0]}`;
  console.log(`[patch-watch] ${text}`);
  if (!config.discordWebhookUrl) return;
  try {
    await fetch(config.discordWebhookUrl, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: text }),
    });
  } catch (err) {
    console.warn('[patch-watch] discord notify failed:', (err as Error).message);
  }
}
