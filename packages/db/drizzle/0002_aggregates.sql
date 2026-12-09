CREATE TABLE "agg_group_totals" (
	"patch" text NOT NULL,
	"grp" text NOT NULL,
	"matches" integer NOT NULL,
	"parsed_matches" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agg_group_totals_patch_grp_pk" PRIMARY KEY("patch","grp")
);
--> statement-breakpoint
CREATE TABLE "agg_hero" (
	"patch" text NOT NULL,
	"grp" text NOT NULL,
	"hero_id" smallint NOT NULL,
	"position" smallint NOT NULL,
	"games" integer NOT NULL,
	"wins" integer NOT NULL,
	"parsed_games" integer NOT NULL,
	"lane_games" integer NOT NULL,
	"lane_wins" integer NOT NULL,
	"lane_draws" integer NOT NULL,
	"bans" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "agg_hero_patch_grp_hero_id_position_pk" PRIMARY KEY("patch","grp","hero_id","position")
);
--> statement-breakpoint
CREATE TABLE "agg_hero_ability_points" (
	"patch" text NOT NULL,
	"grp" text NOT NULL,
	"hero_id" smallint NOT NULL,
	"position" smallint NOT NULL,
	"ability_id" integer NOT NULL,
	"avg_points_at12" real NOT NULL,
	"games" integer NOT NULL,
	CONSTRAINT "agg_hero_ability_points_patch_grp_hero_id_position_ability_id_pk" PRIMARY KEY("patch","grp","hero_id","position","ability_id")
);
--> statement-breakpoint
CREATE TABLE "agg_hero_duration" (
	"patch" text NOT NULL,
	"grp" text NOT NULL,
	"hero_id" smallint NOT NULL,
	"position" smallint NOT NULL,
	"bucket" smallint NOT NULL,
	"games" integer NOT NULL,
	"wins" integer NOT NULL,
	CONSTRAINT "agg_hero_duration_patch_grp_hero_id_position_bucket_pk" PRIMARY KEY("patch","grp","hero_id","position","bucket")
);
--> statement-breakpoint
CREATE TABLE "agg_hero_item" (
	"patch" text NOT NULL,
	"grp" text NOT NULL,
	"hero_id" smallint NOT NULL,
	"position" smallint NOT NULL,
	"slot" text NOT NULL,
	"item_id" integer NOT NULL,
	"games" integer NOT NULL,
	"wins" integer NOT NULL,
	"median_time_s" integer NOT NULL,
	CONSTRAINT "agg_hero_item_patch_grp_hero_id_position_slot_item_id_pk" PRIMARY KEY("patch","grp","hero_id","position","slot","item_id")
);
--> statement-breakpoint
CREATE TABLE "agg_hero_pair" (
	"patch" text NOT NULL,
	"grp" text NOT NULL,
	"hero_id" smallint NOT NULL,
	"other_hero_id" smallint NOT NULL,
	"relation" text NOT NULL,
	"games" integer NOT NULL,
	"wins" integer NOT NULL,
	CONSTRAINT "agg_hero_pair_patch_grp_hero_id_other_hero_id_relation_pk" PRIMARY KEY("patch","grp","hero_id","other_hero_id","relation")
);
--> statement-breakpoint
CREATE TABLE "agg_hero_skill_build" (
	"patch" text NOT NULL,
	"grp" text NOT NULL,
	"hero_id" smallint NOT NULL,
	"position" smallint NOT NULL,
	"build" integer[] NOT NULL,
	"games" integer NOT NULL,
	"wins" integer NOT NULL,
	CONSTRAINT "agg_hero_skill_build_patch_grp_hero_id_position_build_pk" PRIMARY KEY("patch","grp","hero_id","position","build")
);
--> statement-breakpoint
CREATE TABLE "agg_hero_start_set" (
	"patch" text NOT NULL,
	"grp" text NOT NULL,
	"hero_id" smallint NOT NULL,
	"position" smallint NOT NULL,
	"items" integer[] NOT NULL,
	"games" integer NOT NULL,
	"wins" integer NOT NULL,
	CONSTRAINT "agg_hero_start_set_patch_grp_hero_id_position_items_pk" PRIMARY KEY("patch","grp","hero_id","position","items")
);
--> statement-breakpoint
CREATE TABLE "agg_hero_talent" (
	"patch" text NOT NULL,
	"grp" text NOT NULL,
	"hero_id" smallint NOT NULL,
	"position" smallint NOT NULL,
	"ability_id" integer NOT NULL,
	"games" integer NOT NULL,
	"wins" integer NOT NULL,
	CONSTRAINT "agg_hero_talent_patch_grp_hero_id_position_ability_id_pk" PRIMARY KEY("patch","grp","hero_id","position","ability_id")
);
--> statement-breakpoint
CREATE TABLE "agg_lane_matchup" (
	"patch" text NOT NULL,
	"grp" text NOT NULL,
	"hero_id" smallint NOT NULL,
	"position" smallint NOT NULL,
	"opp_hero_id" smallint NOT NULL,
	"games" integer NOT NULL,
	"lane_wins" integer NOT NULL,
	"lane_draws" integer NOT NULL,
	"wins" integer NOT NULL,
	CONSTRAINT "agg_lane_matchup_patch_grp_hero_id_position_opp_hero_id_pk" PRIMARY KEY("patch","grp","hero_id","position","opp_hero_id")
);
--> statement-breakpoint
CREATE TABLE "guides" (
	"patch" text NOT NULL,
	"grp" text NOT NULL,
	"hero_id" smallint NOT NULL,
	"position" smallint NOT NULL,
	"sample_size" integer NOT NULL,
	"low_sample" boolean NOT NULL,
	"data" jsonb NOT NULL,
	"summary" text,
	"generated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guides_patch_grp_hero_id_position_pk" PRIMARY KEY("patch","grp","hero_id","position")
);
