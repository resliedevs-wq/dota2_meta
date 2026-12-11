DROP TABLE "agg_hero_profile" CASCADE;--> statement-breakpoint
ALTER TABLE "match_players" ADD COLUMN "cast_ability_ids" integer[];--> statement-breakpoint
ALTER TABLE "match_players" ADD COLUMN "cast_enemy_hits" integer[];--> statement-breakpoint
ALTER TABLE "match_players" ADD COLUMN "cast_avg_level" real[];