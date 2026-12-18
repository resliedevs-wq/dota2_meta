<img src="assets/icon.svg" width="64" height="64" alt="">

# dota2_meta

A private website for EU high-rank Dota 2 meta: hero guides (items in 4 time slots, skill builds,
facets, best/worst teammates and opponents), laning data and official patch tracking.

**Status:** Phases 1–6 done: database, game-data sync, patch monitor, website shell, the
match-collection pipeline, aggregation + guide generation every 15 minutes, the hero table and hero
guide pages, charts (tier-list scatter, matchup heatmap, per-hero trends with patch markers), and
operations (nightly backups, raw-data retention, a stall watchdog). Each guide also has LLM-written text (summary, item roadmap, skill route, combos).

## How match data flows

```
OpenDota public match list (every 10 min, last 4 h)
  └─ EU ranked All Pick with average rank ≥ Legend (keeps every Divine+ match) ──► pending_matches
        └─ STRATZ rank (100 matches per call) ── below Divine → counted in daily_ingest_stats, dropped
              └─ Divine+ ──► matches
                    └─ ~45 min later: full STRATZ match (50 per call): players, items, skill build,
                       picks/bans, and once parsed: positions, lanes, lane results, timed purchases
                          └─ Immortal matches: players ──► OpenDota leaderboard rank (every 30 min)
                                └─ Top 1000 flag = ≥5 of 10 players in the EU top 1000
```

**History backfill.** On first start the worker plans a backfill from the newest patch release
(e.g. 7.42a) up to now. It reads one hour of OpenDota's match list at a time, newest first, and
those matches are ranked and fetched only with spare STRATZ budget, after live games. Progress is
on `/status`. To run it again (e.g. after a new patch), delete the `backfill` row in `sync_state`
and restart the worker.

**Why not Steam's match feed?** We started with Steam's `GetMatchHistoryBySequenceNum` (every public
match in the world, ~150k/hour at peak). Its rate limiting allowed ~78k/hour, so live collection fell
behind every afternoon. OpenDota already indexes that feed; asking it only for EU high-rank
candidates is ~30× less data.

The `/status` page shows how far behind each step is.

## Guides

Every 15 minutes the `aggregate` job rebuilds summary tables for the current patch (letter patches merged)
and both rank groups, then writes one guide per hero × position × rank group to `guides`:

- **Items** in four slots: starting sets (before 0:00), then the first purchase of each core item in
  early (0–15 min), mid (15–30) and late (30+). Ranked by how often they're bought; the win rate is
  compared with the hero's win rate in games that lasted at least as long.
  Source: STRATZ's purchase list misses Bottle, Aghanim's Shard (mostly) and items newer than its item
  data (7.42's Sabatons, Skypiercer, …). The `od-purchases` loop therefore looks up a sample of Divine+
  matches on OpenDota (2–12 days old; OpenDota has parsed about 60% of them) and stores their complete
  purchase logs. It uses free calls while more are left today than discovery, the backfill and leaderboard
  lookups still need (~2,000 spare a day), then up to `OPENDOTA_PURCHASES_PAID_DAILY` (1,000 ≈ $0.10)
  paid ones; 0 = free only. Once a group has
  `ITEM_OD_MIN_MATCHES` (15,000 ≈ 150 games for the median hero role) OpenDota-parsed matches in the patch, its item timings and starting sets
  come only from those; until then from STRATZ. The status page shows the active source. The Pros
  comparison stays on STRATZ. `OD_CATCHUP_CALLS=10000 pnpm job od-catchup` starts a one-off catch-up:
  that many paid lookups (≈ $1; the amount is required) as fast as the client allows, past the daily
  limits; it stops by itself when spent. It's CLI-only: the worker never runs it. Preview the picks from the sample next to the live ones:
  `npx tsx src/writer/picksPreview.ts <heroId>:<position> … --od`.
- **Skills**: most common order for levels 1–10, which ability is maxed first, talent pick rates.
- **Teammates / opponents**: win rate together vs. what both heroes' own win rates predict,
  pulled toward zero for small samples.
- **Laning**: lane win rate and the easiest/hardest direct lane opponents.

Positions get their own guide when ≥10% of the hero's games are played there. Guides below 200
games (50 in Top 1000) are flagged as small samples.

## OpenDota quota

Discovery uses OpenDota's free tier (3,000 calls/day per IP, resets 00:00 UTC): live discovery first
(~150 calls/day), then the history backfill, then leaderboard lookups (`OPENDOTA_DAILY_BUDGET`, default
800; this server sets 0 since the Top 1000 group is hidden: OpenDota rarely knows a player's leaderboard
rank, so the lookups found too few). Every free call left goes to the purchase-log sample. Optional paid overflow: put a key in `secrets/opendota_key` and the
worker adds it only after the free quota is spent, up to `OPENDOTA_PAID_DAILY_MAX` (4,000 ≈ $0.40) paid
calls per day; leaderboard lookups never use it. The purchase-log sample (see Guides) needs it: about
1,000 paid calls a day (≈ $3/month) on top of spare free calls. Delete the file and restart the worker
to turn the paid calls off.

## Written guides

The `write-guides` job (at :20 and :50) sends each guide's data — abilities and item effects from
dotaconstants, Aghanim's upgrades, the hero's patch changes, skill/talent/item stats, teammates and
opponents — to an OpenAI-compatible gateway (local magpie, model `codex/gpt-6.2-sol`) and stores the
structured answer in `guide_writeups`. The choices are made by script, so the same numbers always give
the same advice; the model only writes the text (summary, a reason per item and talent, situational
triggers, basic/advanced combos), and its answer is rebuilt around the fixed picks
(`src/writer/picks.ts`, `PICK_RULES`):

- start: the most common starting set; max order: by points at level 12; talents: most picked per tier.
- early / mid / late: up to 3 items each with ≥25% / 20% / 8% of games (first bought in that phase),
  the most bought first, shown in buy order. Late takes finished items only. A component is dropped when
  the item built from it is bought about as often in the same phase. Win rate never demotes a popular
  item; it only drops a minority item (<50%) that loses 5+ points.
- Aghanim's Shard never takes one of those slots: bought in ≥20% of games, it's a 4th item in the phase
  most players buy it.
- situational: up to 3 finished items (1–40% of games, not losing 2+ points), Gem of True Sight when
  2%+ of games end with one, and Divine Rapier whenever anyone builds it.

Preview the picks without the LLM: `npx tsx src/writer/picksPreview.ts <heroId>:<position> …` (in
`apps/worker`).

A guide is written once, then rewritten only when its picks change — starting set, items of each
phase and situational (as sets: a change in buy order doesn't count), Gem, max order or a talent —
and the old text is at least `WRITEUP_MIN_AGE_DAYS` (7) old. A `WRITER_VERSION` bump counts as a change.
Limits: `WRITEUP_PER_RUN` (20), `WRITEUP_DAILY_LIMIT` (50); usage is in `sync_state` key `writer` (about
2.5k prompt + 1.2k completion tokens per guide). A full rewrite now:
`WRITEUP_FORCE=1 WRITEUP_PER_RUN=400 pnpm job write-guides` (ignores the age and daily limits).
Preview the prompt for one guide with
`pnpm --filter @dm/worker exec tsx src/writer/preview.ts <heroId> [position]`.

Only role guides get text (the all-roles guide is a fallback for a hero without any), and hero pages
open on the hero's most-played role. Situational items must be finished (nothing builds from them) and
cost 1,000+ gold; exceptions: Blink, Scepter, Force Staff, Eul's, Orchid, Atos, Shadow Blade, Mekansm
and Travel/Arcane/Phase Boots. Gem is always allowed. Besides the six most-bought items per phase, each
guide keeps rarer items (1%+ of games) as situational candidates; Divine Rapier is always included
when it is one.

The image icon in a hero's How to play card ("Generate infographics") shows, in the page,
`/heroes/<slug>/infographic?grp=&pos=`: a 2400 px PNG of the written guide, the hero's Aghanim's
Scepter/Shard upgrades and its abilities. The renderer is `packages/infographic` (satori lays it out at
1200 px, sharp rasterizes at 2×; Inter font, OFL). After every `write-guides` run the worker renders the
images (dark and light, following the site theme when opened) of new or rewritten guides into
`guide_infographics` (`INFOGRAPHIC_PER_RUN`, 60 guides); the route
serves the stored PNG, or renders and stores it if it's missing. Bump `INFOGRAPHIC_VERSION` after a layout
change and everything is re-rendered over the next runs (`pnpm job render-infographics` to do it now).
Each render records `overflow`, the px past the right edge; the job logs any image that is cut off.

The worker container uses host networking because the gateway listens on loopback only; it reads a
gateway key restricted to the writer model from `secrets/llm_key`
(`magpie gateway-key add dota2-meta-writer`, then `magpie gateway-key models <id> codex/gpt-6.2-sol`).

## Pros

`/big-names` follows verified pros (OpenDota's pro directory, refreshed daily) plus EU top-100
leaderboard players. We already store every EU Divine+ game, so their EU games are all there. Per hero
(and position), the share of games in which each core item is bought is compared between big names
and the rest of Divine+ with Fisher's exact test. A difference is shown when it's at least 10 points
and survives a Benjamini–Hochberg correction across all hero × item tests (5% false-discovery
rate). A hero is compared only once ≥3 different big names played it ≥10 times. Hero pages show the
same comparison as a chart.

Only verified pros whose match data is public on Steam are listed by name. Hidden profiles and
leaderboard-only players count toward the numbers but are never shown individually.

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

- **OpenDota** for match discovery (explorer SQL over its public match list), players' EU
  leaderboard rank, and the verified-pro directory
- **STRATZ** for match rank and the match itself: players, items, purchase timings, skill order,
  picks/bans, positions and laning
- **OpenDota** match details for a sample of matches: complete purchase logs (see Guides)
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
pnpm job loop:discover 1                # or run a few iterations of one loop by hand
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

### Operations

| What | How |
|---|---|
| Backups | The `backup` service runs `pg_dump` nightly at 03:20 UTC into `./backups/` (git-ignored) and keeps 7 daily + 4 weekly (Sunday) dumps. `docker compose run --rm backup now` takes one immediately. **Copy `./backups/` off the machine** (rclone, rsync, …) — a dead disk takes both. |
| Restore | `ops/restore.sh backups/dota_meta-YYYY-MM-DD.dump` (stops worker and web, replaces all data, starts them again). |
| Site dump | Each nightly backup also writes `./backups/site/latest.dump` (~25 MB, newest 3 dated copies kept): everything the pages read, without raw match data. `docker compose run --rm backup site` takes one now. See *Serving a copy elsewhere* below. |
| Retention | The daily `prune` job (03:40 UTC) deletes per-match rows of all but the newest `RAW_KEEP_PATCHES` gameplay patches (default 2). Aggregates, guides and trends of older patches stay. Players not seen in an Immortal match for 90 days are forgotten. Raw data grows roughly 4–5 GB per month at full volume. |
| Alerts | The `watchdog` job (every 10 min) reports a loop that hasn't completed for 20 min, or no new EU match found for 3 h, once when it starts and once when it recovers. It logs these, and posts them to Discord when `DISCORD_WEBHOOK_URL` is set (as are new patches). |
| Logs | `docker compose logs -f worker`; each container keeps at most 5 × 10 MB of logs. |
| Update | `git pull && docker compose --profile app up -d --build` (the worker applies migrations on start). |
| Pipeline health | The `/status` page. |

### Serving a copy elsewhere

Another machine can serve the site from the site dump, with no API keys and no data collection:

1. Install Docker, clone this repo, and create `.env` with `SITE_PASSWORD=…` (and `WEB_BIND=…` to listen beyond localhost).
2. Copy the dump over, e.g. `scp main-server:dota2-meta/backups/site/latest.dump .`
3. `ops/serve-dump.sh latest.dump` restores it, starts the site, then renders the guide infographics
   (not in the dump; ~20 min the first time, only rewritten guides on later loads; a page opened before
   then renders its image on first view).

To refresh daily, copy the new dump and run `ops/serve-dump.sh latest.dump --yes` (e.g. from cron after
05:00 UTC; it is written once the full backup is done, around 04:30); the site keeps serving the old data until the new data is in. Keep the repo on the same
commit as the main server so the schema matches. Never start the worker there: the dump has no raw
matches, so its aggregation would overwrite the stats.

## Checks

`pnpm typecheck`, `pnpm test`. CI also applies migrations to a fresh Postgres, verifies the schema
matches the migrations, and builds the site.
