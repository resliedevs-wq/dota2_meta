CREATE TYPE "public"."change_direction" AS ENUM('buff', 'nerf', 'neutral', 'unknown');--> statement-breakpoint
CREATE TYPE "public"."change_entity_type" AS ENUM('general', 'hero', 'ability', 'talent', 'item', 'neutral_item', 'neutral_creep');--> statement-breakpoint
CREATE TABLE "abilities" (
	"id" integer PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"dname" text,
	"is_talent" boolean DEFAULT false NOT NULL,
	"img" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "abilities_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "clusters" (
	"id" integer PRIMARY KEY NOT NULL,
	"region_id" smallint NOT NULL,
	"region_name" text,
	"is_eu" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hero_abilities" (
	"hero_id" smallint NOT NULL,
	"ability_id" integer NOT NULL,
	"kind" text NOT NULL,
	"sort" smallint NOT NULL,
	"talent_tier" smallint,
	CONSTRAINT "hero_abilities_hero_id_ability_id_pk" PRIMARY KEY("hero_id","ability_id")
);
--> statement-breakpoint
CREATE TABLE "hero_facets" (
	"hero_id" smallint NOT NULL,
	"facet_id" smallint NOT NULL,
	"name" text NOT NULL,
	"title" text,
	"description" text,
	"deprecated" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hero_facets_hero_id_facet_id_pk" PRIMARY KEY("hero_id","facet_id")
);
--> statement-breakpoint
CREATE TABLE "heroes" (
	"id" smallint PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"localized_name" text NOT NULL,
	"primary_attr" text NOT NULL,
	"attack_type" text NOT NULL,
	"roles" text[] DEFAULT '{}'::text[] NOT NULL,
	"img" text,
	"icon" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "heroes_name_unique" UNIQUE("name"),
	CONSTRAINT "heroes_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "items" (
	"id" integer PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"dname" text,
	"cost" integer,
	"qual" text,
	"components" text[],
	"is_recipe" boolean DEFAULT false NOT NULL,
	"is_neutral" boolean DEFAULT false NOT NULL,
	"img" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "items_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "match_players" (
	"match_id" bigint NOT NULL,
	"slot" smallint NOT NULL,
	"account_id" bigint,
	"hero_id" smallint NOT NULL,
	"facet_id" smallint,
	"is_radiant" boolean NOT NULL,
	"win" boolean NOT NULL,
	"kills" smallint NOT NULL,
	"deaths" smallint NOT NULL,
	"assists" smallint NOT NULL,
	"last_hits" smallint NOT NULL,
	"denies" smallint NOT NULL,
	"gpm" smallint NOT NULL,
	"xpm" smallint NOT NULL,
	"net_worth" integer,
	"level" smallint NOT NULL,
	"final_items" integer[] NOT NULL,
	"backpack" integer[],
	"neutral_item" integer,
	"leaver_status" smallint DEFAULT 0 NOT NULL,
	"position" smallint,
	"lane" text,
	"lane_outcome" text,
	CONSTRAINT "match_players_match_id_slot_pk" PRIMARY KEY("match_id","slot")
);
--> statement-breakpoint
CREATE TABLE "matches" (
	"id" bigint PRIMARY KEY NOT NULL,
	"seq_num" bigint NOT NULL,
	"start_time" timestamp with time zone NOT NULL,
	"duration_s" integer NOT NULL,
	"cluster_id" integer NOT NULL,
	"lobby_type" smallint NOT NULL,
	"game_mode" smallint NOT NULL,
	"radiant_win" boolean NOT NULL,
	"patch_id" integer,
	"rank_tier" smallint,
	"divine_plus" boolean DEFAULT false NOT NULL,
	"top1000" boolean DEFAULT false NOT NULL,
	"top1000_players" smallint DEFAULT 0 NOT NULL,
	"strict_top500" boolean DEFAULT false NOT NULL,
	"strict_top1000" boolean DEFAULT false NOT NULL,
	"has_leaver" boolean DEFAULT false NOT NULL,
	"is_parsed" boolean DEFAULT false NOT NULL,
	"details_fetched_at" timestamp with time zone,
	"ingested_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "patch_changes" (
	"id" serial PRIMARY KEY NOT NULL,
	"patch_id" integer NOT NULL,
	"entity_type" "change_entity_type" NOT NULL,
	"entity_id" integer,
	"hero_id" smallint,
	"section" text,
	"note" text NOT NULL,
	"indent" smallint DEFAULT 1 NOT NULL,
	"direction" "change_direction" DEFAULT 'unknown' NOT NULL,
	"sort" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "patches" (
	"id" serial PRIMARY KEY NOT NULL,
	"version" text NOT NULL,
	"major_version" text NOT NULL,
	"released_at" timestamp with time zone NOT NULL,
	"notes_fetched_at" timestamp with time zone,
	"notes_hash" text,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "patches_version_unique" UNIQUE("version")
);
--> statement-breakpoint
CREATE TABLE "player_ability_upgrades" (
	"match_id" bigint NOT NULL,
	"slot" smallint NOT NULL,
	"level" smallint NOT NULL,
	"ability_id" integer NOT NULL,
	"time_s" integer,
	CONSTRAINT "player_ability_upgrades_match_id_slot_level_pk" PRIMARY KEY("match_id","slot","level")
);
--> statement-breakpoint
CREATE TABLE "player_item_purchases" (
	"match_id" bigint NOT NULL,
	"slot" smallint NOT NULL,
	"seq" smallint NOT NULL,
	"item_id" integer NOT NULL,
	"time_s" integer NOT NULL,
	CONSTRAINT "player_item_purchases_match_id_slot_seq_pk" PRIMARY KEY("match_id","slot","seq")
);
--> statement-breakpoint
CREATE TABLE "players" (
	"account_id" bigint PRIMARY KEY NOT NULL,
	"persona_name" text,
	"rank_tier" smallint,
	"leaderboard_rank" smallint,
	"leaderboard_rank_source" text,
	"rank_checked_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_state" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hero_abilities" ADD CONSTRAINT "hero_abilities_hero_id_heroes_id_fk" FOREIGN KEY ("hero_id") REFERENCES "public"."heroes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hero_abilities" ADD CONSTRAINT "hero_abilities_ability_id_abilities_id_fk" FOREIGN KEY ("ability_id") REFERENCES "public"."abilities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hero_facets" ADD CONSTRAINT "hero_facets_hero_id_heroes_id_fk" FOREIGN KEY ("hero_id") REFERENCES "public"."heroes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_players" ADD CONSTRAINT "match_players_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_patch_id_patches_id_fk" FOREIGN KEY ("patch_id") REFERENCES "public"."patches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patch_changes" ADD CONSTRAINT "patch_changes_patch_id_patches_id_fk" FOREIGN KEY ("patch_id") REFERENCES "public"."patches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "match_players_hero_id_index" ON "match_players" USING btree ("hero_id");--> statement-breakpoint
CREATE INDEX "match_players_account_id_index" ON "match_players" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "matches_start_time_index" ON "matches" USING btree ("start_time");--> statement-breakpoint
CREATE INDEX "matches_patch_id_divine_plus_index" ON "matches" USING btree ("patch_id","divine_plus");--> statement-breakpoint
CREATE INDEX "matches_patch_id_top1000_index" ON "matches" USING btree ("patch_id","top1000");--> statement-breakpoint
CREATE INDEX "matches_needs_details_idx" ON "matches" USING btree ("start_time") WHERE details_fetched_at is null;--> statement-breakpoint
CREATE INDEX "patch_changes_patch_id_index" ON "patch_changes" USING btree ("patch_id");--> statement-breakpoint
CREATE INDEX "patch_changes_hero_id_index" ON "patch_changes" USING btree ("hero_id");--> statement-breakpoint
CREATE INDEX "patch_changes_entity_type_entity_id_index" ON "patch_changes" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "patches_released_at_index" ON "patches" USING btree ("released_at");--> statement-breakpoint
CREATE INDEX "player_item_purchases_item_id_index" ON "player_item_purchases" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "players_leaderboard_rank_index" ON "players" USING btree ("leaderboard_rank");