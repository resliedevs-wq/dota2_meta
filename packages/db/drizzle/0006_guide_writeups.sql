CREATE TABLE "guide_writeups" (
	"patch" text NOT NULL,
	"grp" text NOT NULL,
	"hero_id" smallint NOT NULL,
	"position" smallint NOT NULL,
	"model" text NOT NULL,
	"input_hash" text NOT NULL,
	"sample_size" integer NOT NULL,
	"writeup" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guide_writeups_patch_grp_hero_id_position_pk" PRIMARY KEY("patch","grp","hero_id","position")
);
--> statement-breakpoint
ALTER TABLE "abilities" ADD COLUMN "info" jsonb;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "info" jsonb;