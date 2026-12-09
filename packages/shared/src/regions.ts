/**
 * EU = dotaconstants regions EUROPE (West/Luxembourg), STOCKHOLM, AUSTRIA (Vienna) and WARSAW.
 * Cluster ids come from dotaconstants `cluster.json`; the worker's constants sync stores the
 * full cluster table and uses this list to set `clusters.is_eu`.
 */
export const EU_REGION_IDS = [3, 8, 9, 28] as const;

export function isEuRegion(regionId: number | null | undefined): boolean {
  return regionId != null && (EU_REGION_IDS as readonly number[]).includes(regionId);
}

/** Ranked matchmaking All Pick (lobby 7 = ranked, game mode 22 = All Draft / ranked All Pick). */
export const RANKED_LOBBY_TYPE = 7;
export const RANKED_ALL_PICK_GAME_MODE = 22;
