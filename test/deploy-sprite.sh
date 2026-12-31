#!/usr/bin/env bash
# Linux integration test. Fake Fly and the private desk in a temporary home.
# Probe the actual staged Practice server on loopback, with fictional data.
set -euo pipefail
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
root="$work/haggle-bells"
mkdir -p "$work/bin" "$root/.data" "$work/files/scripts"
cp scripts/serve-demo.mjs "$work/files/scripts"
ln -s "$(command -v curl)" "$work/bin/realcurl"
cp sprite-start.sh "$work/files"
for name in pnpm-lock.yaml pnpm-workspace.yaml oxlint.existing.json; do
  echo '{}' >"$work/files/$name"
done
tar -czf "$work/code.tgz" -C "$work/files" .
printf '#!/bin/sh\nexit 0\n' >"$root/sprite-start.sh"
chmod 755 "$root/sprite-start.sh"
echo 'original' >"$root/.deployed-commit"
echo '{"plans":[]}' >"$root/.data/board.json"
echo 'private state' >"$root/.data/sentinel"
first=$(printf '%040d' 1)
second=$(printf '%040d' 2)
third=$(printf '%040d' 3)
fourth=$(printf '%040d' 4)

cat >"$work/bin/sprite-env" <<'SH'
#!/usr/bin/env bash
set -eu
dir="$HOME/haggle-bells"
case "$*" in
  "services get http")
    exposure=authenticated
    [[ ! -f "$HOME/public" ]] || exposure=public
    echo "{\"service\":{\"exposure\":\"$exposure\",\"desired_state\":\"running\",\"endpoint\":{\"port\":8080},\"process\":{\"cwd\":\"$dir\",\"shell\":\"$dir/sprite-start.sh\",\"env\":{\"HAGGLE_DATA\":\"$dir/.data\",\"HAGGLE_PRIVATE_ADDRESS\":\"yes\",\"HAGGLE_URL\":\"https://desk.example\",\"HAGGLE_MODEL_URL\":\"https://gateway.example\"}}}}"
    ;;
  "services get demo")
    origin=https://desk.example
    [[ ! -f "$HOME/wrong-login" ]] || origin=https://other.example
    connector=""
    [[ ! -f "$HOME/with-pip" ]] || connector="https://gateway.example"
    [[ ! -f "$HOME/bad-pip" ]] || connector="https://other.example"
    jq -n --arg origin "$origin" --arg cwd "$dir/current/dist-demo" --arg url "$connector" '
      {service:{exposure:"public",desired_state:"running",endpoint:{port:8090},
       process:{cwd:$cwd,shell:"exec node serve-demo.mjs",env:({HAGGLE_LIVE_ORIGIN:$origin} +
         if $url == "" then {} else {HAGGLE_QUESTIONS_URL:$url} end)}}}'
    ;;
  "services restart demo")
    cat "$dir/current/dist-demo/.deployed-commit" >>"$HOME/demo-restarts"
    ;;
  "services restart http")
    if [[ -L "$dir/current" ]]; then
      cat "$dir/current/.deployed-commit" >>"$HOME/restarts"
    else
      echo original >>"$HOME/restarts"
    fi
    ;;
  *) exit 3 ;;
esac
SH
cat >"$work/bin/pnpm" <<'SH'
#!/usr/bin/env bash
set -eu
[[ -z ${HAGGLE_GATEWAY:-} && -z ${SPRITE_TOKEN:-} ]]
[[ ! -e "$HOME/build-error" ]]
if [[ $* == "run build:demo" ]]; then
  mkdir -p dist-demo
  echo 'export const connect = () => (_req, res) => res.writeHead(405).end();' >dist-demo/pip.mjs
  echo "Haggle Bells · default-src 'none' · $(<.deployed-commit)" >dist-demo/index.html
  if [[ ! -f "$HOME/bad-page" ]]; then echo '<div id="root" data-login></div>' >>dist-demo/index.html; fi
fi
mkdir -p node_modules/.bin
printf '#!/bin/sh\nexec /bin/sleep 120\n' >node_modules/.bin/next
chmod +x node_modules/.bin/next
SH
cat >"$work/bin/curl" <<'SH'
#!/usr/bin/env bash
set -eu
if [[ $* == *:8080/* ]]; then
  if [[ $* == *'/board/session'* ]]; then
    value=$(<"$HOME/haggle-bells/current/.deployed-commit")
    [[ ! -f "$HOME/broken" || $value != "$(<"$HOME/broken")" ]] || value=unexpected
    echo "X-Haggle-Release: $value"
  fi
elif [[ $* == *:8090/* ]]; then
  dir="$HOME/haggle-bells/current/dist-demo"
  policy=none
  if [[ -f "$HOME/with-pip" && -s "$dir/pip.mjs" ]]; then policy=self; fi
  case "$*" in
    *"/live") echo "303 https://desk.example/" ;;
    *"/questions") if [[ $policy == self ]]; then echo 405; else echo 404; fi ;;
    *"/board/session") echo 404 ;;
    *"POST "*) echo 405 ;;
    *)
      value=$(<"$dir/.deployed-commit")
      [[ ! -f "$HOME/stale" || $value != "$(<"$HOME/stale")" ]] || value=stale
      while (( $# )); do
        case "$1" in
          -D) printf "X-Haggle-Release: %s\r\nContent-Security-Policy: connect-src '%s'\r\n" "$value" "$policy" >"$2" ;;
          -o) cp "$dir/index.html" "$2" ;;
        esac
        shift
      done
      ;;
  esac
elif [[ $* == *"demo.headers"* || $* == *" -w "* ]]; then
  [[ $* == *http://127.0.0.1:* ]]
  exec realcurl "$@"
else
  echo "X-Haggle-Release: $(<.deployed-commit)"
fi
SH
# Speed up health-check retries inside this fixture.
printf '#!/bin/sh\nexit 0\n' >"$work/bin/sleep"
chmod +x "$work"/bin/{curl,pnpm,sleep,sprite-env}
deploy() {
  env -i HOME="$work" PATH="$work/bin:$PATH" HAGGLE_GATEWAY=unused SPRITE_TOKEN=unused \
    bash scripts/deploy-sprite.sh "$@" <"$work/code.tgz"
}
fails() {
  if deploy "$@"; then echo "Expected a failed release." >&2; exit 1; fi
}
assert_current() {
  [[ $(<"$root/.deployed-commit") == "$1" ]]
  [[ $(<"$root/current/.deployed-commit") == "$1" ]]
  [[ $(tail -n 1 "$work/restarts") == "$1" ]]
  [[ $(<"$root/.data/sentinel") == "private state" ]]
}
deploy "$first" check
[[ ! -e $root/current && ! -e $work/restarts ]]
touch "$work/public"
fails "$first"
rm "$work/public"
touch "$work/build-error"
fails "$first"
rm "$work/build-error"
echo '{"plans":[{"state":"calling"}]}' >"$root/.data/board.json"
fails "$first"
[[ ! -e $root/current && ! -e $work/restarts ]]
echo '{"plans":[]}' >"$root/.data/board.json"
echo "$first" >"$work/broken"
fails "$first"
[[ ! -e $root/current && $(tail -n 1 "$work/restarts") == original ]]
[[ $(<"$root/.deployed-commit") == original ]]
rm "$work/broken"
deploy "$first"
assert_current "$first"
echo "$second" >"$work/broken"
fails "$second"
assert_current "$first"
rm "$work/broken"
deploy "$second"
touch "$root/.publish-demo"
# The existing release must have a usable Practice rollback target.
fails "$third"
mkdir "$root/current/dist-demo"
cp "$root/current/.deployed-commit" scripts/serve-demo.mjs "$root/current/dist-demo/"
echo 'Old practice' >"$root/current/dist-demo/index.html"
touch "$work/wrong-login"
fails "$third"
rm "$work/wrong-login"
touch "$work/bad-pip"
fails "$third"
rm "$work/bad-pip"
echo 'https://attacker.invalid/path' >"$root/.publish-demo"
fails "$third"
echo 'https://demo--example.sprites.app' >"$root/.publish-demo"
touch "$work/bad-page"
fails "$third"
rm "$work/bad-page"
deploy "$third" check
touch "$work/with-pip"
deploy "$third" check
assert_current "$second"
[[ ! -e "$work/demo-restarts" ]]
echo "$third" >"$work/stale"
fails "$third"
assert_current "$second"
diff -u <(printf '%s\n' "$third" "$second") "$work/demo-restarts"
[[ $(<"$root/current/dist-demo/index.html") == "Old practice" ]]
rm "$work/stale"
deploy "$third"
assert_current "$third"
[[ $(tail -n 1 "$work/demo-restarts") == "$third" ]]
[[ $(<"$root/current/dist-demo/.deployed-commit") == "$third" ]]
echo "$fourth" >"$work/broken"
fails "$fourth"
assert_current "$third"
[[ $(wc -l <"$work/demo-restarts") == 3 ]]
[[ $(<"$root/previous/.deployed-commit") == "$second" ]]
[[ $(find "$work/.local/share/haggle-bells/releases" -mindepth 1 -maxdepth 1 -type d | wc -l) == 2 ]]
echo "Passed access, busy, build, Practice, Live, rollback and release retention checks."
