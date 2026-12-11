CREATE TABLE "daily_ingest_stats" (
	"day" text NOT NULL,
	"bucket" text NOT NULL,
	"n" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "daily_ingest_stats_day_bucket_pk" PRIMARY KEY("day","bucket")
);
--> statement-breakpoint
CREATE TABLE "match_picks_bans" (
	"match_id" bigint NOT NULL,
	"order" smallint NOT NULL,
	"hero_id" smallint NOT NULL,
	"is_pick" boolean NOT NULL,
	"is_radiant" boolean NOT NULL,
	CONSTRAINT "match_picks_bans_match_id_order_pk" PRIMARY KEY("match_id","order")
);
--> statement-breakpoint
CREATE TABLE "pending_matches" (
	"id" bigint PRIMARY KEY NOT NULL,
	"end_time" timestamp with time zone NOT NULL,
	"payload" jsonb NOT NULL,
	"screen_attempts" smallint DEFAULT 0 NOT NULL,
	"next_screen_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "player_ability_upgrades" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "player_item_purchases" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "player_ability_upgrades" CASCADE;--> statement-breakpoint
DROP TABLE "player_item_purchases" CASCADE;--> statement-breakpoint
DROP INDEX "matches_needs_details_idx";--> statement-breakpoint
ALTER TABLE "match_players" ADD COLUMN "purchase_item_ids" integer[];--> statement-breakpoint
ALTER TABLE "match_players" ADD COLUMN "purchase_times" integer[];--> statement-breakpoint
ALTER TABLE "match_players" ADD COLUMN "skill_ability_ids" integer[];--> statement-breakpoint
ALTER TABLE "match_players" ADD COLUMN "skill_times" integer[];--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "details_attempts" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "next_details_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "last_seen_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "match_picks_bans" ADD CONSTRAINT "match_picks_bans_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "match_picks_bans_hero_id_index" ON "match_picks_bans" USING btree ("hero_id");--> statement-breakpoint
CREATE INDEX "pending_matches_next_screen_at_index" ON "pending_matches" USING btree ("next_screen_at");--> statement-breakpoint
CREATE INDEX "players_last_seen_at_index" ON "players" USING btree ("last_seen_at");--> statement-breakpoint
CREATE INDEX "matches_needs_details_idx" ON "matches" USING btree ("next_details_at") WHERE details_fetched_at is null;