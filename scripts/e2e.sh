#!/usr/bin/env bash
# Boots the real stack (Express server + Next.js client) against a Postgres that
# already holds the schema from ecommerce.sql, then runs the Playwright suite.
#
#   DB_HOST/DB_PORT/DB_USER/DB_PASS/DB_NAME   Postgres to use (defaults: localhost:5432 postgres/postgres/ecommerce)
#
# The server applies migrations itself on boot.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$PWD

export DB_HOST="${DB_HOST:-localhost}" DB_PORT="${DB_PORT:-5432}" DB_USER="${DB_USER:-postgres}" DB_PASS="${DB_PASS:-postgres}" DB_NAME="${DB_NAME:-ecommerce}"
API_SECRET="e2e-secret"
LOG_DIR="$(mktemp -d)"
PIDS=()

# `npx` wraps the real server in a child process, so kill the whole tree or the
# API server outlives the script and the next run talks to a stale instance.
kill_tree() {
  local pid=$1 child
  for child in $(pgrep -P "$pid" 2>/dev/null || true); do kill_tree "$child"; done
  kill "$pid" 2>/dev/null || true
}
cleanup() {
  for pid in "${PIDS[@]:-}"; do [ -n "$pid" ] && kill_tree "$pid"; done
  echo "logs: $LOG_DIR"
}
trap cleanup EXIT

wait_for() { # url, name
  for _ in $(seq 1 60); do
    if curl -fsS -o /dev/null "$1" -H "x-api-secret: $API_SECRET" 2>/dev/null; then return 0; fi
    sleep 1
  done
  echo "Timed out waiting for $2 ($1)"; tail -30 "$LOG_DIR"/*.log; exit 1
}

echo "==> starting API server"
(cd Server && PORT=3500 FRONTEND_SERVER_ORIGIN=http://localhost:3000 JWT_ENCRYPTION_KEY=e2e-jwt-key API_SECRET=$API_SECRET \
  BOT_MIN_SECONDS=0 STRIPE_SECRET_KEY=sk_test_dummy STRIPE_WEBHOOK_SECRET=whsec_e2e GOOGLE_CLIENT_ID=x GOOGLE_CLIENT_SECRET=x \
  exec npx tsx index.ts) > "$LOG_DIR/server.log" 2>&1 &
PIDS+=($!)
wait_for http://localhost:3500/ "API server"

echo "==> building + starting client"
CLIENT_ENV=(BACKEND_URL=http://localhost:3500 API_SECRET=$API_SECRET NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_dummy
  NEXT_PUBLIC_FRONTEND_GOOGLE_CLIENT_ID=x NEXT_PUBLIC_DOMAIN=http://localhost:3000)
(cd Client && env "${CLIENT_ENV[@]}" npx next build) > "$LOG_DIR/client-build.log" 2>&1 || { tail -40 "$LOG_DIR/client-build.log"; exit 1; }
(cd Client && exec env "${CLIENT_ENV[@]}" npx next start -p 3000) > "$LOG_DIR/client.log" 2>&1 &
PIDS+=($!)
for _ in $(seq 1 60); do curl -fsS -o /dev/null http://localhost:3000/sign-in 2>/dev/null && break; sleep 1; done

echo "==> running browser tests"
cd e2e
E2E_DB_HOST=$DB_HOST E2E_DB_PORT=$DB_PORT E2E_DB_USER=$DB_USER E2E_DB_PASS=$DB_PASS E2E_DB_NAME=$DB_NAME \
E2E_API_SECRET=$API_SECRET npx playwright test "$@"
