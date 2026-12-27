# Automatic private Sprite deployments

[Verify and deploy Haggle Bells](../.github/workflows/sprite.yml) runs the tests and both builds on pull requests and pushes to `main`. Deployment runs only for the current tip of `main`, after verification succeeds. You can also choose **Run workflow** on `main` to retry. A release never changes the visibility of the repository or the Sprite.

## Set up an existing private Sprite

Start with the [Sprite setup](../README.md#run-on-your-own-flyio-sprite). The release script expects a dedicated Sprite with these settings.

- The Sprite URL requires Fly authentication. Only the owner and anyone else trusted with call controls should be able to sign in.
- The running service is named `http`. Its working directory is `$HOME/haggle-bells`, its command is the absolute path to `sprite-start.sh` there, and its HTTP port is 8080.
- Keep the service's existing `HAGGLE_URL`, `HAGGLE_MODEL_URL`, `HAGGLE_PRIVATE_ADDRESS=yes` and phone configuration on the Sprite. Set `HAGGLE_DATA` to the absolute path to `$HOME/haggle-bells/.data`. The directory must exist and be private to the service user. Leave `HAGGLE_PRACTICE` and `HAGGLE_LOCAL_DEMO` unset.
- In GitHub, add a [deployment environment](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments) named `sprite-production`. Select deployment branches and add only the branch `main`. Add the **repository variable** `HAGGLE_SPRITE` with the Sprite name. Removing the variable turns off deployments while keeping verification enabled.

Use the [Fly CLI's scoped token](https://docs.fly.io/flyctl/cmd/fly_tokens_create_sprites) and GitHub's encrypted **environment secret**. Set `FLY_ORG`, `SPRITE` and `REPO` in your shell first. Use the organization slug, Sprite name and GitHub owner/repository respectively.

```bash
set -euo pipefail
: "${FLY_ORG:?}" "${SPRITE:?}" "${REPO:?}"
token=$(fly tokens create sprites --org "$FLY_ORG" \
  --name "haggle-main-$(date +%Y%m%d-%H%M)" \
  --sprite "$SPRITE=read,exec,start" --expiry 2160h)
printf '%s' "$token" | gh secret set HAGGLE_SPRITE_TOKEN \
  --repo "$REPO" --env sprite-production
unset token
```

This example lasts 90 days. Repeat before expiry, run the workflow on `main`, confirm the new release and revoke the old token in Fly. Keep the token private. Running commands on this Sprite gives access to the desk, including stored credentials. The verification job runs separately without this secret.

## How a release works

1. GitHub verifies the pinned Fly CLI download, checks that this commit is still on `main` and confirms the Sprite is private. Only the tracked app files in the Git archive travel to the Sprite. Existing local quotes, account grants and environment files stay where they are.
2. [The release script](../scripts/deploy-sprite.sh) takes an exclusive lock and checks the service settings. It installs from the lockfile, builds a separate release and probes it on loopback using fresh practice state. A failed build, public endpoint or busy board stops the switch.
3. The script replaces the `current` symlink, restarts the same service and checks both the home page and the agent's `X-Haggle-Release` header against the expected commit. If the new service fails, it points back to the prior version and checks it again. The original in-place installation remains available for the first rollback. Later deployments retain one previous release alongside the current one.

A service restart can briefly interrupt page loads. If an active call or search blocked a release, rerun the workflow after the desk is idle. To revert a working but unwanted change, revert it on `main` so the normal verification and deployment path runs again.

## Confirm the running version

From a signed-in Fly CLI, read just the service status and commit. This avoids printing the private board or service environment.

```sh
fly sprites exec -s "$SPRITE" -- sh -ec '
  cd "$HOME/haggle-bells"
  cat .deployed-commit
  curl -fsS -D - -o /dev/null http://127.0.0.1:8080/eve/v1/board/session |
    grep -i "^x-haggle-release:"
'
```

For a private one-time sign-in code, use `HAGGLE_DATA="$HOME/haggle-bells/.data" node "$HOME/haggle-bells/current/web/code.mjs"` at the Sprite console. Enter the code under **My quotes**. Never send the code to a workflow log.

On Linux, `bash test/deploy-sprite.sh` exercises the rollout, failed health checks and rollback using a temporary home and fake services.
