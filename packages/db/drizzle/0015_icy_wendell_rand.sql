CREATE TABLE "ability_disables" (
	"ability_id" integer NOT NULL,
	"kind" text NOT NULL,
	"ability_name" text NOT NULL,
	"durations" real[] NOT NULL,
	"slow_pct" real[],
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ability_disables_ability_id_kind_pk" PRIMARY KEY("ability_id","kind")
);
--> statement-breakpoint
CREATE TABLE "agg_hero_disable" (
	"patch" text NOT NULL,
	"grp" text NOT NULL,
	"hero_id" smallint NOT NULL,
	"position" smallint NOT NULL,
	"ability_id" integer NOT NULL,
	"kind" text NOT NULL,
	"hits" integer NOT NULL,
	"seconds" double precision NOT NULL,
	"value" double precision NOT NULL,
	CONSTRAINT "agg_hero_disable_patch_grp_hero_id_position_ability_id_kind_pk" PRIMARY KEY("patch","grp","hero_id","position","ability_id","kind")
);
--> statement-breakpoint
CREATE TABLE "agg_hero_profile" (
	"patch" text NOT NULL,
	"grp" text NOT NULL,
	"hero_id" smallint NOT NULL,
	"position" smallint NOT NULL,
	"games" integer NOT NULL,
	"minutes" double precision NOT NULL,
	"cast_games" integer NOT NULL,
	"cast_minutes" double precision NOT NULL,
	"kills" integer NOT NULL,
	"deaths" integer NOT NULL,
	"assists" integer NOT NULL,
	"hero_damage" double precision NOT NULL,
	"tower_damage" double precision NOT NULL,
	"peak_idx" double precision NOT NULL,
	"dpm_idx" double precision NOT NULL,
	"disable_value" double precision NOT NULL,
	"hard_disable_s" double precision NOT NULL,
	CONSTRAINT "agg_hero_profile_patch_grp_hero_id_position_pk" PRIMARY KEY("patch","grp","hero_id","position")
);
