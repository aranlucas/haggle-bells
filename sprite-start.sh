#!/usr/bin/env bash
set -euo pipefail
cd -P "$(dirname "$0")"
export HAGGLE_DATA="${HAGGLE_DATA:-$PWD/.data}"
if [[ -L current ]]; then exec ./current/sprite-start.sh; fi

# An interrupted Next process can leave its own Eve listener behind. Only
# clean up the listener for this desk. Other services may also use Eve.
for pid in $(pgrep -u "$UID" -f '/[.]output/server/index[.]mjs$' || true); do
  if grep -Fzxq "HAGGLE_DATA=$HAGGLE_DATA" "/proc/$pid/environ" 2>/dev/null; then
    kill -TERM "$pid" 2>/dev/null || true
    for _ in {1..25}; do kill -0 "$pid" 2>/dev/null || break; sleep .1; done
    if grep -Fzxq "HAGGLE_DATA=$HAGGLE_DATA" "/proc/$pid/environ" 2>/dev/null; then
      kill -KILL "$pid" 2>/dev/null || true
    fi
  fi
done

# A public front door never inherits Fly host-based owner access.
if [[ -f "$HAGGLE_DATA/../.single-site" ]]; then
  export HAGGLE_SINGLE_SITE=yes HAGGLE_PRIVATE_ADDRESS=no
fi
if [[ -f .deployed-commit ]]; then
  HAGGLE_RELEASE=$(<.deployed-commit)
  export HAGGLE_RELEASE
fi
if [[ -f .eve-port ]]; then
  EVE_NEXT_PRODUCTION_PORT=$(<.eve-port)
  export EVE_NEXT_PRODUCTION_PORT
fi
# Only the Live server reads these credentials, outside release directories.
exec node --env-file-if-exists="$HAGGLE_DATA/workos.env" node_modules/next/dist/bin/next start -H 0.0.0.0 -p "${PORT:-8080}"
