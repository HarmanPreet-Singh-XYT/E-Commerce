#!/usr/bin/env bash
# Starts a throwaway Postgres in Docker with the seed schema restored into
# `ecommerce_test` (and a copy as `ecommerce` for the e2e suite). After this,
# `npm test` works with no environment variables.
#   ./scripts/test-db.sh          create/start
#   ./scripts/test-db.sh down     remove
set -euo pipefail
NAME=ecom-test-db
PORT=${TEST_DB_PORT:-55432}
DUMP="$(cd "$(dirname "$0")/../.." && pwd)/ecommerce.sql"

if [ "${1:-}" = "down" ]; then docker rm -f "$NAME" >/dev/null && echo "removed $NAME"; exit 0; fi

if docker ps -a --format '{{.Names}}' | grep -qx "$NAME"; then
  docker start "$NAME" >/dev/null
else
  docker run -d --name "$NAME" -e POSTGRES_PASSWORD=test -p "$PORT":5432 postgres:16 >/dev/null
fi
for _ in $(seq 1 30); do docker exec "$NAME" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done
sleep 2  # the image restarts once during init

docker cp "$DUMP" "$NAME":/tmp/ecommerce.dump
for db in ecommerce_test ecommerce; do
  if ! docker exec "$NAME" psql -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$db'" | grep -q 1; then
    docker exec "$NAME" createdb -U postgres "$db"
    docker exec "$NAME" pg_restore -U postgres -d "$db" --no-owner --no-privileges /tmp/ecommerce.dump
    echo "restored $db"
  fi
done
echo "ready: postgres://postgres:test@localhost:$PORT/ecommerce_test"
