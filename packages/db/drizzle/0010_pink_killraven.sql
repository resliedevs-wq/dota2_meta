ALTER TABLE "match_players" ADD COLUMN "od_purchase_item_ids" integer[];--> statement-breakpoint
ALTER TABLE "match_players" ADD COLUMN "od_purchase_times" integer[];--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "od_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "od_parsed" boolean;