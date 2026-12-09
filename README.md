<img src="assets/icon.svg" width="64" height="64" alt="">

# dota2_meta

A private website for EU high-rank Dota 2 meta: hero guides (items in 4 time slots, skill builds,
facets, best/worst teammates and opponents), laning data and official patch tracking.

**Status:** Phase 1 (foundation) is done: database, game-data sync, patch monitor and the website shell.
Match collection (Phase 2), aggregation and guides (Phase 3) come next.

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
pnpm worker                             # optional: run the scheduler (every 15 min / 6 h)
```

API keys live in files under `./secrets/` (git-ignored), referenced by `STEAM_API_KEY_FILE` and
`STRATZ_TOKEN_FILE`.

## Deploying (VPS)

```sh
SITE_PASSWORD=… docker compose --profile app up -d --build
```

The web app listens on `127.0.0.1:3000`. Put a reverse proxy with HTTPS (e.g. Caddy) in front of it.

## Checks

`pnpm typecheck`, `pnpm test`. CI also applies migrations to a fresh Postgres, verifies the schema
matches the migrations, and builds the site.
