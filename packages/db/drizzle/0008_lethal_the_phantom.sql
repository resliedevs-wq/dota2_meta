CREATE TABLE "guide_infographics" (
	"patch" text NOT NULL,
	"grp" text NOT NULL,
	"hero_id" smallint NOT NULL,
	"position" smallint NOT NULL,
	"writeup_at" timestamp with time zone NOT NULL,
	"version" integer NOT NULL,
	"png" "bytea" NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"overflow" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guide_infographics_patch_grp_hero_id_position_pk" PRIMARY KEY("patch","grp","hero_id","position")
);
