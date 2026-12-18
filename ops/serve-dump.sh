#!/usr/bin/env bash
# Serve the site on another machine from a site dump (backups/site/latest.dump on the main server).
# Needs only this repo, Docker, and a .env with SITE_PASSWORD (WEB_BIND to publish beyond localhost).
# Runs the database and the web app only: no collection, no API keys, no LLM.
#   ops/serve-dump.sh path/to/latest.dump        (asks before replacing the data)
#   ops/serve-dump.sh path/to/latest.dump --yes  (for a cron job that loads each new dump)
#
# Never start the worker on such a machine: the dump has no raw match data, so the worker's
# aggregation would overwrite the stats with near-empty ones.
set -euo pipefail
cd "$(dirname "$0")/.."
file=${1:?usage: ops/serve-dump.sh <site dump> [--yes]}
[[ -f "$file" ]] || { echo "no such file: $file" >&2; exit 1; }
grep -q '^SITE_PASSWORD=.' .env 2>/dev/null || echo "warning: SITE_PASSWORD is not set in .env; the site will answer 503 until it is" >&2

if [[ -n "$(docker compose --profile app ps -q worker 2>/dev/null)" ]]; then
  echo "A worker is running here: this machine collects data. Use ops/restore.sh for full backups instead." >&2
  exit 1
fi
if [[ "${2:-}" != "--yes" ]]; then
  read -r -p "This replaces ALL data in dota_meta with $file. Type 'serve' to continue: " ok
  [[ "$ok" == "serve" ]] || exit 1
fi

psql() { docker compose exec -T db psql -q -U dota -d dota_meta -v ON_ERROR_STOP=1 "$@"; }

docker compose up -d --wait db
docker compose --profile app build web worker

# Keep the images rendered from the previous dump: only guides rewritten since then need new ones.
psql -c "
  set client_min_messages = warning;
  drop schema if exists serve_keep cascade;
  create schema serve_keep;
  do \$\$ begin
    if to_regclass('public.guide_infographics') is not null then
      create table serve_keep.guide_infographics as select * from public.guide_infographics;
    end if;
  end \$\$;"

# One transaction: the site (if already running) keeps the old data until the new data is in.
echo "[serve] restoring $file"
docker compose exec -T db pg_restore -U dota -d dota_meta --clean --if-exists --no-owner --single-transaction < "$file"
# The followed pros' match rows travel in a side schema (see ops/backup.sh).
psql -c "
  set client_min_messages = warning;
  insert into public.match_players select * from site_dump.match_players;
  drop schema site_dump cascade;
  do \$\$ begin
    if to_regclass('serve_keep.guide_infographics') is not null then
      insert into public.guide_infographics select * from serve_keep.guide_infographics;
    end if;
  exception when others then raise warning 'previous infographics not reused (%), rendering all', sqlerrm;
  end \$\$;
  drop schema serve_keep cascade;"

docker compose --profile app up -d --force-recreate web
echo "[serve] site is up on port 3000 (WEB_BIND in .env sets the address it listens on)"

# The infographic PNGs are not in the dump. The site renders a missing one on first view (~2 s);
# this renders them all ahead of time (same renderer, same image): ~20 minutes on a first load,
# only the rewritten guides' on later loads.
echo "[serve] pre-rendering infographics (the site is already serving)"
docker compose --profile app run --rm --no-deps \
  -e STRATZ_TOKEN_FILE= -e OPENDOTA_API_KEY_FILE= -e LLM_API_KEY_FILE= -e INFOGRAPHIC_PER_RUN=100000 \
  worker sh -c 'cd /app/apps/worker && exec ./node_modules/.bin/tsx src/cli.ts render-infographics'
echo "[serve] done"
