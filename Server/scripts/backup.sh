#!/usr/bin/env bash
# Dumps the database to a timestamped file and keeps the newest N (default 14).
#   DB_HOST=... DB_USER=... DB_PASS=... DB_NAME=... ./scripts/backup.sh [dir]
# Run it from cron or a scheduler, and copy the dumps off this machine.
# Restore: pg_restore -d <new db> --no-owner <file>
set -euo pipefail
DIR=${1:-./backups}; KEEP=${KEEP:-14}
mkdir -p "$DIR"
FILE="$DIR/${DB_NAME:-ecommerce}-$(date +%Y%m%d-%H%M%S).dump"
PGPASSWORD="${DB_PASS:-}" pg_dump -Fc -h "${DB_HOST:-localhost}" -p "${DB_PORT:-5432}" -U "${DB_USER:-postgres}" "${DB_NAME:-ecommerce}" > "$FILE"
echo "wrote $FILE"
ls -1t "$DIR"/*.dump | tail -n +$((KEEP + 1)) | xargs rm -f
