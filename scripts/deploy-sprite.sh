#!/usr/bin/env bash
# Run inside the private Sprite. stdin is a git archive, never a workspace copy.
set -euo pipefail
umask 077
sha=$1
mode=${2:-deploy}
[[ $sha =~ ^[0-9a-f]{40}$ && ( $mode == deploy || $mode == check || $mode == pull ) ]] || exit 2
root="$HOME/haggle-bells"
store="$HOME/.local/share/haggle-bells/releases"
mkdir -p "$store"
exec 9>"$root/.release.lock"
flock -n 9 || { echo "Another release is in progress." >&2; exit 1; }

# Read only the existing service definition. Its credentials and owner data
# stay on the Sprite. An accidentally public URL must never gain owner access.
check_service() {
  sprite-env services get http </dev/null | jq -e --arg root "$root" '
    .service | .exposure == "authenticated" and .desired_state == "running" and
    .endpoint.port == 8080 and .process.cwd == $root and
    .process.shell == ($root + "/sprite-start.sh") and
    (.process.env | .HAGGLE_DATA == ($root + "/.data") and
      .HAGGLE_PRIVATE_ADDRESS == "yes" and (.HAGGLE_URL | startswith("https://")) and
      (.HAGGLE_MODEL_URL | length > 0) and .HAGGLE_PRACTICE != "yes" and
      .HAGGLE_LOCAL_DEMO == null)' >/dev/null ||
    { echo "Expected the existing private http service. Leaving it unchanged." >&2; return 1; }
}
check_service
[[ -d "$root/.data" && -x "$root/sprite-start.sh" ]]
old=""
if [[ -L "$root/current" ]]; then
  old=$(realpath -e "$root/current")
  [[ $old == "$store"/app-* && -x "$old/sprite-start.sh" ]]
else
  [[ ! -e "$root/current" ]]
fi
[[ ! -e "$root/previous" || -L "$root/previous" ]]

swap_link() {
  ln -s "$1" "$root/.new-link-$$"
  mv -Tf "$root/.new-link-$$" "$root/$2"
}

# The agent adds this header only after opening its desk. Check both Next
# and the agent, discarding the response body because it can contain quotes.
healthy() {
  local origin=$1 expected=$2 headers
  curl -fs --max-time 5 "$origin/" -o /dev/null || return 1
  if [[ -z $expected ]]; then
    curl -fs --max-time 10 "$origin/eve/v1/board" -o /dev/null
  else
    headers=$(curl -fs --max-time 12 -D - "$origin/eve/v1/board/session" -o /dev/null) || return 1
    grep -Eiq "^x-haggle-release: ${expected}[[:space:]]*$" <<<"$headers"
  fi
}

wait_ready() {
  local deadline=$((SECONDS + 75))
  for _ in {1..45}; do
    if healthy "$1" "$2"; then return 0; fi
    if (( SECONDS >= deadline )); then break; fi
    sleep 1
  done
  echo "The replacement did not pass its health check." >&2
  return 1
}

restart() {
  # Some sprite-env versions stream service logs after restarting.
  timeout 15s sprite-env services restart http >/dev/null 2>&1 || [[ $? == 124 ]] || return 1
  wait_ready http://127.0.0.1:8080 "$1"
}

candidate=$(mktemp -d "$store/app-$sha-XXXXXXXX")
scratch=$(mktemp -d)
switched=false
preview=""
stop_preview() {
  if [[ -n $preview ]]; then
    kill -TERM -- "-$preview" 2>/dev/null || true
    wait "$preview" 2>/dev/null || true
    preview=""
  fi
}
cleanup() {
  local status=$? rollback=""
  trap - EXIT INT TERM
  set +e
  stop_preview
  rm -f -- "$root/.new-link-$$" "$root/.new-start-$$"
  if [[ $switched == true ]]; then
    echo "Restoring the preceding service." >&2
    if [[ -n $old ]]; then
      swap_link "$old" current
      rollback=$(<"$old/.deployed-commit")
    else
      rm -f "$root/current"
      mv -f "$root/.original-start" "$root/sprite-start.sh"
    fi
    restart "$rollback" || echo "Check the http service. Rollback health check failed." >&2
    status=1
  fi
  rm -rf -- "$scratch"
  if [[ $(readlink "$root/current") != "$candidate" ]]; then rm -rf -- "$candidate"; fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

tar -xzf - --no-same-owner -C "$candidate"
cd "$candidate"
[[ -x sprite-start.sh && -f package-lock.json && ! -e .data && ! -e .env ]]
printf '%s\n' "$sha" >.deployed-commit
# Next bakes Eve's port into its routes. Pick a fresh one for this release,
# so its preflight can run beside the old desk with no access to its state.
read -r port eve < <(node -e '
  const net = require("node:net");
  const a=net.createServer(), b=net.createServer();
  a.listen(0,"127.0.0.1",()=>b.listen(0,"127.0.0.1",()=>{
    console.log(a.address().port,b.address().port); a.close(); b.close();
  }));')
printf '%s\n' "$eve" >.eve-port
clean=(env -i "HOME=$HOME" "PATH=$PATH" NEXT_TELEMETRY_DISABLED=1 "EVE_NEXT_PRODUCTION_PORT=$eve")
echo "Building $sha in a new directory."
"${clean[@]}" npm ci --no-audit --no-fund >"$scratch/install.log" 2>&1 ||
  { echo "Dependency installation failed." >&2; tail -n 12 "$scratch/install.log" >&2; exit 1; }
if [[ $mode == pull ]]; then
  # No hosted runner is involved. Run the same checks in this clean build,
  # including the failure and rollback fixture, before touching the service.
  "${clean[@]}" bash test/deploy-sprite.sh >"$scratch/rollback.log" 2>&1 ||
    { echo "Release self-test failed." >&2; exit 1; }
  "${clean[@]}" npm run check >"$scratch/tests.log" 2>&1 ||
    { echo "Tests failed." >&2; tail -n 16 "$scratch/tests.log" >&2; exit 1; }
  tail -n 8 "$scratch/tests.log"
  "${clean[@]}" npm run build:preview >"$scratch/practice.log" 2>&1 ||
    { echo "Offline preview failed." >&2; exit 1; }
  "${clean[@]}" npm run build:demo >>"$scratch/practice.log" 2>&1 ||
    { echo "Hosted practice build failed." >&2; exit 1; }
fi
"${clean[@]}" npm run build >"$scratch/build.log" 2>&1 ||
  { echo "Release build failed." >&2; tail -n 20 "$scratch/build.log" >&2; exit 1; }
setsid "${clean[@]}" "HAGGLE_RELEASE=$sha" HAGGLE_PRACTICE=yes "HAGGLE_DATA=$scratch/practice" \
  "HAGGLE_URL=http://127.0.0.1:$port" "PORT=$port" node_modules/.bin/next start -H 127.0.0.1 -p "$port" \
  >"$scratch/preview.log" 2>&1 9>&- &
preview=$!
wait_ready "http://127.0.0.1:$port" "$sha"
stop_preview
echo "Isolated release check passed."
if [[ $mode == check ]]; then exit 0; fi

check_service
if [[ $mode == pull ]]; then
  tip=$(git ls-remote --exit-code "$HAGGLE_DEPLOY_REMOTE" refs/heads/main | cut -f1)
  [[ "$tip" == "$sha" ]] || { echo "A newer merge is on main. Skipping this release."; exit 0; }
fi
# Leave the release for a later retry if a dial or search is in progress.
if [[ -f "$root/.data/board.json" ]] &&
   ! jq -e 'all(.plans[]?; .state != "calling") and .work.phase != "researching"' "$root/.data/board.json" >/dev/null; then
  echo "Desk busy or unreadable. Run the workflow again when idle." >&2
  exit 1
fi

# The service still starts from the original directory. Only the version
# pointer changes on later releases. Never copy, replace or restore .data.
if [[ -z $old ]]; then
  cp -p "$root/sprite-start.sh" "$root/.original-start"
  install -m 755 sprite-start.sh "$root/.new-start-$$"
  mv -f "$root/.new-start-$$" "$root/sprite-start.sh"
fi
switched=true
swap_link "$candidate" current
restart "$sha"
if [[ -n $old ]]; then swap_link "$old" previous; fi
cp .deployed-commit "$root/.deployed-commit"
switched=false
echo "Serving $sha on the authenticated Sprite."

# Retain the last working release and the original in-place installation.
for dir in "$store"/app-*; do
  if [[ -d $dir && $dir != "$candidate" && $dir != "$old" && -f "$dir/.deployed-commit" ]]; then
    rm -rf -- "$dir"
  fi
done
