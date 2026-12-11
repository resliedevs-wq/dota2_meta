#!/usr/bin/env bash
# Nightly pg_dump of the whole database into /backups (run by the `backup` compose service).
#   docker compose run --rm backup now   → take one backup immediately and exit
# Keeps the newest KEEP_DAILY dumps plus KEEP_WEEKLY older Sunday dumps.
set -euo pipefail

BACKUP_DIR=${BACKUP_DIR:-/backups}
BACKUP_AT=${BACKUP_AT:-03:20}   # UTC
KEEP_DAILY=${KEEP_DAILY:-7}
KEEP_WEEKLY=${KEEP_WEEKLY:-4}

take_backup() {
  local name="dota_meta-$(date -u +%Y-%m-%d).dump"
  pg_dump --format=custom --compress=6 --file="$BACKUP_DIR/.$name.tmp"
  mv "$BACKUP_DIR/.$name.tmp" "$BACKUP_DIR/$name"
  echo "[backup] wrote $name ($(du -h "$BACKUP_DIR/$name" | cut -f1))"
  rotate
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
if [[ "${1:-}" == "now" ]]; then take_backup; exit 0; fi

echo "[backup] daily at $BACKUP_AT UTC into $BACKUP_DIR (keep $KEEP_DAILY daily + $KEEP_WEEKLY weekly)"
while true; do
  now=$(date -u +%s)
  next=$(date -u -d "today $BACKUP_AT" +%s)
  (( next <= now )) && next=$(date -u -d "tomorrow $BACKUP_AT" +%s)
  sleep $(( next - now ))
  take_backup || echo "[backup] FAILED"
done
