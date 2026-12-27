import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { demoServer } from "../scripts/serve-demo.mjs";
import { hookServer, latestOnly } from "../scripts/deploy-hook.mjs";

async function listen(t: TestContext, server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.close(); server.closeAllConnections(); });
  return "http://127.0.0.1:" + (server.address() as AddressInfo).port;
}

test("the public service returns only the practice page, even with the private app installed on the same host", async t => {
  const page = "Practice with fictional offers";
  const base = await listen(t, demoServer(Buffer.from(page)));
  for (const path of ["/", "/index.html", "/?campaign=hackmas"]) {
    const r = await fetch(base + path);
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-security-policy") ?? "", /connect-src 'none'/);
    assert.equal(r.headers.has("set-cookie"), false);
    assert.equal(await r.text(), page);
  }
  for (const path of ["/eve/v1/board", "/api/mcp", "/github", "/serve-demo.mjs", "/.data/owner.json"]) {
    assert.equal((await fetch(base + path)).status, 404);
  }
  assert.equal((await fetch(base, { method: "POST" })).status, 405);
});

test("the Live switch navigates only to a fixed HTTPS sign-in gate, without forwarding any browser data", async t => {
  const html = Buffer.from('<div id="root" data-login></div>');
  for (const bad of ["", "http://desk.test", "https://desk.test/?token=example", "https://user@desk.test"]) {
    assert.throws(() => demoServer(html, bad));
  }
  const revision = "ab".repeat(20);
  assert.throws(() => demoServer(html, "https://desk.test", "not a commit"));
  const base = await listen(t, demoServer(html, "https://desk.test", revision));
  const root = await fetch(base);
  assert.equal(root.headers.get("x-haggle-release"), revision);
  assert.equal((await root.text()), html.toString());
  assert.equal((await fetch(base + "/.deployed-commit")).status, 404);
  const response = await fetch(base + "/live", { redirect: "manual", headers: { Cookie: "practice=example" } });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "https://desk.test/");
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  assert.equal(response.headers.has("set-cookie"), false);
  assert.equal(await response.text(), "");
  assert.equal((await fetch(base + "/live?next=other", { redirect: "manual" })).status, 404);
  assert.equal((await fetch(base + "/live", { method: "POST", redirect: "manual" })).status, 405);
  assert.equal((await fetch(base + "/eve/v1/board/session")).status, 404);
  assert.equal((await fetch(base + "/?mode=live")).status, 200);
});

test("only signed main pushes for the configured repo can notify the release worker", async t => {
  let starts = 0;
  const secret = randomBytes(32).toString("hex");
  const repository = { full_name: "sample/project", id: 1234 };
  const base = await listen(t, hookServer({
    secret, repository: repository.full_name, repositoryId: String(repository.id),
    notify: (...args: unknown[]) => { assert.deepEqual(args, []); starts++; },
  }));
  const send = async (event: string, body: object) => {
    const data = JSON.stringify(body);
    const signature = createHmac("sha256", secret).update(data).digest("hex");
    return (await fetch(base + "/github", { method: "POST", body: data,
      headers: { "x-hub-signature-256": "sha256=" + signature, "x-github-event": event } })).status;
  };
  const main = { repository, ref: "refs/heads/main", deleted: false };
  assert.equal((await fetch(base + "/")).status, 404);
  assert.equal((await fetch(base + "/github", { method: "POST", body: JSON.stringify(main) })).status, 403);
  const signed = createHmac("sha256", secret).update(JSON.stringify(main)).digest("hex");
  const headers = { "x-hub-signature-256": "sha256=" + signed, "x-github-event": "push" };
  assert.equal((await fetch(base + "/github", { method: "POST", headers, body: JSON.stringify(main) + " " })).status, 403);
  assert.equal((await fetch(base + "/github", { method: "POST", headers, body: "a".repeat(2 * 1024 * 1024 + 1) })).status, 413);
  assert.equal(await send("ping", { repository }), 204);
  assert.equal(await send("push", { ...main, repository: { ...repository, full_name: "other/project" } }), 403);
  assert.equal(await send("push", { ...main, ref: "refs/heads/topic" }), 204);
  assert.equal(await send("push", { ...main, deleted: true }), 204);
  assert.equal(await send("push", { ...main, repository: { ...repository, id: 123 } }), 403);
  assert.equal(await send("pull_request", main), 204);
  assert.equal(starts, 0);
  assert.equal(await send("push", main), 202);
  assert.equal(starts, 1);
});

test("a burst of updates while a release is running checks main once more", async () => {
  let attempts = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const run = latestOnly(async () => { attempts++; await gate; });
  const first = run();
  await Promise.all([run(), run(), run()]);
  assert.equal(attempts, 1);
  release();
  await first;
  assert.equal(attempts, 2);
});
