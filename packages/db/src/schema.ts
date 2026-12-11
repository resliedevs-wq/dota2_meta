import { sql } from 'drizzle-orm';
import {
  bigint, boolean, customType, date, doublePrecision, index, integer, jsonb, pgEnum, pgTable, primaryKey, real, serial, smallint, text, timestamp,
} from 'drizzle-orm/pg-core';

// Column names are camelCase in TS and snake_case in Postgres (see `casing` in client.ts / drizzle.config.ts).
const ts = (name?: string) => (name ? timestamp(name, { withTimezone: true }) : timestamp({ withTimezone: true }));
const updatedAt = () => ts().notNull().defaultNow();

/* ───────────────────────────── Game data (from dotaconstants) ───────────────────────────── */

export const heroes = pgTable('heroes', {
  id: smallint().primaryKey(),
  name: text().notNull().unique(), // npc_dota_hero_antimage
  slug: text().notNull().unique(), // antimage
  localizedName: text().notNull(),
  primaryAttr: text().notNull(),
  attackType: text().notNull(),
  roles: text().array().notNull().default(sql`'{}'::text[]`),
  /** Aghanim's Scepter / Shard effects (dotaconstants aghs_desc): HeroUpgrades. */
  upgrades: jsonb(),
  img: text(),
  icon: text(),
  updatedAt: updatedAt(),
});

export const abilities = pgTable('abilities', {
  id: integer().primaryKey(),
  name: text().notNull().unique(),
  dname: text(),
  isTalent: boolean().notNull().default(false),
  img: text(),
  /** Description, behavior, damage type, cooldown, mana cost and key values (dotaconstants), for the guide writer. */
  info: jsonb(),
  updatedAt: updatedAt(),
});

/**
 * What each ability does to the enemy heroes it hits (from Valve's ability data, see
 * apps/worker/src/lib/disables.ts): kind and duration per ability level; slows also the movement slow.
 * Keyed by Valve's ability id (the ids STRATZ uses).
 */
export const abilityDisables = pgTable('ability_disables', {
  abilityId: integer().notNull(),
  kind: text().notNull(),
  abilityName: text().notNull(),
  durations: real().array().notNull(),
  slowPct: real().array(),
  /**
   * How applications are counted from a game's cast data: 'target' = casts aimed at an enemy hero
   * (unit-target only), 'damage' = damage hits on enemy heroes / ticks (area and passive disables),
   * 'cast' = one per cast (area disables that deal no damage, e.g. Chronosphere).
   */
  countBy: text().notNull().default('damage'),
  /** Damage instances per application (damage-over-time disables), to turn damage hits into applications. */
  ticks: real().notNull().default(1),
  updatedAt: updatedAt(),
}, (t) => [primaryKey({ columns: [t.abilityId, t.kind] })]);

/** Which abilities and talents belong to which hero. Talents can be shared by several heroes. */
export const heroAbilities = pgTable('hero_abilities', {
  heroId: smallint().notNull().references(() => heroes.id),
  abilityId: integer().notNull().references(() => abilities.id),
  kind: text().notNull(), // ability | talent
  sort: smallint().notNull(),
  /** Talent tier 1–4 (= hero level 10/15/20/25). */
  talentTier: smallint(),
}, (t) => [primaryKey({ columns: [t.heroId, t.abilityId] })]);

export const heroFacets = pgTable('hero_facets', {
  heroId: smallint().notNull().references(() => heroes.id),
  /** Facet index as reported by matches (`hero_variant` / STRATZ `variant`). */
  facetId: smallint().notNull(),
  name: text().notNull(),
  title: text(),
  description: text(),
  deprecated: boolean().notNull().default(false),
  updatedAt: updatedAt(),
}, (t) => [primaryKey({ columns: [t.heroId, t.facetId] })]);

export const items = pgTable('items', {
  id: integer().primaryKey(),
  name: text().notNull().unique(), // blink
  dname: text(),
  cost: integer(),
  qual: text(), // component, consumable, rare, epic, artifact, …
  components: text().array(),
  isRecipe: boolean().notNull().default(false),
  /** Set by ingestion when the item is seen in the neutral slot (dotaconstants has no flag for it). */
  isNeutral: boolean().notNull().default(false),
  img: text(),
  /** Active/passive effects, cooldown and notes (dotaconstants), for the guide writer. */
  info: jsonb(),
  updatedAt: updatedAt(),
});

export const clusters = pgTable('clusters', {
  id: integer().primaryKey(),
  regionId: smallint().notNull(),
  regionName: text(),
  isEu: boolean().notNull(),
});

/* ───────────────────────────── Patches ───────────────────────────── */

export const patches = pgTable('patches', {
  id: serial().primaryKey(),
  version: text().notNull().unique(), // 7.42a
  /** Gameplay version without the letter (7.42), used to group letter patches. */
  majorVersion: text().notNull(),
  releasedAt: ts().notNull(),
  notesFetchedAt: ts(),
  /** Hash of the last notes payload, so edited notes get re-imported. */
  notesHash: text(),
  firstSeenAt: ts().notNull().defaultNow(),
}, (t) => [index().on(t.releasedAt)]);

export const changeEntityType = pgEnum('change_entity_type', [
  'general', 'hero', 'ability', 'talent', 'item', 'neutral_item', 'neutral_creep',
]);
export const changeDirection = pgEnum('change_direction', ['buff', 'nerf', 'neutral', 'unknown']);

export const patchChanges = pgTable('patch_changes', {
  id: serial().primaryKey(),
  patchId: integer().notNull().references(() => patches.id, { onDelete: 'cascade' }),
  entityType: changeEntityType().notNull(),
  /** hero id, ability id or item id depending on entityType; null for general notes. */
  entityId: integer(),
  /** The hero this change belongs to (set for hero, ability and talent changes). */
  heroId: smallint(),
  section: text(), // e.g. "Global Mechanics" for general notes
  note: text().notNull(),
  indent: smallint().notNull().default(1),
  direction: changeDirection().notNull().default('unknown'),
  sort: integer().notNull(),
}, (t) => [index().on(t.patchId), index().on(t.heroId), index().on(t.entityType, t.entityId)]);

/* ───────────────────────────── Players ───────────────────────────── */

export const players = pgTable('players', {
  accountId: bigint({ mode: 'number' }).primaryKey(),
  personaName: text(),
  rankTier: smallint(),
  /** EU leaderboard rank, null when not on the leaderboard. */
  leaderboardRank: smallint(),
  leaderboardRankSource: text(), // opendota | valve_name_match
  rankCheckedAt: ts(),
  /** Last time this account appeared in an Immortal match; drives leaderboard-rank refreshes. */
  lastSeenAt: ts(),
  updatedAt: updatedAt(),
}, (t) => [index().on(t.leaderboardRank), index().on(t.lastSeenAt)]);

/* ───────────────────────────── Matches (raw, filled in Phase 2) ───────────────────────────── */

export const matches = pgTable('matches', {
  id: bigint({ mode: 'number' }).primaryKey(),
  seqNum: bigint({ mode: 'number' }).notNull(),
  startTime: ts().notNull(),
  durationS: integer().notNull(),
  clusterId: integer().notNull(),
  lobbyType: smallint().notNull(),
  gameMode: smallint().notNull(),
  radiantWin: boolean().notNull(),
  patchId: integer().references(() => patches.id),
  rankTier: smallint(),
  divinePlus: boolean().notNull().default(false),
  top1000: boolean().notNull().default(false),
  top1000Players: smallint().notNull().default(0),
  strictTop500: boolean().notNull().default(false),
  strictTop1000: boolean().notNull().default(false),
  hasLeaver: boolean().notNull().default(false),
  /** STRATZ has parsed the replay (positions, purchase timings, laning). */
  isParsed: boolean().notNull().default(false),
  /** STRATZ details: done when detailsFetchedAt is set; retried at nextDetailsAt until then. */
  detailsFetchedAt: ts(),
  detailsAttempts: smallint().notNull().default(0),
  nextDetailsAt: ts(),
  /** OpenDota purchase-log sample: when the match was looked up, and whether OpenDota had parsed it. */
  odCheckedAt: ts(),
  odParsed: boolean(),
  ingestedAt: ts().notNull().defaultNow(),
}, (t) => [
  index().on(t.startTime),
  index().on(t.patchId, t.divinePlus),
  index().on(t.patchId, t.top1000),
  index('matches_needs_details_idx').on(t.nextDetailsAt).where(sql`details_fetched_at is null`),
]);

export const matchPlayers = pgTable('match_players', {
  matchId: bigint({ mode: 'number' }).notNull().references(() => matches.id, { onDelete: 'cascade' }),
  slot: smallint().notNull(), // 0–4 radiant, 5–9 dire
  accountId: bigint({ mode: 'number' }),
  /** Steam showed this account id, i.e. the player's match data is public (STRATZ also fills in hidden ones). */
  accountPublic: boolean().notNull().default(false),
  heroId: smallint().notNull(),
  facetId: smallint(),
  isRadiant: boolean().notNull(),
  win: boolean().notNull(),
  kills: smallint().notNull(),
  deaths: smallint().notNull(),
  assists: smallint().notNull(),
  lastHits: smallint().notNull(),
  denies: smallint().notNull(),
  gpm: smallint().notNull(),
  xpm: smallint().notNull(),
  netWorth: integer(),
  level: smallint().notNull(),
  finalItems: integer().array().notNull(),
  backpack: integer().array(),
  neutralItem: integer(),
  leaverStatus: smallint().notNull().default(0),
  /** 1–5, from STRATZ when parsed. */
  position: smallint(),
  lane: text(), // SAFE_LANE | MID_LANE | OFF_LANE | JUNGLE | ROAMING
  laneOutcome: text(), // stomp_win | win | draw | loss | stomp_loss (STRATZ lane result)
  /** Item purchases in order (parsed matches only); purchaseTimes[i] is seconds from the horn. */
  purchaseItemIds: integer().array(),
  purchaseTimes: integer().array(),
  /**
   * The same from OpenDota's replay parse (sampled matches only). Complete, unlike STRATZ's list, which
   * misses Bottle and items newer than STRATZ's item data (e.g. 7.42's Sabatons, Skypiercer).
   */
  odPurchaseItemIds: integer().array(),
  odPurchaseTimes: integer().array(),
  /** Ability (or talent) chosen at hero level i+1, with the game time it was learned. */
  skillAbilityIds: integer().array(),
  skillTimes: integer().array(),
  /**
   * The skill order from OpenDota (sampled matches only): a fallback for when STRATZ's is missing, e.g. a
   * new hero whose abilities STRATZ reports as id 0 until it knows them.
   */
  odSkillAbilityIds: integer().array(),
  // Combat stats from STRATZ (parsed matches only; null for matches stored before they were collected).
  heroDamage: integer(),
  towerDamage: integer(),
  heroHealing: integer(),
  /** Damage to heroes by type. */
  dmgPhysical: integer(),
  dmgMagical: integer(),
  dmgPure: integer(),
  /** Disables applied to enemy heroes: count and total duration in 1/100 s (STRATZ's unit). */
  stunCount: integer(),
  stunCs: integer(),
  /** Non-stun hard disables (STRATZ's "disable": e.g. hex, silence, cyclone, disarm). */
  disableCount: integer(),
  disableCs: integer(),
  slowCount: integer(),
  slowCs: integer(),
  /** Damage to heroes in each game minute. */
  heroDamagePerMin: integer().array(),
  /** Damage to heroes by source ability / item: ids, hits and amounts at the same index. */
  abilityDmgIds: integer().array(),
  abilityDmgHits: integer().array(),
  abilityDmg: integer().array(),
  itemDmgIds: integer().array(),
  itemDmgHits: integer().array(),
  itemDmg: integer().array(),
  /** Game time (s) of each hero kill. */
  killTimes: integer().array(),
  /**
   * From OpenDota's replay parse (sampled matches only; see odCastStats in the worker's transform), per
   * ability: id, damage hits on heroes, casts aimed at an enemy hero, all casts, and the ability's
   * average level over the game from its first point on (0 = not learned, e.g. Shard-granted).
   */
  castAbilityIds: integer().array(),
  castEnemyHits: integer().array(),
  castTargeted: integer().array(),
  castCount: integer().array(),
  castAvgLevel: real().array(),
}, (t) => [
  primaryKey({ columns: [t.matchId, t.slot] }),
  index().on(t.heroId),
  index().on(t.accountId),
]);

export const matchPicksBans = pgTable('match_picks_bans', {
  matchId: bigint({ mode: 'number' }).notNull().references(() => matches.id, { onDelete: 'cascade' }),
  order: smallint().notNull(),
  heroId: smallint().notNull(),
  isPick: boolean().notNull(),
  /** Null for ranked All Pick bans (team-less ban votes). */
  isRadiant: boolean(),
}, (t) => [primaryKey({ columns: [t.matchId, t.order] }), index().on(t.heroId)]);

/**
 * EU ranked matches waiting for their rank from STRATZ. Only Divine+ matches are promoted to
 * `matches`; the rest are counted in `daily_ingest_stats` and dropped.
 */
export const pendingMatches = pgTable('pending_matches', {
  id: bigint({ mode: 'number' }).primaryKey(),
  endTime: ts().notNull(),
  /** OpenDota public_matches row (match_seq_num, start_time, duration, radiant_win, cluster, …). */
  payload: jsonb().notNull(),
  screenAttempts: smallint().notNull().default(0),
  nextScreenAt: ts().notNull(),
  /** Queued by the history backfill (screened only with spare STRATZ budget, after live matches). */
  backfill: boolean().notNull().default(false),
}, (t) => [index().on(t.nextScreenAt), index().on(t.backfill, t.nextScreenAt)]);

/** Every candidate match id seen by discovery, so below-Divine matches aren't screened twice. */
export const discoveredMatches = pgTable('discovered_matches', {
  id: bigint({ mode: 'number' }).primaryKey(),
  discoveredAt: ts().notNull().defaultNow(),
}, (t) => [index().on(t.discoveredAt)]);

/** Per-day counts of EU ranked matches by rank bucket (sample sizes and the Divine+ share). */
export const dailyIngestStats = pgTable('daily_ingest_stats', {
  day: text().notNull(), // YYYY-MM-DD (UTC)
  bucket: text().notNull(), // e.g. "rank_7x", "rank_80", "no_rank", "stratz_missing"
  n: integer().notNull().default(0),
}, (t) => [primaryKey({ columns: [t.day, t.bucket] })]);

/* ───────────────────────────── Housekeeping ───────────────────────────── */

/** Small key/value store for cursors, loop health and sync markers. */
export const syncState = pgTable('sync_state', {
  key: text().primaryKey(),
  value: jsonb().notNull(),
  updatedAt: updatedAt(),
});

/** Players followed as "big names": verified pros (OpenDota) and the EU top of the leaderboard. */
export const bigNames = pgTable('big_names', {
  accountId: bigint({ mode: 'number' }).primaryKey(),
  /** Pro name for verified pros; null for leaderboard players (never shown individually). */
  name: text(),
  team: text(),
  source: text().notNull(), // pro | leaderboard
  leaderboardRank: smallint(),
  updatedAt: updatedAt(),
});

/* ───────────────────────────── Aggregates (rebuilt by the `aggregate` job) ─────────────────────────────
 * Keys: patch = gameplay version ("7.42", letter patches merged), grp = rank group
 * ('divine_plus' | 'top1000'), position 0 = all positions, 1–5 = that position.
 * Only matches without leavers and longer than 10 minutes are counted.
 */

const aggKey = {
  patch: text().notNull(),
  grp: text().notNull(),
  heroId: smallint().notNull(),
  position: smallint().notNull(),
};

/** Matches per patch/group (pick-rate denominators). */
export const aggGroupTotals = pgTable('agg_group_totals', {
  patch: text().notNull(),
  grp: text().notNull(),
  matches: integer().notNull(),
  parsedMatches: integer().notNull(),
  updatedAt: updatedAt(),
}, (t) => [primaryKey({ columns: [t.patch, t.grp] })]);

export const aggHero = pgTable('agg_hero', {
  ...aggKey,
  games: integer().notNull(),
  wins: integer().notNull(),
  parsedGames: integer().notNull(),
  laneGames: integer().notNull(),
  laneWins: integer().notNull(),
  laneDraws: integer().notNull(),
  /** Bans are counted on the position-0 row only. */
  bans: integer().notNull().default(0),
}, (t) => [primaryKey({ columns: [t.patch, t.grp, t.heroId, t.position] })]);


/** Games and wins by game length (5-minute buckets) — baseline for item win rates. */
export const aggHeroDuration = pgTable('agg_hero_duration', {
  ...aggKey,
  bucket: smallint().notNull(), // floor(duration / 5 min)
  games: integer().notNull(),
  wins: integer().notNull(),
}, (t) => [primaryKey({ columns: [t.patch, t.grp, t.heroId, t.position, t.bucket] })]);

/** First purchase of a core item, by time slot (parsed matches). */
export const aggHeroItem = pgTable('agg_hero_item', {
  ...aggKey,
  slot: text().notNull(), // early | mid | late
  itemId: integer().notNull(),
  games: integer().notNull(),
  wins: integer().notNull(),
  medianTimeS: integer().notNull(),
}, (t) => [primaryKey({ columns: [t.patch, t.grp, t.heroId, t.position, t.slot, t.itemId] })]);

/** Complete starting-item sets (everything bought before the horn), sorted item ids. */
export const aggHeroStartSet = pgTable('agg_hero_start_set', {
  ...aggKey,
  items: integer().array().notNull(),
  games: integer().notNull(),
  wins: integer().notNull(),
}, (t) => [primaryKey({ columns: [t.patch, t.grp, t.heroId, t.position, t.items] })]);

/** Skill order for hero levels 1–10. */
export const aggHeroSkillBuild = pgTable('agg_hero_skill_build', {
  ...aggKey,
  build: integer().array().notNull(),
  games: integer().notNull(),
  wins: integer().notNull(),
}, (t) => [primaryKey({ columns: [t.patch, t.grp, t.heroId, t.position, t.build] })]);

/**
 * The top skill build (levels 1–10) continued point by point: the most common next pick among games that
 * followed it so far. games/wins: games that followed the whole order; eligible: games with that many points
 * that followed the first 10.
 */
export const aggHeroSkillPath = pgTable('agg_hero_skill_path', {
  ...aggKey,
  build: integer().array().notNull(),
  games: integer().notNull(),
  wins: integer().notNull(),
  eligible: integer().notNull(),
}, (t) => [primaryKey({ columns: [t.patch, t.grp, t.heroId, t.position] })]);

/** Sums of STRATZ combat stats per hero and position (games with them only), for role profiles. */
export const aggHeroProfile = pgTable('agg_hero_profile', {
  ...aggKey,
  /** Games with combat stats; castGames: of those, games with a cast report (disables). */
  games: integer().notNull(),
  minutes: doublePrecision().notNull(),
  castGames: integer().notNull(),
  castMinutes: doublePrecision().notNull(),
  kills: integer().notNull(),
  deaths: integer().notNull(),
  assists: integer().notNull(),
  heroDamage: doublePrecision().notNull(),
  towerDamage: doublePrecision().notNull(),
  /** Sums over games of: best minute of hero damage / the median best minute in games of the same length (5-min buckets). */
  peakIdx: doublePrecision().notNull(),
  /** The same for hero damage per minute. */
  dpmIdx: doublePrecision().notNull(),
  /** Σ enemy-hero hits × kind weight × duration^1.5 (PROFILE.disabler), and seconds of non-slow disables. */
  disableValue: doublePrecision().notNull(),
  hardDisableS: doublePrecision().notNull(),
}, (t) => [primaryKey({ columns: [t.patch, t.grp, t.heroId, t.position] })]);

/** Disable value per hero, position and ability (which abilities make a hero's disabler score). */
export const aggHeroDisable = pgTable('agg_hero_disable', {
  ...aggKey,
  abilityId: integer().notNull(),
  kind: text().notNull(),
  hits: integer().notNull(),
  seconds: doublePrecision().notNull(),
  value: doublePrecision().notNull(),
}, (t) => [primaryKey({ columns: [t.patch, t.grp, t.heroId, t.position, t.abilityId, t.kind] })]);

/** Average points in each ability at hero level 12 (shows which ability is maxed first). */
export const aggHeroAbilityPoints = pgTable('agg_hero_ability_points', {
  ...aggKey,
  abilityId: integer().notNull(),
  avgPointsAt12: real().notNull(),
  games: integer().notNull(),
}, (t) => [primaryKey({ columns: [t.patch, t.grp, t.heroId, t.position, t.abilityId] })]);

export const aggHeroTalent = pgTable('agg_hero_talent', {
  ...aggKey,
  abilityId: integer().notNull(),
  games: integer().notNull(),
  wins: integer().notNull(),
}, (t) => [primaryKey({ columns: [t.patch, t.grp, t.heroId, t.position, t.abilityId] })]);

/** Hero pairs on the same team (ally) or opposing teams (enemy), from heroId's point of view. */
export const aggHeroPair = pgTable('agg_hero_pair', {
  patch: text().notNull(),
  grp: text().notNull(),
  heroId: smallint().notNull(),
  otherHeroId: smallint().notNull(),
  relation: text().notNull(), // ally | enemy
  games: integer().notNull(),
  wins: integer().notNull(),
}, (t) => [primaryKey({ columns: [t.patch, t.grp, t.heroId, t.otherHeroId, t.relation] })]);

/** Direct lane opponents (same map lane, other team), parsed matches. */
export const aggLaneMatchup = pgTable('agg_lane_matchup', {
  ...aggKey,
  oppHeroId: smallint().notNull(),
  games: integer().notNull(),
  laneWins: integer().notNull(),
  laneDraws: integer().notNull(),
  wins: integer().notNull(),
}, (t) => [primaryKey({ columns: [t.patch, t.grp, t.heroId, t.position, t.oppHeroId] })]);

/** Matches per UTC day (trend-chart denominators). A day can belong to two patches on release day. */
export const aggGroupDaily = pgTable('agg_group_daily', {
  patch: text().notNull(),
  grp: text().notNull(),
  day: date({ mode: 'string' }).notNull(),
  matches: integer().notNull(),
}, (t) => [primaryKey({ columns: [t.patch, t.grp, t.day] })]);

/** Hero games and wins per UTC day (win-rate and pick-rate trends). */
export const aggHeroDaily = pgTable('agg_hero_daily', {
  ...aggKey,
  day: date({ mode: 'string' }).notNull(),
  games: integer().notNull(),
  wins: integer().notNull(),
}, (t) => [primaryKey({ columns: [t.patch, t.grp, t.heroId, t.position, t.day] })]);

/**
 * Big names vs everyone else in Divine+ (parsed matches): cohort = big_names | divine_plus
 * (divine_plus here excludes the big names).
 */
export const aggCohortHero = pgTable('agg_cohort_hero', {
  patch: text().notNull(),
  cohort: text().notNull(),
  heroId: smallint().notNull(),
  position: smallint().notNull(),
  games: integer().notNull(),
  wins: integer().notNull(),
  players: integer().notNull(),
}, (t) => [primaryKey({ columns: [t.patch, t.cohort, t.heroId, t.position] })]);

/** First purchase of each core item after the horn, per cohort (any time slot). */
export const aggCohortItem = pgTable('agg_cohort_item', {
  patch: text().notNull(),
  cohort: text().notNull(),
  heroId: smallint().notNull(),
  position: smallint().notNull(),
  itemId: integer().notNull(),
  games: integer().notNull(),
  medianTimeS: integer().notNull(),
}, (t) => [primaryKey({ columns: [t.patch, t.cohort, t.heroId, t.position, t.itemId] })]);

/** Generated guide per hero × position × rank group × patch. */
export const guides = pgTable('guides', {
  ...aggKey,
  sampleSize: integer().notNull(),
  lowSample: boolean().notNull(),
  data: jsonb().notNull(),
  /** Unused: the LLM text lives in guide_writeups (kept so the guide rebuild never touches it). */
  summary: text(),
  generatedAt: ts().notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.patch, t.grp, t.heroId, t.position] })]);

/**
 * LLM-written guide text. Kept apart from `guides` (rebuilt every 15 minutes) and rewritten only when
 * the guide's key data changes (inputHash).
 */
export const guideWriteups = pgTable('guide_writeups', {
  ...aggKey,
  model: text().notNull(),
  inputHash: text().notNull(),
  /** Games behind the guide when it was written. */
  sampleSize: integer().notNull(),
  writeup: jsonb().notNull(),
  createdAt: ts().notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.patch, t.grp, t.heroId, t.position] })]);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

/** Rendered guide infographics (PNG), one per written guide; re-rendered when the text or renderer changes. */
export const guideInfographics = pgTable('guide_infographics', {
  ...aggKey,
  /** 'dark' or 'light'. */
  theme: text().notNull().default('dark'),
  /** guide_writeups.created_at of the text it shows. */
  writeupAt: ts().notNull(),
  /** Renderer version (INFOGRAPHIC_VERSION) it was made with. */
  version: integer().notNull(),
  png: bytea().notNull(),
  width: integer().notNull(),
  height: integer().notNull(),
  /** Layout px past the right edge (0 = fits); > 0 means the image is cut off. */
  overflow: integer().notNull(),
  createdAt: ts().notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.patch, t.grp, t.heroId, t.position, t.theme] })]);
