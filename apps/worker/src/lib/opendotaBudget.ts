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
