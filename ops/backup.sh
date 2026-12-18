#!/usr/bin/env bash
# Nightly pg_dump of the whole database into /backups (run by the `backup` compose service).
#   docker compose run --rm backup now    → take both dumps immediately and exit
#   docker compose run --rm backup site   → take only the site dump immediately and exit
# Keeps the newest KEEP_DAILY dumps plus KEEP_WEEKLY older Sunday dumps.
#
# Also writes a much smaller *site dump* into /backups/site (newest SITE_KEEP kept, plus latest.dump):
# everything the web pages read, without the raw match data and job queue. Serve it on another machine
# with ops/serve-dump.sh. Left out: match_players (except the followed pros' rows, which the Pros page
# lists), match_picks_bans, discovered/pending matches, the pg-boss queue, and the infographic PNGs
# (serve-dump.sh renders them again from the guides in the dump).
set -euo pipefail

BACKUP_DIR=${BACKUP_DIR:-/backups}
BACKUP_AT=${BACKUP_AT:-03:20}   # UTC
KEEP_DAILY=${KEEP_DAILY:-7}
KEEP_WEEKLY=${KEEP_WEEKLY:-4}
SITE_KEEP=${SITE_KEEP:-3}

take_backup() {
  local name="dota_meta-$(date -u +%Y-%m-%d).dump"
  pg_dump --format=custom --compress=6 --file="$BACKUP_DIR/.$name.tmp"
  mv "$BACKUP_DIR/.$name.tmp" "$BACKUP_DIR/$name"
  echo "[backup] wrote $name ($(du -h "$BACKUP_DIR/$name" | cut -f1))"
  rotate
}

take_site_dump() {
  local dir="$BACKUP_DIR/site" name="dota_meta-site-$(date -u +%Y-%m-%d).dump"
  mkdir -p "$dir"
  # The pros' rows go into a side schema that the dump carries; serve-dump.sh moves them back.
  psql -q -v ON_ERROR_STOP=1 <<'SQL'
set client_min_messages = warning;
drop schema if exists site_dump cascade;
create schema site_dump;
create table site_dump.match_players as
  select mp.* from match_players mp where mp.account_id in (select account_id from big_names);
SQL
  pg_dump --format=custom --compress=6 --exclude-schema=pgboss \
    --exclude-table-data=public.match_players --exclude-table-data=public.match_picks_bans \
    --exclude-table-data=public.discovered_matches --exclude-table-data=public.pending_matches \
    --exclude-table-data=public.guide_infographics \
    --file="$dir/.$name.tmp"
  psql -q -c 'set client_min_messages = warning; drop schema site_dump cascade'
  mv "$dir/.$name.tmp" "$dir/$name"
  ln -f "$dir/$name" "$dir/latest.dump"
  echo "[backup] wrote site/$name ($(du -h "$dir/$name" | cut -f1))"
  local old
  mapfile -t old < <(ls -1 "$dir"/dota_meta-site-*.dump 2>/dev/null | sort -r | tail -n +$((SITE_KEEP + 1)))
  for f in "${old[@]}"; do rm -f -- "$f"; echo "[backup] removed site/$(basename "$f")"; done
}

rotate() {
  local all keep=() weekly=0
  mapfile -t all < <(ls -1 "$BACKUP_DIR"/dota_meta-*.dump 2>/dev/null | sort -r)
  for i in "${!all[@]}"; do
    local f=${all[$i]} day
    day=$(basename "$f" .dump); day=${day#dota_meta-}
    if (( i < KEEP_DAILY )); then keep+=("$f")
    elif [[ $(date -u -d "$day" +%u) == 7 ]] && (( weekly < KEEP_WEEKLY )); then keep+=("$f"); weekly=$((weekly + 1))
    fi
  done
  for f in "${all[@]}"; do
    [[ " ${keep[*]} " == *" $f "* ]] || { rm -f -- "$f"; echo "[backup] removed $(basename "$f")"; }
  done
}

mkdir -p "$BACKUP_DIR"
if [[ "${1:-}" == "now" ]]; then take_backup; take_site_dump; exit 0; fi
if [[ "${1:-}" == "site" ]]; then take_site_dump; exit 0; fi

echo "[backup] daily at $BACKUP_AT UTC into $BACKUP_DIR (keep $KEEP_DAILY daily + $KEEP_WEEKLY weekly; site dumps: $SITE_KEEP)"
while true; do
  now=$(date -u +%s)
  next=$(date -u -d "today $BACKUP_AT" +%s)
  (( next <= now )) && next=$(date -u -d "tomorrow $BACKUP_AT" +%s)
  sleep $(( next - now ))
  take_backup || echo "[backup] FAILED"
  take_site_dump || echo "[backup] site dump FAILED"
done
