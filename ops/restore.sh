#!/usr/bin/env bash
# Restore a backup made by ops/backup.sh into the compose database. Replaces all current data.
#   ops/restore.sh backups/dota_meta-2026-12-09.dump
set -euo pipefail
cd "$(dirname "$0")/.."
file=${1:?usage: ops/restore.sh <dump file>}
[[ -f "$file" ]] || { echo "no such file: $file" >&2; exit 1; }

read -r -p "This replaces ALL data in dota_meta with $file. Type 'restore' to continue: " ok
[[ "$ok" == "restore" ]] || exit 1

docker compose stop worker web
docker compose exec -T db pg_restore -U dota -d dota_meta --clean --if-exists --no-owner < "$file"
docker compose --profile app up -d worker web
echo "Restored $file"
