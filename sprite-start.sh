#!/bin/sh
# Starts Haggle Bells as a Sprite service.
# If Next was killed outright, its agent can outlive it and keep the port, so the restart would fail.
# There must only ever be one agent, so any leftover goes first.
cd "$(dirname "$0")" || exit 1
pkill -KILL -f "[.]output/server/" && sleep 1
exec node_modules/.bin/next start -H 0.0.0.0 -p "${PORT:-8080}"
