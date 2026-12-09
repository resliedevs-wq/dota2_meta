<img src="assets/icon.svg" width="64" height="64" alt="">

# dota2_meta

A private website for EU high-rank Dota 2 meta: hero guides (items in 4 time slots, skill builds,
facets, best/worst teammates and opponents), laning data and official patch tracking.

**Status:** Phases 1–5 done: database, game-data sync, patch monitor, website shell, the
match-collection pipeline, hourly aggregation + guide generation, the hero table and hero
guide pages, and charts (tier-list scatter, matchup heatmap, per-hero win/pick-rate trends with
patch markers). Next: production hardening (backups, raw-data retention) and LLM-written summaries.

## How match data flows

```
Steam match feed (every public match, in order)
  └─ keep EU ranked All Pick ──► pending_matches
        └─ STRATZ rank (20 matches per call) ── below Divine → counted in daily_ingest_stats, dropped
              └─ Divine+ ──► matches + match_players (items, skill build, bans from Steam)
                    └─ ~45 min later: STRATZ details (positions, lanes, lane results, timed purchases,
                       account ids); retried while the replay isn't parsed yet
                          └─ Immortal matches: players ──► OpenDota leaderboard rank (every 30 min)
                                └─ Top 1000 flag = ≥5 of 10 players in the EU top 1000
```

The `/status` page shows how far behind each step is.

## Guides

Every hour the `aggregate` job rebuilds summary tables for the current patch (letter patches merged)
and both rank groups, then writes one guide per hero × position × rank group to `guides`:

- **Items** in four slots: starting sets (before 0:00), then the first purchase of each core item in
  early (0–15 min), mid (15–30) and late (30+). Ranked by how often they're bought; the win rate is
  compared with the hero's win rate in games that lasted at least as long.
- **Skills**: most common order for levels 1–10, which ability is maxed first, talent pick rates.
- **Teammates / opponents**: win rate together vs. what both heroes' own win rates predict,
  pulled toward zero for small samples.
- **Laning**: lane win rate and the easiest/hardest direct lane opponents.

Positions get their own guide when ≥10% of the hero's games are played there. Guides below 200
games (50 in Top 1000) are flagged as small samples. The written summary is a placeholder for now.

## Charts

- **Tier list** (`/tier-list`): win rate × pick rate, one dot per hero; hollow dots are small samples.
- **Matchups** (`/matchups`): hero × hero heatmap of counters or synergy. Each cell is the row
  hero's win rate with/against the column hero minus what both heroes' overall win rates predict,
  shrunk toward zero for small samples (blue = better, red = worse, gray = no clear effect).
- **Trends** (hero pages): win rate and pick rate per day (3-day rolling) for the last 60 days, with
  patch releases marked. Built from `agg_hero_daily` / `agg_group_daily`.

Charts are hand-written SVG/canvas React components (`apps/web/src/components/charts`) using a
colour-blind-checked palette.

## Layout

| Path | What |
|---|---|
| `apps/web` | Next.js site (password-protected, not indexed by search engines) |
| `apps/worker` | Background jobs, scheduled with pg-boss (queue stored in Postgres) |
| `packages/db` | Drizzle schema, migrations, DB client |
| `packages/shared` | Shared rules: EU regions, rank groups, item time slots |

## Data sources

- **Steam Web API** for match discovery (every public match, filtered to EU servers)
- **STRATZ** for match rank, positions, item purchase timings, skill order and laning
- **OpenDota** for players' EU leaderboard rank
- **dotaconstants** for heroes, items, abilities, facets and server regions
- **dota2.com datafeed** for official patch notes

## Rank groups

- **Divine+**: match rank Divine 1 or higher
- **Top 1000**: at least 5 of 10 players in the EU leaderboard top 1000

EU means the EU West, Stockholm, Vienna and Warsaw server regions.

## Running locally

```sh
pnpm install
cp .env.example .env                    # then edit values
docker compose up -d db                 # Postgres on localhost:5432
export DATABASE_URL=postgres://dota:dota@localhost:5432/dota_meta
pnpm db:migrate
pnpm job sync-constants                 # heroes, items, abilities, facets, clusters
pnpm job patch-watch                    # imports all official patch notes (~2 min the first time)
pnpm dev:web                            # http://localhost:3000
pnpm worker                             # scheduler + ingestion loops (needs the API keys)
pnpm job loop:steam-ingest 3            # or run a few iterations of one loop by hand
```

API keys live in files under `./secrets/` (git-ignored), referenced by `STEAM_API_KEY_FILE` and
`STRATZ_TOKEN_FILE`.

## Deploying (VPS)

```sh
SITE_PASSWORD=… docker compose --profile app up -d --build
```

The web app listens on `127.0.0.1:3000` by default. To share it on your Tailscale network only,
set `WEB_BIND=<this machine's tailscale IP>` in `.env` (or keep 127.0.0.1 and use `tailscale serve`).

The containers run as uid 1000, so the key files need `chown 1000:1000 secrets/*` (keep them `chmod 600`).

## Checks

`pnpm typecheck`, `pnpm test`. CI also applies migrations to a fresh Postgres, verifies the schema
matches the migrations, and builds the site.
