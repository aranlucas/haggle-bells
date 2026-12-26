import assert from "node:assert/strict";
import { mkdtemp, readFile, stat } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { createApp, type ServerOptions } from "../src/server.ts";
import type { View } from "../src/view.ts";

const KEY = "owner-key-for-tests";
const GATEWAY = "https://calls.example";
const AUTH = "https://auth.example/api/auth";
const running: { close(): void }[] = [];
after(() => running.forEach((app) => app.close()));

async function open(options: Partial<ServerOptions> = {}) {
  const data = options.data ?? (await mkdtemp(path.join(tmpdir(), "haggle-")));
  const app = await createApp({ self: "http://haggle.test", ownerKey: KEY, data, assets: "dist", ...options });
  await new Promise<void>((resolve) => app.listen(0, "127.0.0.1", resolve));
  running.push(app);
  const base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  const get = (url: string, headers: Record<string, string> = { cookie: `haggle_owner=${KEY}` }) => fetch(base + url, { headers, redirect: "manual" });
  const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(base + url, { method: "POST", headers: { cookie: `haggle_owner=${KEY}`, origin: "http://haggle.test", ...headers }, body: JSON.stringify(body) });
  const view = async () => (await (await get("/api/view")).json()) as View;

  return { data, get, post, view };
}

/** A stand-in for the call agent and its sign-in service. It never dials. */
function fakeAgent() {
  const seen = { calls: [] as Record<string, unknown>[], refreshes: 0, registered: undefined as Record<string, unknown> | undefined };
  const reply: typeof fetch = async (input, init) => {
    const url = String(input);

    if (url === `${GATEWAY}/.well-known/oauth-protected-resource/mcp`) {
      return Response.json({ resource: `${GATEWAY}/mcp`, authorization_servers: [AUTH] });
    }

    if (url === "https://auth.example/.well-known/oauth-authorization-server/api/auth") {
      return Response.json({ issuer: AUTH, authorization_endpoint: `${AUTH}/oauth2/authorize`, token_endpoint: `${AUTH}/oauth2/token`, registration_endpoint: `${AUTH}/oauth2/register` });
    }

    if (url === `${AUTH}/oauth2/register`) {
      seen.registered = JSON.parse(String(init?.body)) as Record<string, unknown>;

      return Response.json({ client_id: "haggle" });
    }

    if (url === `${AUTH}/oauth2/token`) {
      const form = new URLSearchParams(String(init?.body));
      seen.refreshes += form.get("grant_type") === "refresh_token" ? 1 : 0;

      // The first token is already stale, so the first call has to refresh.
      return Response.json({ access_token: `access-${seen.refreshes}`, refresh_token: `refresh-${seen.refreshes}`, expires_in: seen.refreshes ? 900 : 1 });
    }

    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer access-1");

    if (url === `${GATEWAY}/v1/calls`) {
      seen.calls.push(JSON.parse(String(init?.body)) as Record<string, unknown>);

      return Response.json({ call_id: "c1" });
    }

    return Response.json({
      call_id: "c1", completed: true, answered_at: "2026-12-26T20:00:00Z", error: null,
      findings: [{ key: "total_price", value: "$600" }, ...["pads", "labor", "fees_tax"].map((key) => ({ key: `includes_${key}`, value: "yes" }))],
      transcripts: [{ user: "assistant", text: "Hi, I'm an AI assistant." }, { user: "user", text: "$600 out the door." }],
    });
  };

  return { seen, reply };
}

test("a stranger sees nothing and another site can do nothing", async () => {
  const app = await open();
  assert.equal((await app.get("/", {})).status, 401);
  assert.equal((await app.get("/api/view", { cookie: "haggle_owner=wrong" })).status, 401);
  assert.equal((await app.get("/owner?key=wrong", {})).status, 403);
  const plan = (await app.view()).plans[0]!;
  assert.equal((await app.post("/api/approve", plan, { origin: "https://evil.example" })).status, 403);
  assert.equal((await app.view()).plans[0]?.state, "waiting");
});

test("the owner link signs the owner in and the page never shows the price limit", async () => {
  const app = await open();
  const entered = await app.get(`/owner?key=${KEY}`, {});
  assert.equal(entered.status, 303);
  assert.match(entered.headers.get("set-cookie") ?? "", /HttpOnly; SameSite=Lax/);
  assert.equal((await app.get("/")).status, 200);
  assert.doesNotMatch(JSON.stringify(await app.view()), /ceiling|70000|\$700/);
});

test("signs in once, refreshes stale access and places only the approved call", async () => {
  const { seen, reply } = fakeAgent();
  const app = await open({ gateway: GATEWAY, fetch: reply });
  const plan = (await app.view()).plans[0]!;
  assert.equal((await app.view()).linked, false);
  assert.equal((await app.post("/api/approve", plan)).status, 409);
  assert.equal(seen.calls.length, 0);

  const { url } = (await (await app.post("/api/signin", {})).json()) as { url: string };
  const approve = new URL(url);
  assert.equal(approve.searchParams.get("scope"), "digits:access offline_access");
  assert.equal(approve.searchParams.get("code_challenge_method"), "S256");
  assert.deepEqual(seen.registered?.["redirect_uris"], ["http://haggle.test/signin/done"]);
  assert.equal((await app.get("/signin/done?code=x&state=forged")).status, 409);
  // A forged return uses up the attempt, so a new one is needed.
  const again = new URL(((await (await app.post("/api/signin", {})).json()) as { url: string }).url);
  const state = again.searchParams.get("state") ?? "";
  assert.equal((await app.get(`/signin/done?code=x&state=${state}&iss=${encodeURIComponent(AUTH)}`)).status, 303);
  assert.equal((await app.view()).linked, true);
  assert.equal((await stat(path.join(app.data, "grant.json"))).mode & 0o777, 0o600);

  assert.equal((await app.post("/api/approve", { ...plan, task: "changed" })).status, 409);
  assert.equal(seen.calls.length, 0);
  assert.equal((await app.post("/api/approve", plan)).status, 200);

  for (let tries = 0; tries < 50 && (await app.view()).plans[0]?.state !== "done"; tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  const done = await app.view();
  assert.equal(done.plans[0]?.state, "done");
  assert.equal(done.quotes[0]?.total, 60_000);
  assert.equal(seen.calls.length, 1);
  assert.equal(seen.refreshes, 1);
  assert.equal((await app.post("/api/approve", plan)).status, 409);
  assert.doesNotMatch(JSON.stringify(done), /access-|refresh-/);
});

test("a restart keeps the quotes and never redials a call that was running", async () => {
  const { reply } = fakeAgent();
  const first = await open({ gateway: GATEWAY, fetch: reply });
  await first.post("/api/skip", { id: (await first.view()).plans[0]!.id });
  await new Promise((resolve) => setTimeout(resolve, 50));
  const file = path.join(first.data, "live.json");
  const saved = JSON.parse(await readFile(file, "utf8")) as { plans: { state: string }[] };
  saved.plans[1]!.state = "calling";
  await (await import("node:fs/promises")).writeFile(file, JSON.stringify(saved));
  const second = await open({ gateway: GATEWAY, fetch: reply, data: first.data });
  assert.deepEqual((await second.view()).plans.map((plan) => plan.state), ["skipped", "failed", "waiting"]);
});
