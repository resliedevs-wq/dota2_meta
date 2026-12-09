ALTER TABLE "guide_infographics" DROP CONSTRAINT "guide_infographics_patch_grp_hero_id_position_pk";--> statement-breakpoint
ALTER TABLE "guide_infographics" ADD COLUMN "theme" text DEFAULT 'dark' NOT NULL;--> statement-breakpoint
ALTER TABLE "guide_infographics" ADD CONSTRAINT "guide_infographics_patch_grp_hero_id_position_theme_pk" PRIMARY KEY("patch","grp","hero_id","position","theme");
