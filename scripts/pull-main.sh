#!/usr/bin/env bash
# Runs only after GitHub authenticates a push to the configured repository.
set -euo pipefail
umask 077
[[ $HAGGLE_REPOSITORY =~ ^[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+$ ]] || exit 2
dir="$HOME/.local/share/haggle-bells/deploy"
cd "$dir"
exec 8>pull.lock
flock -n 8 || exit 0
export GIT_TERMINAL_PROMPT=0
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null
export HAGGLE_DEPLOY_REMOTE="https://github.com/$HAGGLE_REPOSITORY.git"

# A webhook can return before the build completes. Hold the Sprite awake
# during the job only, and leave an unrelated owner's hold alone.
hold=""
release_hold() {
  if [[ -n $hold && $(sprite-env keep-awake status | jq -r .keep_awake_until_ms) == "$hold" ]]; then
    sprite-env keep-awake --release >/dev/null
  fi
}
if sprite-env keep-awake status | jq -e '.auto_idle and (.keep_awake_until_ms == null)' >/dev/null; then
  sprite-env keep-awake --for 10m >/dev/null
  hold=$(sprite-env keep-awake status | jq -r '.keep_awake_until_ms // empty')
  trap release_hold EXIT
fi

[[ -d main.git ]] || git init --quiet --bare main.git
git --git-dir=main.git fetch --quiet --no-tags --depth=1 "$HAGGLE_DEPLOY_REMOTE" '+refs/heads/main:refs/heads/main'
sha=$(git --git-dir=main.git rev-parse --verify 'refs/heads/main^{commit}')
[[ $sha =~ ^[0-9a-f]{40}$ ]]
if [[ -f "$HOME/haggle-bells/.deployed-commit" && $(<"$HOME/haggle-bells/.deployed-commit") == "$sha" ]]; then
  echo "Already serving $sha."
  exit 0
fi
release=$(git --git-dir=main.git show "${sha}:scripts/deploy-sprite.sh")
# This listener lives outside releases. Install it before migrating the
# checkout, so it can still deploy an older main or a rollback.
inputs=(package-lock.json)
if git --git-dir=main.git cat-file -e "${sha}:pnpm-lock.yaml" 2>/dev/null; then
  inputs=(pnpm-lock.yaml pnpm-workspace.yaml oxlint.existing.json)
fi
git --git-dir=main.git archive --format=tar.gz "$sha" agent app mcp public scripts src test web \
  next.config.ts tsconfig.json package.json "${inputs[@]}" sprite-start.sh |
  timeout --kill-after=30s 9m bash -c "$release" haggle-deploy "$sha" pull
