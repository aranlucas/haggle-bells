#!/usr/bin/env bash
# Linux integration test. Fake the two command-line services, build and HTTP
# responses in a temporary home. No Fly login, real server or owner data.
set -euo pipefail
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
root="$work/haggle-bells"
mkdir -p "$work/bin" "$root/.data" "$work/files"
cp sprite-start.sh "$work/files"
echo '{}' >"$work/files/package-lock.json"
tar -czf "$work/code.tgz" -C "$work/files" .
printf '#!/bin/sh\nexit 0\n' >"$root/sprite-start.sh"
chmod 755 "$root/sprite-start.sh"
echo 'original' >"$root/.deployed-commit"
echo '{"plans":[]}' >"$root/.data/board.json"
echo 'private state' >"$root/.data/sentinel"
first=$(printf '%040d' 1)
second=$(printf '%040d' 2)
third=$(printf '%040d' 3)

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
cat >"$work/bin/npm" <<'SH'
#!/usr/bin/env bash
set -eu
[[ -z ${HAGGLE_GATEWAY:-} && -z ${SPRITE_TOKEN:-} ]]
[[ ! -e "$HOME/build-error" ]]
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
else
  echo "X-Haggle-Release: $(<.deployed-commit)"
fi
SH
# Speed up health-check retries inside this fixture.
printf '#!/bin/sh\nexit 0\n' >"$work/bin/sleep"
chmod +x "$work"/bin/*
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
deploy "$third"
assert_current "$third"
[[ $(<"$root/previous/.deployed-commit") == "$second" ]]
[[ $(find "$work/.local/share/haggle-bells/releases" -mindepth 1 -maxdepth 1 -type d | wc -l) == 2 ]]
echo "Passed private, busy, build, health, rollback and release retention checks."
