#!/bin/sh
# Starts Haggle Bells as a Sprite service.
# If Next was killed outright, its agent can outlive it and keep the port, so the restart would fail.
# There must only ever be one agent and one web search server, so any leftover goes first.
cd "$(dirname "$0")" || exit 1
pkill -KILL -f "[.]output/server/" && sleep 1
pkill -TERM -f "[m]cp/search.ts" 2>/dev/null
node mcp/search.ts &
mcp=$!
node_modules/.bin/next start -H 0.0.0.0 -p "${PORT:-8080}" &
web=$!
trap 'kill -TERM "$web" "$mcp" 2>/dev/null' TERM INT
wait "$web"
status=$?
kill -TERM "$mcp" 2>/dev/null
wait "$mcp" 2>/dev/null
exit "$status"
