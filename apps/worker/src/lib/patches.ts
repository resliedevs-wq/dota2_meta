import { patches, type Db } from '@dm/db';
import { desc } from 'drizzle-orm';

/** Maps a match start time to the patch that was live then (cached, refreshed every 10 min). */
export class PatchResolver {
  private list: { id: number; releasedAt: number }[] = [];
  private loadedAt = 0;
  constructor(private db: Db) {}

  async patchIdAt(time: Date): Promise<number | null> {
    if (Date.now() - this.loadedAt > 10 * 60_000) {
      const rows = await this.db.select({ id: patches.id, releasedAt: patches.releasedAt }).from(patches).orderBy(desc(patches.releasedAt));
      this.list = rows.map((r) => ({ id: r.id, releasedAt: r.releasedAt.getTime() }));
      this.loadedAt = Date.now();
    }
    return this.list.find((p) => p.releasedAt <= time.getTime())?.id ?? null;
  }
}
