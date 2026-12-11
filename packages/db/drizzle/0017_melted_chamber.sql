ALTER TABLE "ability_disables" ADD COLUMN "count_by" text DEFAULT 'damage' NOT NULL;--> statement-breakpoint
ALTER TABLE "ability_disables" ADD COLUMN "ticks" real DEFAULT 1 NOT NULL;