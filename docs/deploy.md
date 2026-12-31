# Deploy Practice and Live from one repository

The public repository is the source for both modes. A [Fly Sprite can expose individual services](https://docs.fly.io/sprites/concepts/services). Start with the default URL authenticated. In single-site mode the app enforces owner access and the practice worker stays behind Fly authentication. Only trusted maintainers should be able to merge to `main` because the Sprite runs that code.

| Service    | Port | Access                               | Purpose                                    |
| ---------- | ---- | ------------------------------------ | ------------------------------------------ |
| `http`     | 8080 | Public in single-site mode           | Practice homepage and owner-only Live desk |
| `demo`     | 8090 | Authenticated in single-site mode    | Isolated Practice worker                   |
| `releases` | 8091 | Public endpoint with signed requests | Accept GitHub push notifications           |

## Set up automatic releases

For an existing listener, back up the installed `pull-main.sh` and replace it
with the version here before the first pnpm release. It selects the archive
inputs at the exact commit being deployed and also accepts older npm releases.
The listener runs the file for each push. The release build can use an installed
pnpm or bootstrap the pinned version under its temporary directory. Keep Node
24 and npm available. A clean release never installs tools globally.

1. Start with the [private Sprite setup](../README.md#run-on-your-own-flyio-sprite). Register `http` with working directory `$HOME/haggle-bells` and the absolute path to its `sprite-start.sh` as its command. Set `HAGGLE_DATA` to the absolute path of `$HOME/haggle-bells/.data`. Keep `HAGGLE_URL`, `HAGGLE_MODEL_URL`, `HAGGLE_PRIVATE_ADDRESS=yes` and the phone configuration on this service. Leave `HAGGLE_PRACTICE` and `HAGGLE_LOCAL_DEMO` unset.
2. On the Sprite, create `$HOME/.local/share/haggle-bells/deploy` with mode 700. Install [deploy-hook.mjs](../scripts/deploy-hook.mjs) and [pull-main.sh](../scripts/pull-main.sh) there. These two files stay outside releases. Update them separately and restart the listener if its code changes.
3. In that directory generate a random 32-byte secret encoded as hex in `webhook.secret`. Keep it mode 600 and outside Git. The worker fetches the public repository over HTTPS without credentials.
4. Register `node /absolute/path/to/deploy-hook.mjs` as `releases` with `HAGGLE_REPOSITORY=owner/repo` and `HAGGLE_REPOSITORY_ID` set to the repository’s numeric ID. An unsigned POST to `/github` must return 403. Expose only that endpoint with `fly sprites config update -s "$SPRITE" --public-service releases --yes`.
5. Add a push webhook to the GitHub repo at the service’s HTTPS URL plus `/github`. Enable JSON and SSL verification and set the same [webhook secret](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries). A signed ping returns 204. A signed push to `main` returns 202 when queued. The optional GitHub Actions workflow only runs verification. Releases need no hosted runner or Fly token in GitHub.

## Connect Practice once

Let the worker deploy the first private release with a push to `main` or run `HAGGLE_REPOSITORY=owner/repo bash pull-main.sh` in the listener directory. This creates the `current` symlink and builds the initial Practice page. Prepare a working rollback target on the Sprite.

```sh
cd "$HOME/haggle-bells/current"
test -s dist-demo/index.html
install -m 600 scripts/serve-demo.mjs .deployed-commit dist-demo/
```

From the operator’s machine, set `SPRITE` to its name, `ROOT` to the remote absolute desk path (typically `/home/sprite/haggle-bells`), and `LIVE_ORIGIN` to the authenticated HTTPS origin without a path. Keep the working directory pointed at the symlink.

```sh
fly sprites services register -s "$SPRITE" demo --port 8090 --protocol http \
  --restart always --cwd "$ROOT/current/dist-demo" --cmd 'exec node serve-demo.mjs' \
  --env HAGGLE_LIVE_ORIGIN="$LIVE_ORIGIN"
```

Pass `--env HAGGLE_QUESTIONS_URL="$MODEL_CONNECTOR"` with the same credential-free connector URL used for Live. It must support chat and search. Never pass a key or the Live environment. Verify the page over loopback on port 8090 before exposing it. GET and HEAD serve the index and the exact path `/live` redirects to sign-in. POST `/practice` accepts typed desk actions and returns a random per-tab token. Each desk uses its own temporary directory and Board. Inactive sessions expire after 30 minutes. The demo never exposes the private Board inspector, owner routes or phone gateway. AI intake and simulated calls fail explicitly when the model is unavailable. The offline `pnpm run build:preview` export works without network access.

```sh
fly sprites config update -s "$SPRITE" --public-service demo --yes
fly sprites exec -s "$SPRITE" -- sh -ec 'touch "$HOME/haggle-bells/.publish-demo"'
```

For a direct return from Live, put the public HTTPS Practice origin without a trailing slash in `.publish-demo` on the Sprite before the next build. An empty marker uses the local rehearsal for that link.

Keep the marker in the desk directory outside Git. It opts the installation into paired releases. Once enabled, the release will stop if the public service configuration or rollback page is missing. Keep the default Sprite URL authenticated until the owner checks below pass.

## Use one public address

Deploy a release that supports single-site mode before changing access. On the Sprite, create `$HOME/haggle-bells/.single-site` and restart `http` while it still requires Fly authentication. The launcher disables host-based owner access. Check over loopback that the homepage opens Practice, `/eve/v1/board/session` returns only `{"guest":true}`, and anonymous requests to the Live desk and Board inspector get 401. Verify the Practice action endpoint before switching.

From the operator’s machine run `fly sprites config update -s "$SPRITE" --private-service demo --url-auth public --yes`. The main address serves Practice at `/` and Live at `/?mode=live`. Only the fixed Practice POST handler connects to the isolated worker. The Live desk requires a paired browser. See the [owner code instructions](../README.md). Future releases check both services’ exposure and guest access. Before removing the marker or rolling back to older code, restore Fly authentication on the main URL.

## What happens on a merge

The listener checks the signature over the raw body, repository name and ID, and branch. Only a push to `main` triggers a build. Concurrent pushes are combined and the worker checks the latest tip again before switching. A [temporary keep-awake hold](https://docs.fly.io/sprites/sprites-2/troubleshooting) lets work finish after GitHub disconnects.

[The release script](../scripts/deploy-sprite.sh) installs locked dependencies in a new directory, tests rollback, runs the suite and builds both modes. It probes the new desk with isolated practice data, checks the public page against the build byte for byte and verifies the redirect and blocked private routes. An active call or search blocks the switch. The private data directory stays in place.

The Sprite swaps one `current` symlink, restarts Live and checks its revision, then restarts Practice and checks its revision and content. The services can be briefly unavailable or show different revisions during the restart. A failure restores the previous release. The worker records success only after both checks pass.

Compare these three values with the commit on `main`. Discard the Live response body because it can contain quotes.

```sh
fly sprites exec -s "$SPRITE" -- sh -ec '
  cd "$HOME/haggle-bells"
  cat .deployed-commit
  for path in 8080/eve/v1/board/session 8090/; do
    curl -fsS -D - -o /dev/null "http://127.0.0.1:$path" | grep -i "^x-haggle-release:"
  done
'
```

Check GitHub’s recent deliveries and the `releases` service log if these differ. Redeliver a push to retry after a busy desk or transient failure. The worker always uses the latest `main`. Revert an unwanted change on `main` to roll it back.

On Linux, `bash test/deploy-sprite.sh` exercises an isolated rollout, access checks and recovery from failed Live and Practice restarts.

## Wake Dash every morning

Sprites sleep when idle, so a timer inside the app would never fire. A [Sprite automation](https://docs.fly.io/sprites) wakes the machine instead. From the operator's machine, with `ORIGIN` set to the desk's `HAGGLE_URL`:

```sh
fly sprites automations create -s "$SPRITE" dash --paused \
  --cron '0 7 * * *' --timezone America/Los_Angeles \
  --exec --after sleep_if_woken --timeout 10m -- \
  sh -c "cd ~/haggle-bells/current && HAGGLE_DATA=\$HOME/haggle-bells/.data HAGGLE_URL=$ORIGIN node web/watch.mjs"
fly sprites automations run -s "$SPRITE" dash
fly sprites automations get -s "$SPRITE" dash
fly sprites automations resume -s "$SPRITE" dash
```

The first run should print one line, such as “All quiet. I’ll start asking around Jan 27, 2027.” When a service is within 30 days, Dash starts one request and Holly looks for shops. Dash never starts the same service twice and waits if another request is open. The check cannot approve a call.

Set `HAGGLE_ROADBOOK_URL` on the `http` service to refresh the receipts from a Roadbook service log first. If it cannot be reached, Dash uses the last copy and says so.
