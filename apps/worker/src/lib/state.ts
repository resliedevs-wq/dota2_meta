import { syncState, type Db } from '@dm/db';
import { eq, sql } from 'drizzle-orm';

export async function getState<T>(db: Db, key: string): Promise<T | undefined> {
  const [row] = await db.select().from(syncState).where(eq(syncState.key, key));
  return row?.value as T | undefined;
}

export async function setState(db: Db, key: string, value: unknown) {
  await db.insert(syncState).values({ key, value })
    .onConflictDoUpdate({ target: syncState.key, set: { value: sql`excluded.value`, updatedAt: new Date() } });
}

/** Shallow-merge into a JSON state value (used for loop health). */
export async function mergeState(db: Db, key: string, patch: Record<string, unknown>) {
  await db.insert(syncState).values({ key, value: patch })
    .onConflictDoUpdate({ target: syncState.key, set: { value: sql`${syncState.value} || excluded.value`, updatedAt: new Date() } });
}
