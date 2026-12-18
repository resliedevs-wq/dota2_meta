/** Shared OpenDota daily-quota planning: live discovery first, then the history backfill, then the rest. */

/** Live discovery makes ~6 calls an hour; keep enough for the rest of the UTC day plus a margin. */
export function discoveryReserve(margin = 100) {
  const hoursLeft = 24 - new Date().getUTCHours();
  return hoursLeft * 6 + margin;
}

/** Milliseconds until the daily quota resets (00:00 UTC), plus a couple of minutes of slack. */
export function msUntilQuotaReset() {
  const now = new Date();
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 2);
  return next - now.getTime();
}

/**
 * Free OpenDota calls per day for leaderboard rank lookups (OPENDOTA_DAILY_BUDGET; default 800).
 * 0 turns the lookups off and leaves their calls to the purchase-log sample.
 */
export function leaderboardBudget(env: Record<string, string | undefined> = process.env) {
  const raw = env.OPENDOTA_DAILY_BUDGET?.trim();
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : 800;
}
