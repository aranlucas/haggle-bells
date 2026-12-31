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
publish=false
login=""
connector=""
if [[ -f "$root/.publish-demo" ]]; then publish=true; fi
practice_origin=""
if [[ -s "$root/.publish-demo" ]]; then
  practice_origin=$(<"$root/.publish-demo")
  [[ $practice_origin =~ ^https://[a-z0-9-]+\.sprites\.app$ ]] ||
    { echo "Invalid public Practice origin." >&2; exit 1; }
fi

# One public app, with the simulation worker behind Fly authentication.
http_access=authenticated
demo_access=public
if [[ -f "$root/.single-site" ]]; then
  [[ $publish == true ]] || exit 1
  http_access=public
  demo_access=authenticated
  practice_origin=""
fi

# Read only the existing service definition. Its credentials and owner data
# stay on the Sprite. An accidentally public URL must never gain owner access.
check_service() {
  sprite-env services get http </dev/null | jq -e --arg root "$root" --arg access "$http_access" '
    .service | .exposure == $access and .desired_state == "running" and
    .endpoint.port == 8080 and .process.cwd == $root and
    .process.shell == ($root + "/sprite-start.sh") and
    (.process.env | .HAGGLE_DATA == ($root + "/.data") and
      .HAGGLE_PRIVATE_ADDRESS == "yes" and (.HAGGLE_URL | startswith("https://")) and
      (.HAGGLE_MODEL_URL | length > 0) and .HAGGLE_PRACTICE != "yes" and
      .HAGGLE_LOCAL_DEMO == null)' >/dev/null ||
    { echo "Unexpected http service access. Leaving it unchanged." >&2; return 1; }
  if [[ $publish == true ]]; then
    login=$(sprite-env services get http </dev/null | jq -er '.service.process.env.HAGGLE_URL | rtrimstr("/")')
    # Practice may get just the same credential-free model connector. Never
    # copy a token, gateway, data path or the Live service environment.
    connector=$({ sprite-env services get http </dev/null; sprite-env services get demo </dev/null; } |
      jq -ser --arg root "$root" --arg login "$login" --arg access "$demo_access" '
      .[0].service.process.env.HAGGLE_MODEL_URL as $model |
      .[1].service | select(.exposure == $access and .desired_state == "running" and
      .endpoint.port == 8090 and .process.cwd == ($root + "/current/dist-demo") and
      .process.shell == "exec node serve-demo.mjs" and
      (.process.env == {HAGGLE_LIVE_ORIGIN: $login} or
       .process.env == {HAGGLE_LIVE_ORIGIN: $login, HAGGLE_QUESTIONS_URL: $model})) |
      .process.env.HAGGLE_QUESTIONS_URL // ""') ||
      { echo "Unexpected practice service. Leaving both services unchanged." >&2; return 1; }
    if [[ "$http_access" == public && -z "$connector" ]]; then return 1; fi
  fi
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
if [[ $publish == true ]]; then
  # A real rollback target must exist before the first combined rollout.
  [[ -n $old && -s "$old/dist-demo/index.html" && -s "$old/dist-demo/serve-demo.mjs" ]]
  cmp -s "$old/.deployed-commit" "$old/dist-demo/.deployed-commit"
fi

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

demo_healthy() {
  local origin=$1 expected=$2 html=$3 policy=none questions=404
  if [[ -n "$connector" && -s "$(dirname "$html")/pip.mjs" ]]; then
    policy=self
    questions=405
  fi
  curl -fs --max-time 5 -D "$scratch/demo.headers" -o "$scratch/page.html" "$origin/" || return 1
  cmp -s "$scratch/page.html" "$html" || return 1
  grep -Eiq "^x-haggle-release: ${expected}[[:space:]]*$" "$scratch/demo.headers" || return 1
  grep -Eiq "^content-security-policy: .*connect-src '$policy'" "$scratch/demo.headers" || return 1
  [[ $(curl -s --max-time 5 -o /dev/null -w '%{http_code}' "$origin/questions") == "$questions" ]] || return 1
  [[ $(curl -s --max-time 5 -o /dev/null -w '%{http_code} %{redirect_url}' "$origin/live") == "303 $login/" ]] || return 1
  [[ $(curl -s --max-time 5 -o /dev/null -w '%{http_code}' "$origin/eve/v1/board/session") == 404 ]] || return 1
  [[ $(curl -s --max-time 5 -o /dev/null -w '%{http_code}' -X POST "$origin/") == 405 ]]
}

wait_ready() {
  local probe=$1
  shift
  local deadline=$((SECONDS + 75))
  for _ in {1..45}; do
    if "$probe" "$@"; then return 0; fi
    if (( SECONDS >= deadline )); then break; fi
    sleep 1
  done
  echo "The replacement did not pass its health check." >&2
  return 1
}

restart() {
  # Some sprite-env versions stream service logs after restarting.
  timeout 15s sprite-env services restart http >/dev/null 2>&1 || [[ $? == 124 ]] || return 1
  wait_ready healthy http://127.0.0.1:8080 "$1"
}

restart_demo() {
  timeout 15s sprite-env services restart demo >/dev/null 2>&1 || [[ $? == 124 ]] || return 1
  wait_ready demo_healthy http://127.0.0.1:8090 "$1" "$root/current/dist-demo/index.html"
}

candidate=$(mktemp -d "$store/app-$sha-XXXXXXXX")
scratch=$(mktemp -d)
switched=false
demo_switched=false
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
    if [[ $demo_switched == true ]]; then
      restart_demo "$rollback" || echo "Check the demo service. Rollback health check failed." >&2
    fi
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
[[ -x sprite-start.sh && -f pnpm-lock.yaml && -f pnpm-workspace.yaml && -f oxlint.existing.json && ! -e .data && ! -e .env ]]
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
# Bootstrap the repository's pinned pnpm in this release's scratch directory
# when the host has only Node and npm. Leave global tools and service PATH alone.
build_path="$PATH"
if ! command -v pnpm >/dev/null; then
  manager=$(node -p 'require("./package.json").packageManager')
  [[ $manager =~ ^pnpm@[0-9]+\.[0-9]+\.[0-9]+$ ]] || exit 1
  env -i "HOME=$HOME" "PATH=$PATH" npm install --prefix "$scratch/tools" \
    --no-save --ignore-scripts --no-audit --no-fund "$manager"
  build_path="$scratch/tools/node_modules/.bin:$PATH"
fi
clean=(env -i "HOME=$HOME" "PATH=$build_path" HUSKY=0 NEXT_TELEMETRY_DISABLED=1 "EVE_NEXT_PRODUCTION_PORT=$eve")
echo "Building $sha in a new directory."
"${clean[@]}" pnpm install --frozen-lockfile >"$scratch/install.log" 2>&1 ||
  { echo "Dependency installation failed." >&2; tail -n 12 "$scratch/install.log" >&2; exit 1; }
if [[ $mode == pull ]]; then
  # No hosted runner is involved. Run the same checks in this clean build,
  # including the failure and rollback fixture, before touching the service.
  "${clean[@]}" bash test/deploy-sprite.sh >"$scratch/rollback.log" 2>&1 ||
    { echo "Release self-test failed." >&2; exit 1; }
  "${clean[@]}" pnpm run check >"$scratch/tests.log" 2>&1 ||
    { echo "Tests failed." >&2; tail -n 16 "$scratch/tests.log" >&2; exit 1; }
  tail -n 8 "$scratch/tests.log"
  "${clean[@]}" pnpm run build:preview >"$scratch/practice.log" 2>&1 ||
    { echo "Offline preview failed." >&2; exit 1; }
fi
if [[ $mode == pull || $publish == true ]]; then
  "${clean[@]}" pnpm run build:demo >>"$scratch/practice.log" 2>&1 ||
    { echo "Hosted practice build failed." >&2; exit 1; }
fi
"${clean[@]}" NEXT_PUBLIC_HAGGLE_PRACTICE_ORIGIN="$practice_origin" pnpm run build >"$scratch/build.log" 2>&1 ||
  { echo "Release build failed." >&2; tail -n 20 "$scratch/build.log" >&2; exit 1; }
setsid "${clean[@]}" "HAGGLE_RELEASE=$sha" HAGGLE_PRACTICE=yes "HAGGLE_DATA=$scratch/practice" \
  "HAGGLE_URL=http://127.0.0.1:$port" "PORT=$port" node_modules/.bin/next start -H 127.0.0.1 -p "$port" \
  >"$scratch/preview.log" 2>&1 9>&- &
preview=$!
wait_ready healthy "http://127.0.0.1:$port" "$sha"
stop_preview
if [[ $publish == true ]]; then
  # The optional model connector is passed at runtime only.
  [[ -s dist-demo/index.html && ! -L dist-demo && ! -L dist-demo/index.html ]]
  [[ -z "$connector" || ( -s dist-demo/pip.mjs && ! -L dist-demo/pip.mjs ) ]]
  install -m 600 scripts/serve-demo.mjs .deployed-commit dist-demo/
  setsid "${clean[@]}" HAGGLE_LIVE_ORIGIN="$login" HAGGLE_QUESTIONS_URL="$connector" HOST=127.0.0.1 PORT="$port" \
    node dist-demo/serve-demo.mjs >"$scratch/demo.log" 2>&1 9>&- &
  preview=$!
  wait_ready demo_healthy "http://127.0.0.1:$port" "$sha" "$candidate/dist-demo/index.html"
  stop_preview
  echo "Practice HTML, login redirect and private route isolation verified."
fi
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
  echo "Desk busy or unreadable. Redeliver the push when idle." >&2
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
if [[ $publish == true ]]; then
  demo_switched=true
  restart_demo "$sha"
  check_service
  if [[ "$http_access" == public ]]; then
    curl -fsS --max-time 10 http://127.0.0.1:8080/eve/v1/board/session | jq -e '. == {"guest":true}' >/dev/null
    [[ $(curl -s --max-time 5 -o /dev/null -w '%{http_code}' http://127.0.0.1:8080/eve/v1/board) == 401 ]]
    [[ $(curl -s --max-time 5 -o /dev/null -w '%{http_code}' -X POST -H "Origin: $login" -H 'Content-Type: application/json' -H 'X-Haggle-Practice: 1' -d '{"action":"view"}' http://127.0.0.1:8080/practice) == 410 ]]
  fi
  echo "Verified Practice for $sha."
fi
if [[ -n $old ]]; then swap_link "$old" previous; fi
cp .deployed-commit "$root/.deployed-commit"
switched=false
echo "Serving $sha on the Sprite."

# Retain the last working release and the original in-place installation.
for dir in "$store"/app-*; do
  if [[ -d $dir && $dir != "$candidate" && $dir != "$old" && -f "$dir/.deployed-commit" ]]; then
    rm -rf -- "$dir"
  fi
done
