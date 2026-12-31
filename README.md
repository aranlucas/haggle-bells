# Haggle Bells

**Shop for the same job, even when the first request is a typo.** A crew of elves on a Fly.io Sprite checks the work, reads local shop pages, and makes the calls you approve. The elves show the exact words behind each price, catch missing fees and can ask a shop to beat a comparable offer with one more approval.

**[Try AI Practice](https://haggle-bells-dtpg.sprites.app/)** · [One-minute walkthrough](docs/demo.md) · [Fly.io Hack-mas](https://fly.io/hackmas/)

**Practice** needs no account. Try “Repair a cracked bridge on my acoustic guitar in Tacoma.” Pip sends the job description to a model for questions. Holly looks up real shops. Vercel Board coordinates the work. Practice simulates calls, prices and callbacks without contacting a business. Leave out private information. Each tab gets a temporary server desk that expires after 30 minutes of inactivity. Reloading starts a new session.

**New: Dash, the car elf.** Paste old service receipts, or choose **Open the sample glovebox**. Dash reads them, works out how far you drive in a year and names the date of the next service. The shop's $689 package includes two filters the receipts show were already replaced, so Dash leaves them out. On a Live desk a daily Sprite automation wakes Dash, who can start the request and have Holly find shops 30 days ahead. Every call still waits for you. [See it in a minute](docs/demo.md).

**Challenge: Beat the Elf.** You run the shop and Holly calls for a price. Talk or type and see who bargains better. Voice uses the Sprite's Deepgram connector. The app finds a connected one by itself in single-site mode. Without it you can still type.

**Live** on the same site requires an owner sign-in. Choose **Live → Sign in with WorkOS** and verify the configured owner email, or enter the one-time code from a paired browser or the Sprite command below. A code expires after five minutes and grants owner access for 14 days. Keep it private. Use **Sign out of Live** on shared devices.

```sh
fly sprites exec -s haggle-bells -- sh -c 'cd ~/haggle-bells/current && HAGGLE_DATA="$HOME/haggle-bells/.data" node web/code.mjs'
```

To enable WorkOS AuthKit on your own desk, register `${HAGGLE_URL}/eve/v1/board/workos/callback` as a [redirect URI](https://workos.com/docs/reference/authkit/redirect-uri). Set `WORKOS_CLIENT_ID`, `WORKOS_API_KEY` and `HAGGLE_OWNER_EMAIL` on the Live server only. The Sprite launcher can read these three settings from a mode-600 `$HAGGLE_DATA/workos.env` file. Restart the service after changes. Use HTTPS or localhost. Without these settings the code flow remains available.

WorkOS verifies identity before the app issues its existing 14-day owner cookie. A different account, an unverified email or an impersonated session cannot open Live. Signing out clears this browser’s Live cookie. Changing the configured email does not revoke existing cookies. DIGITS authorization and call approval remain separate.

Switching modes never copies a draft, shares quotes or approves a call. To watch real Vercel Board tasks move between agents using a fictional job, run the local practice desk below.

![A ringing red rotary phone with brass bells and blank price tags on green velvet.](docs/images/cover.jpg)

## Try it privately

Use Node 24 or newer and configure the model and search connector described below. From a fresh checkout, run the following commands.

```sh
pnpm install --frozen-lockfile
pnpm run practice
```

Open the local address printed in that terminal. Each launch starts a fresh loopback-only practice desk with real [Vercel Board](https://vercel.com/docs/board) tasks, web research and AI-simulated calls. For a separate scripted offline exercise, explicitly run `pnpm run practice --offline`. Other browsers on this machine can see that practice run. Ctrl+C closes the server and removes its temporary session.

For the portable offline version, run `pnpm run build:preview` and open `dist-preview/index.html` directly in a browser. This one file includes its fonts, artwork and scripts. No server, Board service, network or phone client is needed. Its local notes disappear on refresh.

Choose **Try the Subaru example**, then **Check my request**. Answer “Seattle, installed, I’m not sure if I need rotors.” Open a shop, check the script, and run the practice calls. Compare the totals before picking a winner. Try the separately reviewed price match, then toggle **What if I need rotors?** to see how the decision changes. **New request** opens a blank workflow. Use **My requests** to resume another request with its last submitted details, calls and quotes. Unsubmitted descriptions stay in the current tab. **Reset** clears only the selected request.

## How the crew works

- **Dash** keeps the car's receipts. A model finds the dates, odometer readings and finished work. Code then matches each quote to the receipt word for word and drops anything it cannot find. Dates and mileage are plain arithmetic, using [Subaru's schedule](https://cdn.subarunet.com/stis/doc/warrantyBooklet/2020_war_and_maint__020720.pdf). Missing proof is marked **Check first**, never assumed done or due. The notebook stays in the desk's data directory. VINs, phone numbers and emails are removed before the model sees a receipt.
- **Pip** uses the Vercel AI SDK to suggest a trade and up to three questions when you start a job. An [oil change](docs/demo.md#try-a-different-job) might need oil type and filter preference. A guitar repair might need string type. A complete request can go straight to review. Pick an answer, write your own or skip an optional one. Confirmed details follow every shop and callback. AI Practice reports model failures so you can retry. The offline exercise uses built-in prompts.
- **The desk** validates the answers and keeps required choices explicit. For the [US 2020 Forester](https://www.subaru.com/services/vehicles/pdf/trimComparison/2020/FOR#page=4), rear brakes use discs. “I'm not sure” asks about inspection, its cost and a separate installed price for both rotors if needed. Other vehicles require the shop to confirm fit.
- **Holly** claims the research task after the scope report. ZeroRouter searches use a service, area and any requested public business names. The site reader checks service, locality, a published local number, ambiguity and duplicate listings. A ZIP search can miss shops just across the boundary. Review the links, switch to a town or add an owner-confirmed main line. A listing proves neither a price nor availability.
- **Tinsel, Nutmeg and Figgy** each handle a shop. The server checks the owner's reviewed number, scope, script and permissions. It saves the call and verifies the handoff before dialing. Starts are serial. You can drop a waiting shop or stop a round.
- **Clove** reviews the callers’ reports and the underlying evidence. A recent price for the full job can back a match. Missing work, conditional estimates and unsupported fees stay visible for clarification. Optional prices never count as common totals. The what-if control uses only explicit additional prices and labels the sums as calculations.

## Practice with real shop research

With the search connector or direct key configured as described below, run `pnpm run practice`. This starts a temporary local desk with real model questions, shop research, Vercel Board tasks, approvals, and price comparisons. Only the phone conversations are simulated, including all prices, availability and callbacks. These are not offers from the listed businesses. Job details go to the configured model and public search terms go to search. No phone credentials are passed to the launcher’s child processes.

After you approve a simulated call, the model gets the requested work and optional items to invent a shop response, itemized prices and a negotiation limit. The desk calculates the total and saves the fictional terms for callbacks. A timeout or invalid response fails the simulation without creating a quote. The model has no dialing tools. The separate transcript summary setting still applies.

For a persistent private desk, set `HAGGLE_PRACTICE=web`. This ignores the phone gateway and keeps practice data separate from live, web-only, and offline sessions. The public demo uses the same web practice workflow with separate temporary storage per tab.

## Live search without a phone

For local testing, configure the connector or key below in your environment, then run this in a fresh shell. Keep the same port and origin throughout.

```sh
export HAGGLE_DATA="$(mktemp -d)" HAGGLE_URL=http://localhost:3000
export HAGGLE_RESEARCH=web HAGGLE_PRACTICE=no HAGGLE_GATEWAY="" PORT=3000
pnpm run build
pnpm start -H 127.0.0.1 -p "$PORT"
```

Open `HAGGLE_URL`. A signed-in browser sees the current desk. Everyone else can try the whole demo immediately in a blank, tab-local practice session. To see private results in a fresh browser, expand **My quotes** and enter a one-time code. Generate it under **Connect another browser** on a signed-in desk, or run `node web/code.mjs` on the server with the same `HAGGLE_DATA`. It works once, expires in five minutes and gives that browser owner access for 14 days. A loopback address works only on the same computer. Keep credentials, Board files and calls private. Save the data directory path if you plan to reopen this desk.

**Web only** stops at a sourced shortlist. To use a shop you know, open **Edit request or name shops**. You can confirm a published business line manually if the site is unavailable. The app keeps practice, web-only and live jobs, remembered locations and Board records separate. Configuring the gateway selects live mode even when web research is enabled. `HAGGLE_PRACTICE=yes` always forces practice.

## Run on your own Fly.io Sprite

Use a dedicated, private Sprite. Install Node 24+, copy the checkout, run `pnpm install --frozen-lockfile` and configure its service environment. Set up a **Sprites Custom API connector** for the OpenAI-compatible ZeroRouter API. Point `HAGGLE_MODEL_URL` at the connector’s base ending in `/v1`. The connector adds the upstream credential outside the Sprite. With no local key the same connector needs to accept `POST /v1/search`. To use a direct key, set `ZEROROUTER_ROOT` to your trusted HTTPS provider origin (without /v1) and `ZEROROUTER_API_KEY` to its key. Search will use that origin. Chat can still use the connector. Use the web-only settings above to verify research first.

**Optional Pinecone ranking.** In the [Fly dashboard](https://fly.io/dashboard), open Sprites → Connectors → Add connector → Pinecone. Configure a key with inference access there, authorize the private Sprite and test the connector’s API Usage example. Set `HAGGLE_PINECONE_RERANK_URL` in the desk service to the full gateway URL for [POST /rerank](https://docs.pinecone.io/reference/api/2026-04/inference/rerank). Keep the key in Fly. No vector index is needed.

When at least two candidate pages remain, Holly sends the public service and area plus search titles and snippets to Pinecone. The request excludes the private draft, budget, call transcripts and page URLs. Pinecone’s order determines which pages get read first within the 12-page limit, with at most two per site. Each shop still has to pass the same page checks. To verify, run a web-only search and open **Checked the shortlist** on the Board. It reports whether Pinecone ranked the results or the original order was used after a failure. Leaving the setting unset disables ranking. Offline practice never calls Pinecone.

Set `HAGGLE_URL` to the exact private HTTPS origin, `PORT=8080` and `HAGGLE_DATA` to an owner-only persistent directory. Run `pnpm run build` with the service environment, then use `./sprite-start.sh` as the service on port 8080. The launcher clears a leftover Eve process for this desk after an interrupted run. Use one process per desk. If setting `EVE_NEXT_PRODUCTION_PORT`, use the same value at build and runtime.

Every merge to `main` [releases Practice and Live together](docs/deploy.md) on the same Sprite. A signed push starts a clean build and test run. The Sprite checks both services and rolls back if either fails. Live keeps its sign-in settings, connectors and data.

| Setting                          | What it controls                                                                                                                                                                                                          |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HAGGLE_PRIVATE_ADDRESS=yes`     | Trust the host’s sign-in as owner access. Use only when every person allowed through is an owner. The app rechecks the private address and locks out host-based access if the check fails. Otherwise use a one-time code. |
| `HAGGLE_AREA`                    | Initial town or ZIP before one is saved. You can change it on the request.                                                                                                                                                |
| `HAGGLE_ROADBOOK_URL`            | Optional HTTPS origin of a [Forester Roadbook](https://github.com/aranlucas/subaru) service log. Dash copies completed work, dates and mileage from it before each check. Costs and notes stay there. Live only.          |
| `HAGGLE_DATA`                    | Defaults to `.data`. Keep this out of source control, exports and recordings.                                                                                                                                             |
| `HAGGLE_SEARCH_MCP_URL`          | Optional Eve search endpoint. The default is `http://127.0.0.1:$PORT/api/mcp` with a local access check.                                                                                                                  |
| `HAGGLE_GATEWAY`                 | The owner's DIGITS service origin. Omit for practice or use an empty value with `HAGGLE_RESEARCH=web` for research only.                                                                                                  |
| `HAGGLE_CALLER`                  | Required for real calls. Only the first name is used.                                                                                                                                                                     |
| `HAGGLE_CALLBACK`                | Optional callback number in international format. Defaults to the authenticated line. The agent gives it to the shop.                                                                                                     |
| `HAGGLE_PRIVATE_TRANSCRIPTS=yes` | Skip sending call transcripts to the model for Board captions. Chat and discussion replies can still use the configured model.                                                                                            |

## Who can authorize a call

Use **Sign in to DIGITS** on a live desk. The registered redirect is `${HAGGLE_URL}/eve/v1/board/signin/done`. The sign-in screen can grant ongoing access to texts, contacts and call history as well as calls. Review that permission before connecting. Signing in alone never starts a call.

- Review the numbers, common request and permissions. Approve a single dial or the displayed first round. A callback or retry always requires a separate approval. Only the private owner controls can authorize a call. A search result, model, Board post, refresh or stale screen cannot.
- The caller asks for a quote, identifies itself honestly if asked and never shares your ceiling. Any scope change needs explicit permission on the call agent’s Calls page. A denial wins. No booking, purchase, agreement or payment is authorized.
- Callers report the shop’s words, the price and missing information. Code checks what the caller said too. Unsupported totals, incomplete work, conflicting charges or an unsafe call cannot support a price match. Only complete quotes within 14 days qualify. The **Pick** button saves a choice and cancels pending callbacks.
- **Break room board** shows who found what. Open Vercel Board to inspect the underlying tasks. The server validates claims, result references and the typed work behind the reports. Reply to an elf with `@Tinsel` or use **Keep rival prices private** to change pending callbacks. A new script always needs fresh review. Freeform notes never become phone instructions.
- Use a gateway with authenticated `GET /v1/call-readiness`. If a dial response is lost, the app looks up the original request key. It never resends the dial. An unconfirmed hangup or interrupted call blocks the queue. Check call history before manually retrying. A restart discards pending approvals.

## Verification and source

```sh
pnpm run check
pnpm run build
pnpm run build:preview
```

The tests exercise ordinary language, incomplete and conflicting prices, untrusted pages, the built [Eve](https://eve.dev) agent, actual local Board tasks, the search route, a stand-in DIGITS gateway and the bundled offline walkthrough. No test needs a real phone line.

- `agent/lib/desk.ts` and `agent/lib/crew.ts` coordinate the job and Board handoffs. `agent/lib/callboard.ts` handles the discussion and callback tasks. The owner-only Board viewer is at `/eve/v1/callboard`.
- `src/intake.ts`, `src/research.ts` and `agent/lib/page.ts` handle requests and public evidence. `mcp/search.ts` handles ZeroRouter search.
- `src/engine.ts`, `src/plan.ts`, `src/quote.ts` and `src/audit.ts` govern consent, scripts and price evidence. `src/check-notes.ts` displays partial figures separately.
- The Next.js app and offline rehearsal share `app/_components`, `src/workshop.ts` and `src/practice.ts`.

Three earlier projects by the owner helped here. Dash's schedule and mileage estimate follow the owner's Forester Roadbook project. The separate DIGITS call agent handles real calls via `src/digits.ts`. The Eve setup and test doubles follow the owner's digits-agent project.

## Local code checks

Run `pnpm run lint` for repository-wide correctness checks. Husky checks staged
source files and applies the complete Oxforge preset to new files. Use
`pnpm run lint:strict` to see outstanding findings across existing files.
