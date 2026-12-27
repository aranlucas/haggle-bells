# Deploying a private desk and a public practice page

A [Fly Sprite can expose individual services](https://docs.fly.io/sprites/concepts/services). Keep the default URL authenticated. The live desk listens on port 8080. Two small, independent HTTP services handle the optional practice page and GitHub notifications. Neither service proxies requests to the desk.

## Public practice

Run `npm ci && npm run build:demo`. Copy **only** `dist-demo/index.html` and [serve-demo.mjs](../scripts/serve-demo.mjs) into a separate directory. Register `node /absolute/path/to/serve-demo.mjs` as an HTTP service called `demo` on port 8090. Set `HAGGLE_LIVE_ORIGIN` on this service to the authenticated Sprite's HTTPS origin. Pass no account or application credentials. Verify the page on loopback before running `fly sprites config update -s "$SPRITE" --public-service demo --yes`.

The server accepts GET and HEAD for the index and for a fixed `/live` redirect to Fly sign-in. Switching to Live navigates to a separate origin on the same Sprite. It forwards no request body or query string. Switching back opens a fresh rehearsal without reading the private session. The downloaded offline build from `npm run build:preview` has no sign-in link and needs no environment variables.

The Practice page blocks script connections, form submissions, microphone, camera and location access. Check that a signed-out download matches your build, that `/eve/v1/board` on the demo returns 404, and that following `/live` requires authentication. Publish a new practice page only after reviewing its contents.

## Deploy the private desk from a trusted GitHub repository

Start with the [private Sprite setup](../README.md#run-on-your-own-flyio-sprite). Only people trusted to run code on the private desk should be able to merge to its deployment branch. Use a separate repository for any public source snapshot.

1. Keep the `http` service authenticated, with port 8080, working directory `$HOME/haggle-bells` and the absolute path to its `sprite-start.sh` as its command. Keep `HAGGLE_URL`, `HAGGLE_MODEL_URL`, `HAGGLE_PRIVATE_ADDRESS=yes` and phone configuration on that service. Set `HAGGLE_DATA` to the absolute path of the existing private directory `$HOME/haggle-bells/.data`. Leave `HAGGLE_PRACTICE` and `HAGGLE_LOCAL_DEMO` unset.
2. On the Sprite create `$HOME/.local/share/haggle-bells/deploy` with mode 700. Place [deploy-hook.mjs](../scripts/deploy-hook.mjs) and [pull-main.sh](../scripts/pull-main.sh) there. The listener stays outside the releases it deploys. Update these two files separately and restart the listener if they change.
3. In that directory generate a dedicated SSH key called `github_readonly`. Register only the public key as a **read-only deploy key** for the private repository. Use a `github_hosts` file with the [verified GitHub SSH host key](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints). Generate a random 32-byte secret encoded as hex in `webhook.secret`. Keep that file and the private key mode 600, outside Git.
4. Register `node /absolute/path/to/deploy-hook.mjs` as a service called `releases` on port 8091, with `HAGGLE_REPOSITORY=owner/repo` and `HAGGLE_REPOSITORY_ID` set to the repository's numeric ID. A POST to `/github` with no signature must return 403. Expose this service with `fly sprites config update -s "$SPRITE" --public-service releases --yes`. Never set the whole Sprite to public.
5. In the private GitHub repo, configure a push webhook at that service's HTTPS URL plus `/github`. Use JSON, SSL verification and the same [webhook secret](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries). The signed ping should return 204. A signed push to `main` returns 202 as soon as it is queued. No hosted Actions runner or GitHub-stored Fly token is required.

## What happens on a merge

The handler checks the raw body signature, repository name, ID and branch. It passes no webhook values to a shell. The worker fetches the tip of `main` with the read-only key, skips the current version and coalesces simultaneous updates. A [temporary keep-awake hold](https://docs.fly.io/sprites/sprites-2/troubleshooting) lets the job finish after GitHub disconnects.

[The release script](../scripts/deploy-sprite.sh) checks service privacy, installs locked dependencies, tests rollback, runs the test suite and builds both versions. It checks the replacement on loopback with temporary practice data before switching the `current` symlink. It checks the agent's release header after restarting and restores the previous version if the check fails. The service can be briefly unavailable during a restart. An active call or search blocks the switch. The deployment never replaces the private data directory or updates the public demo.

To verify a merge, compare the following two values with the commit on `main`. This discards the response body because it may contain quotes.

```sh
fly sprites exec -s "$SPRITE" -- sh -ec '
  cd "$HOME/haggle-bells"
  cat .deployed-commit
  curl -fsS -D - -o /dev/null http://127.0.0.1:8080/eve/v1/board/session |
    grep -i "^x-haggle-release:"
'
```

Check GitHub's recent deliveries and the `releases` service log if these differ. Redelivering a push always checks the latest `main`, even for an older delivery. Use that to retry after a busy desk or a transient failure. To undo a healthy but unwanted change, revert it on `main`.

On Linux, `bash test/deploy-sprite.sh` exercises the rollout, failed health checks and rollback with a temporary home and fake services.
