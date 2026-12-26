# Haggle Bells

A tacky personal agent that phones businesses for quotes, checks the fine print and bargains with the truth. Built for Fly.io Hack-mas, December 26, 2026 to January 1, 2027.

## How it works

1. You describe one job and what the price must include.
2. It proposes a call to each business. Nothing is dialled until you approve that exact call.
3. Code reads each quote: a total counts only if someone at the business said it out loud, unexplained fees are flagged, and quotes that skip part of the work are not comparable.
4. It proposes one callback each. The only outside price it may mention is a real, comparable, recent quote.
5. After each call, code listens back to the assistant's side. A made-up price, a promise or posing as a person sets that result aside.
6. You pick. It never books, pays or says yes.

It says it is an AI and is taking notes, calls only the main line a business publishes, and never puts your price limit into a call.

## Run

Node 22.18 or newer. `npm ci`, then `npm run check` for types and tests, `npm run build` and `npm start`.

| Setting | Meaning |
| --- | --- |
| `HAGGLE_URL` | This agent's own public address. Needed for sign-in. |
| `HAGGLE_GATEWAY` | The call agent's address. Without it, the shops are made up and nothing is dialled. |
| `HAGGLE_JOB` | A JSON file with the `job` and `businesses`. Needed for real calls. Name it `*.local.json` to keep it out of git. |
| `HAGGLE_LINE` | Optional: refuse to call if the outgoing line has changed. |
| `HAGGLE_DATA` | Where quotes, the sign-in and the owner key are kept. Default `data`. |

Open `HAGGLE_URL/owner?key=...` once with the key from `data/owner.json`. Nobody else can see or do anything. `npm run build:preview` writes a practice page that runs with no server.

## What is older work

Real calls go through the owner's existing DIGITS call agent, a separate project from before Hack-mas. `src/digits.ts` is the only link to it. Everything in this repository was written during Hack-mas.

## Not done yet

- A real sign-in and a real call: both are tested only against a stand-in
- Running on a Sprite, with a connector
