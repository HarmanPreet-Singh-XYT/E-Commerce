#!/bin/sh
# Dumps the database (and the uploads folder, when UPLOADS_DIR exists) to timestamped files and keeps the newest N (default 14).
#   DB_HOST=... DB_USER=... DB_PASS=... DB_NAME=... ./scripts/backup.sh [dir]
# Run it from cron or a scheduler. To get the files off this machine set BACKUP_COPY_CMD; it runs once per
# file with the file path as $1, e.g.  BACKUP_COPY_CMD='aws s3 cp "$1" s3://my-bucket/backups/'
# A failure (including a failed copy) exits non-zero and posts to BACKUP_ALERT_URL when set.
# Restore the database: pg_restore -d <new db> --no-owner --clean --if-exists <file>.dump
# Restore the pictures:  tar -xzf <file>.tar.gz -C <uploads dir>
set -euo pipefail
DIR=${1:-./backups}; KEEP=${KEEP:-14}; UPLOADS_DIR=${UPLOADS_DIR:-/uploads}
mkdir -p "$DIR"
fail() {
  echo "backup failed: $1" >&2
  [ -n "${BACKUP_ALERT_URL:-}" ] && wget -q -O /dev/null --header 'Content-Type: application/json' --post-data "{\"text\":\"Backup failed: $1\"}" "$BACKUP_ALERT_URL" || true
  exit 1
}
STAMP=$(date +%Y%m%d-%H%M%S)
FILE="$DIR/${DB_NAME:-ecommerce}-$STAMP.dump"
PGPASSWORD="${DB_PASS:-}" pg_dump -Fc -h "${DB_HOST:-localhost}" -p "${DB_PORT:-5432}" -U "${DB_USER:-postgres}" "${DB_NAME:-ecommerce}" > "$FILE" || { rm -f "$FILE"; fail "pg_dump"; }
# A dump that cannot be listed cannot be restored.
pg_restore -l "$FILE" > /dev/null || fail "the dump $FILE is unreadable"
echo "wrote $FILE"
FILES="$FILE"
if [ -d "$UPLOADS_DIR" ] && [ -n "$(ls -A "$UPLOADS_DIR" 2>/dev/null)" ]; then
  PICS="$DIR/uploads-$STAMP.tar.gz"
  tar -czf "$PICS" -C "$UPLOADS_DIR" . || fail "uploads archive"
  echo "wrote $PICS"; FILES="$FILES $PICS"
fi
if [ -n "${BACKUP_COPY_CMD:-}" ]; then
  for f in $FILES; do sh -c "$BACKUP_COPY_CMD" _ "$f" || fail "copy of $f"; done
fi
for pat in '*.dump' 'uploads-*.tar.gz'; do
  ls -1t "$DIR"/$pat 2>/dev/null | tail -n +$((KEEP + 1)) | xargs -r rm -f
done
