import { sql } from 'drizzle-orm';
import {
  bigint, boolean, index, integer, jsonb, pgEnum, pgTable, primaryKey, serial, smallint, text, timestamp,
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
  updatedAt: updatedAt(),
});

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
  /** Ability (or talent) chosen at hero level i+1, with the game time it was learned. */
  skillAbilityIds: integer().array(),
  skillTimes: integer().array(),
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
  isRadiant: boolean().notNull(),
}, (t) => [primaryKey({ columns: [t.matchId, t.order] }), index().on(t.heroId)]);

/**
 * EU ranked matches waiting for their rank from STRATZ. Only Divine+ matches are promoted to
 * `matches`; the rest are counted in `daily_ingest_stats` and dropped.
 */
export const pendingMatches = pgTable('pending_matches', {
  id: bigint({ mode: 'number' }).primaryKey(),
  endTime: ts().notNull(),
  /** Raw Steam match object. */
  payload: jsonb().notNull(),
  screenAttempts: smallint().notNull().default(0),
  nextScreenAt: ts().notNull(),
}, (t) => [index().on(t.nextScreenAt)]);

/** Per-day counts of EU ranked matches by rank bucket (sample sizes and the Divine+ share). */
export const dailyIngestStats = pgTable('daily_ingest_stats', {
  day: text().notNull(), // YYYY-MM-DD (UTC)
  bucket: text().notNull(), // e.g. "rank_7x", "rank_80", "no_rank", "stratz_missing"
  n: integer().notNull().default(0),
}, (t) => [primaryKey({ columns: [t.day, t.bucket] })]);

/* ───────────────────────────── Housekeeping ───────────────────────────── */

/** Small key/value store for cursors (e.g. last Steam sequence number) and sync markers. */
export const syncState = pgTable('sync_state', {
  key: text().primaryKey(),
  value: jsonb().notNull(),
  updatedAt: updatedAt(),
});
