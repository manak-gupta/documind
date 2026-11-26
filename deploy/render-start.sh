#!/bin/bash
# Single-container entry point for free hosting (Render): API + ingestion worker + migrations in
# one Node process (src/all-in-one.ts) behind Caddy, which serves the React app on the public port.
set -euo pipefail

export CADDY_PORT="${PORT:-10000}"   # the platform routes public traffic to $PORT
export XDG_DATA_HOME=/tmp/caddy XDG_CONFIG_HOME=/tmp/caddy

cd /app/apps/api
PORT=4000 node src/all-in-one.ts &
api=$!
caddy run --config /etc/caddy/Caddyfile --adapter caddyfile &
web=$!

# Forward the platform's stop signal so in-flight jobs and requests finish cleanly.
trap 'kill -TERM "$api" "$web" 2>/dev/null; wait' TERM INT

# If either process dies, stop the other and exit, so the platform restarts the container.
exit_code=0
wait -n "$api" "$web" || exit_code=$?
kill -TERM "$api" "$web" 2>/dev/null || true
wait || true
exit "$exit_code"
