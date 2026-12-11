CREATE TABLE "agg_cohort_hero" (
	"patch" text NOT NULL,
	"cohort" text NOT NULL,
	"hero_id" smallint NOT NULL,
	"position" smallint NOT NULL,
	"games" integer NOT NULL,
	"wins" integer NOT NULL,
	"players" integer NOT NULL,
	CONSTRAINT "agg_cohort_hero_patch_cohort_hero_id_position_pk" PRIMARY KEY("patch","cohort","hero_id","position")
);
--> statement-breakpoint
CREATE TABLE "agg_cohort_item" (
	"patch" text NOT NULL,
	"cohort" text NOT NULL,
	"hero_id" smallint NOT NULL,
	"position" smallint NOT NULL,
	"item_id" integer NOT NULL,
	"games" integer NOT NULL,
	"median_time_s" integer NOT NULL,
	CONSTRAINT "agg_cohort_item_patch_cohort_hero_id_position_item_id_pk" PRIMARY KEY("patch","cohort","hero_id","position","item_id")
);
--> statement-breakpoint
CREATE TABLE "big_names" (
	"account_id" bigint PRIMARY KEY NOT NULL,
	"name" text,
	"team" text,
	"source" text NOT NULL,
	"leaderboard_rank" smallint,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "match_players" ADD COLUMN "account_public" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pending_matches" ADD COLUMN "backfill" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "pending_matches_backfill_next_screen_at_index" ON "pending_matches" USING btree ("backfill","next_screen_at");