CREATE TABLE "agg_group_daily" (
	"patch" text NOT NULL,
	"grp" text NOT NULL,
	"day" date NOT NULL,
	"matches" integer NOT NULL,
	CONSTRAINT "agg_group_daily_patch_grp_day_pk" PRIMARY KEY("patch","grp","day")
);
--> statement-breakpoint
CREATE TABLE "agg_hero_daily" (
	"patch" text NOT NULL,
	"grp" text NOT NULL,
	"hero_id" smallint NOT NULL,
	"position" smallint NOT NULL,
	"day" date NOT NULL,
	"games" integer NOT NULL,
	"wins" integer NOT NULL,
	CONSTRAINT "agg_hero_daily_patch_grp_hero_id_position_day_pk" PRIMARY KEY("patch","grp","hero_id","position","day")
);
