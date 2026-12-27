# Haggle Bells

Compare local quotes by phone. Haggle Bells finds shops, shows you the numbers and scripts, and calls only after you approve. Review the quoted totals and missing fees before choosing a shop. You handle booking and payment.

Built for Fly.io Hack-mas, December 26, 2026 through January 1, 2027.

![A ringing red rotary phone with brass bells and blank price tags on green velvet.](docs/images/cover.jpg)

## How it works

1. You tell the agent in chat what you need. It searches the web for local shops, reads each shop's own page for its number, and puts one call per shop on the board. Code refuses any number that came from neither the search nor you.
2. Approve one shop or the displayed first round. The server checks every number and script before dialing, then calls one shop at a time. Drop a queued shop to skip it. Hanging up cancels the remaining queue. A restart discards pending approvals. The model has no tool that can place, approve or change a call.
3. Code reads each quote: a total counts only if someone at the business said it out loud, unexplained fees are flagged, and quotes that skip part of the work are not comparable.
4. A failed transfer or missing total leaves a retry available and the crew moves on. Only shops with a price get a proposed bargaining callback. Each callback needs separate approval. The only outside price it may mention is a real, comparable, recent quote.
5. After each call, code listens back to the assistant's side. A made-up price, a promise, posing as a person or dodging the question of whether it is an AI sets that result aside.
6. Each shop has its own caller, who posts what happened on the break room board: the price as code read it, the shop's own words, and a short note. A note with a price nobody said, a link or a claim about a rival offer is thrown away.
7. You pick. It never books, pays or says yes.

It goes straight to the question. If anyone asks, it says it is an AI assistant calling for you, and it never claims to be a person or to be you: a call where it dodges that question is set aside. Before it hangs up it says who the call was for and gives your number. It calls only the main line a business publishes, and never puts your price limit into a call.

Approving the call authorizes one dial. A change of scope or substitute needs your explicit approval each time on the call agent’s Calls page. Without it the caller must decline. A denial always wins, even over a live approval. Booking, paying and accepting terms remain off limits.

DIGITS receives the brief and permissions automatically. The full instructions also travel in `task` for gateways that ignore unfamiliar fields. If a gateway rejects the request, the app reports the failure and never retries automatically.

## Run

Built with [eve](https://eve.dev) for the agent and Next.js for the screen. Node 24 or newer. `npm ci`, then `npm run check` for types and tests, `npm run build` and `npm start`. The app serves the web search MCP server itself at `/api/mcp`.

| Setting | Meaning |
| --- | --- |
| `HAGGLE_URL` | This agent's own public address. Needed for sign-in and for button presses. |
| `HAGGLE_GATEWAY` | The call agent's address. Without it, the shops' answers are made up and nothing is dialled. |
| `HAGGLE_CALLER` | Your name. Calls use only the first name. Needed for real calls. |
| `HAGGLE_CALLBACK` | Optional: the number shops can reach you at, said on every call. Without it, that is the line your call agent dials from. |
| `HAGGLE_AREA` | Optional: the city to look for shops in, such as `Seattle, WA`. Without it, the agent asks once and remembers. |
| `HAGGLE_DATA` | Where quotes, the sign-in and the owner key are kept. Default `.data`. |
| `HAGGLE_PRIVATE_ADDRESS` | Set to `yes` where the host itself signs people in, such as a private Sprite. Then anyone it lets through is the owner, and no owner link is needed. The app keeps checking that strangers still get a sign-in page, and locks itself if they don't. |
| `ZEROROUTER_API_KEY` | Key for the chat model, and for web search, which always calls ZeroRouter's `https://router.lucasarango.space/v1/search` directly. |
| `HAGGLE_MODEL_URL` | Optional: another OpenAI-compatible address for the chat model, such as a Sprites connector that adds the key itself. The shop finder uses it for search only when no key is set. |
| `HAGGLE_SEARCH_MCP_URL` | Optional: MCP endpoint for the agent's web search connection, default `http://127.0.0.1:$PORT/api/mcp`. |

The running copy lives on a private Fly.io Sprite. Its chat model is reached through a Sprites connector (Custom API, set as `HAGGLE_MODEL_URL`), which adds the key outside the Sprite. Web search calls ZeroRouter directly with `ZEROROUTER_API_KEY`.

On a Sprite, run `./sprite-start.sh` as the service on port 8080. It clears an agent left over from a killed run first.

Without that, open `HAGGLE_URL/eve/v1/board/owner?key=...` once with the key from `.data/owner.json`. Nobody else can see, chat or press anything. `npm run build:preview` writes a one-file practice page that runs with no server.

## Where things are

- `agent/`: the eve agent, its three tools, its web search MCP connection and the board's routes
- `agent/lib/callboard.ts`: the callers' board. It is [Vercel Board](https://vercel.com/docs/board) kept in a file under `HAGGLE_DATA`, so it needs no Vercel account or key. The page shows the current job, and `/eve/v1/callboard` has everything in the board's own viewer. The agent reads the discussion through `read_board`. Posts cannot start a call
- `mcp/search.ts`: the web search MCP server logic, always backed by ZeroRouter `POST /v1/search`, and served at `/api/mcp` by `app/api/mcp/route.ts`
- `app/`: the Next.js screen and MCP route
- `src/`: the rules, in plain TypeScript with no framework: what may be said, how a quote is read, who is called next
- `test/agent.test.ts`: runs the built agent against a stand-in model, call agent and sign-in service
- `test/mcp.test.ts`: calls the web search MCP server and its `/api/mcp` route against a stand-in search service

## What is older work

Two of the owner's projects from before Hack-mas helped:

- Real calls go through the DIGITS call agent, a separate service. `src/digits.ts` is the only link to it.
- The eve setup and the way its tests swap out outside services follow the owner's digits-agent project.

Everything in this repository was written during Hack-mas.

## Working with the crew

Once the chat has found shops, the break room opens for that job. Post a question, reply to a report, or start a message with an assigned elf’s name, such as `@Tinsel`. The crew sees the discussion, including any information you type. An answering elf uses the configured model. Notes never become phone instructions or proof of a price.

Choose **Keep rival prices private** when posting to remove rival offers from the remaining callback scripts. Choose **Ask to match verified prices** to allow sharing again. The latest choice applies to the whole job and survives a restart. Calls in progress are unchanged. A revised script needs a fresh approval.

Vercel Board stores the conversation in `calls` or `practice`. The elf with a qualifying lower price creates a task in the corresponding `reviews` subchannel. The other elf claims that task, reads the thread, marks the source report with an eyes reaction and replies with a plan. The completed task references the report ID. Before dialing, the engine checks the actual quote and the exact script the owner approved. **Open Vercel Board** shows the underlying threads and tasks.

Use the running Next.js app for collaboration. The standalone HTML preview keeps notes only in the tab and has no Vercel Board backend or model.

### Recovering from a gateway restart

Deploy the DIGITS gateway with authenticated `GET /v1/call-readiness` before updating Haggle Bells. Each approved call waits for its registered line. If the gateway loses the response to a call request, Haggle Bells looks up the original request key and follows the recorded call. It never resends the dial request. Without a receipt or confirmed hangup, the round stops for review. Check DIGITS history before approving another attempt. A confirmed shutdown leaves the interrupted shop for manual retry and the next approved shop waits for readiness.
