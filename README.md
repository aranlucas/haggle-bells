# Haggle Bells

A tacky personal agent that phones businesses for quotes, checks the fine print and bargains with the truth. Built for Fly.io Hack-mas, December 26, 2026 to January 1, 2027.

## How it works

1. You tell the agent in chat what you need. It searches the web for local shops, reads each shop's own page for its number, and puts one call per shop on the board. Code refuses any number that came from neither the search nor you.
2. Nothing is dialled until you press the button on that exact call. The model has no tool that can place, approve or change a call.
3. Code reads each quote: a total counts only if someone at the business said it out loud, unexplained fees are flagged, and quotes that skip part of the work are not comparable.
4. It proposes one callback each. The only outside price it may mention is a real, comparable, recent quote.
5. After each call, code listens back to the assistant's side. A made-up price, a promise or posing as a person sets that result aside.
6. You pick. It never books, pays or says yes.

It says it is an AI and is taking notes, calls only the main line a business publishes, and never puts your price limit into a call.

## Run

Built with [eve](https://eve.dev) for the agent and Next.js for the screen. Node 24 or newer. `npm ci`, then `npm run check` for types and tests, `npm run build` and `npm start`. `npm start` and the Sprite's `sprite-start.sh` start the loopback web search MCP server beside Next.

| Setting | Meaning |
| --- | --- |
| `HAGGLE_URL` | This agent's own public address. Needed for sign-in and for button presses. |
| `HAGGLE_GATEWAY` | The call agent's address. Without it, the shops' answers are made up and nothing is dialled. |
| `HAGGLE_CALLER` | Your full name, said on every call. Needed for real calls. |
| `HAGGLE_CALLBACK` | Optional: the number shops can reach you at, said on every call. Without it, that is the line your call agent dials from. |
| `HAGGLE_AREA` | Optional: the city to look for shops in, such as `Seattle, WA`. Without it, the agent asks. |
| `HAGGLE_DATA` | Where quotes, the sign-in and the owner key are kept. Default `.data`. |
| `HAGGLE_PRIVATE_ADDRESS` | Set to `yes` where the host itself signs people in, such as a private Sprite. Then anyone it lets through is the owner, and no owner link is needed. The app keeps checking that strangers still get a sign-in page, and locks itself if they don't. |
| `ZEROROUTER_API_KEY` | Key for the chat model, and for web search when no gateway or `HAGGLE_MODEL_URL` is set. |
| `HAGGLE_MODEL_URL` | Optional: another OpenAI-compatible address for the chat model, such as a Sprites connector that adds the key itself. Web search also goes through this gateway when set. |
| `HAGGLE_SEARCH_URL` | Optional: full URL of the ZeroRouter search endpoint, defaulting to the gateway or `ZEROROUTER_ROOT` `/v1/search`. |
| `HAGGLE_SEARCH_MCP_URL` | Optional: MCP endpoint for web search, default `http://127.0.0.1:8766/mcp`. |
| `HAGGLE_SEARCH_MCP_PORT` | Optional: loopback port for the web search MCP server, default `8766`. |

On a Sprite, run `./sprite-start.sh` as the service on port 8080. It clears an agent left over from a killed run first.

Without that, open `HAGGLE_URL/eve/v1/board/owner?key=...` once with the key from `.data/owner.json`. Nobody else can see, chat or press anything. `npm run build:preview` writes a one-file practice page that runs with no server.

## Where things are

- `agent/`: the eve agent, its three tools, its web search MCP connection and the board's routes
- `mcp/search.ts`: the loopback web search MCP server, backed by ZeroRouter `POST /v1/search`
- `app/`: the Next.js screen
- `src/`: the rules, in plain TypeScript with no framework: what may be said, how a quote is read, who is called next
- `test/agent.test.ts`: runs the built agent against a stand-in model, call agent and sign-in service
- `test/mcp.test.ts`: calls the web search MCP server's `web_search` tool against a stand-in search service

## What is older work

Two of the owner's projects from before Hack-mas helped:

- Real calls go through the DIGITS call agent, a separate service. `src/digits.ts` is the only link to it.
- The eve setup and the way its tests swap out outside services follow the owner's digits-agent project.

Everything in this repository was written during Hack-mas.

## Not done yet

- A real sign-in and a real call: both are tested only against stand-ins
- Running on a Sprite, with a connector
