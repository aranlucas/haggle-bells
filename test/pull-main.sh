#!/usr/bin/env bash
# Use only local Git transport. The deployed listener lives outside each release.
set -euo pipefail
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export HOME="$work/home" HAGGLE_REPOSITORY=offline/fixture
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_ALLOW_PROTOCOL=file
repo="$work/source"
mkdir -p "$HOME/.local/share/haggle-bells/deploy" "$work/bin"
export PATH="$work/bin:$PATH"
cat >"$work/bin/sprite-env" <<'SH'
#!/usr/bin/env bash
echo '{"auto_idle":false}'
SH
chmod +x "$work/bin/sprite-env"
git init -q -b main "$repo"
git -C "$repo" config user.name "Release fixture"
git -C "$repo" config user.email "test@example.invalid"
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="url.file://$repo.insteadOf"
export GIT_CONFIG_VALUE_0="https://github.com/$HAGGLE_REPOSITORY.git"

for dir in agent app mcp public scripts src test web; do
  mkdir -p "$repo/$dir"
  touch "$repo/$dir/included"
done
touch "$repo"/{next.config.ts,tsconfig.json,package.json,package-lock.json,sprite-start.sh}
cat >"$repo/scripts/deploy-sprite.sh" <<'SH'
set -euo pipefail
[[ $2 == pull ]]
release=$(mktemp -d)
trap 'rm -rf -- "$release"' EXIT
tar -xzf - -C "$release"
cd "$release"
[[ -f package.json && -f app/included && -f scripts/deploy-sprite.sh ]]
if [[ -f package-lock.json ]]; then
  [[ ! -f pnpm-lock.yaml ]]
  echo "$1 npm" >"$HOME/observed"
else
  [[ -f pnpm-lock.yaml && -f pnpm-workspace.yaml && -f oxlint.existing.json ]]
  echo "$1 pnpm" >"$HOME/observed"
fi
SH

verify_release() {
  local expected=$1
  rm -f "$HOME/observed"
  bash scripts/pull-main.sh
  [[ $(cat "$HOME/observed") == "$(git -C "$repo" rev-parse HEAD) $expected" ]]
}

git -C "$repo" add .
git -C "$repo" commit -qm npm
verify_release npm
git -C "$repo" rm -q package-lock.json
touch "$repo"/{pnpm-lock.yaml,pnpm-workspace.yaml,oxlint.existing.json}
git -C "$repo" add .
git -C "$repo" commit -qm pnpm
verify_release pnpm
git -C "$repo" revert --no-edit HEAD >/dev/null
verify_release npm
echo "Release inputs verified for npm, pnpm and rollback."
