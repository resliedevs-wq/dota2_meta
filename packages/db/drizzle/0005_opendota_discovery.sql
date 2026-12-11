CREATE TABLE "discovered_matches" (
	"id" bigint PRIMARY KEY NOT NULL,
	"discovered_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "match_picks_bans" ALTER COLUMN "is_radiant" DROP NOT NULL;--> statement-breakpoint
CREATE INDEX "discovered_matches_discovered_at_index" ON "discovered_matches" USING btree ("discovered_at");