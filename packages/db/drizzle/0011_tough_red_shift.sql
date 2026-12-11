CREATE TABLE "agg_hero_skill_path" (
	"patch" text NOT NULL,
	"grp" text NOT NULL,
	"hero_id" smallint NOT NULL,
	"position" smallint NOT NULL,
	"build" integer[] NOT NULL,
	"games" integer NOT NULL,
	"wins" integer NOT NULL,
	"eligible" integer NOT NULL,
	CONSTRAINT "agg_hero_skill_path_patch_grp_hero_id_position_pk" PRIMARY KEY("patch","grp","hero_id","position")
);
--> statement-breakpoint
ALTER TABLE "match_players" ADD COLUMN "od_skill_ability_ids" integer[];