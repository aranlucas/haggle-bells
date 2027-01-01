import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { test, vi, type TestContext } from "vitest";
import { demoServer } from "../scripts/serve-demo.mjs";
import { questionsFor } from "../scripts/practice-questions.ts";
import { hookServer, latestOnly } from "../scripts/deploy-hook.mjs";

async function listen(t: TestContext, server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.onTestFinished(() => {
    server.close();
    server.closeAllConnections();
  });
  return "http://127.0.0.1:" + (server.address() as AddressInfo).port;
}

test("the public service returns only the practice page, even with the private app installed on the same host", async (t) => {
  const page = "Practice with fictional offers";
  const base = await listen(t, demoServer(Buffer.from(page)));
  for (const path of ["/", "/index.html", "/?campaign=hackmas"]) {
    const r = await fetch(base + path);
    assert.equal(r.status, 200);
    assert.match(
      r.headers.get("content-security-policy") ?? "",
      /connect-src 'none'/,
    );
    assert.equal(r.headers.has("set-cookie"), false);
    assert.equal(await r.text(), page);
  }
  for (const path of [
    "/eve/v1/board",
    "/api/mcp",
    "/github",
    "/serve-demo.mjs",
    "/.data/owner.json",
  ]) {
    assert.equal((await fetch(base + path)).status, 404);
  }
  assert.equal((await fetch(base, { method: "POST" })).status, 405);
});

test("the Live switch navigates only to a fixed HTTPS sign-in gate, without forwarding any browser data", async (t) => {
  const html = Buffer.from('<div id="root" data-login></div>');
  for (const bad of [
    "",
    "http://desk.test",
    "https://desk.test/?token=example",
    "https://user@desk.test",
  ]) {
    assert.throws(() => demoServer(html, bad));
  }
  const revision = "ab".repeat(20);
  assert.throws(() => demoServer(html, "https://desk.test", "not a commit"));
  const base = await listen(t, demoServer(html, "https://desk.test", revision));
  const root = await fetch(base);
  assert.equal(root.headers.get("x-haggle-release"), revision);
  assert.equal(await root.text(), html.toString());
  assert.equal((await fetch(base + "/.deployed-commit")).status, 404);
  const response = await fetch(base + "/live", {
    redirect: "manual",
    headers: { Cookie: "practice=example" },
  });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "https://desk.test/");
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  assert.equal(response.headers.has("set-cookie"), false);
  assert.equal(await response.text(), "");
  assert.equal(
    (await fetch(base + "/live?next=other", { redirect: "manual" })).status,
    404,
  );
  assert.equal(
    (await fetch(base + "/live", { method: "POST", redirect: "manual" }))
      .status,
    405,
  );
  assert.equal((await fetch(base + "/eve/v1/board/session")).status, 404);
  assert.equal((await fetch(base + "/?mode=live")).status, 200);
});

test("Practice accepts just bounded question briefs and never forwards request headers or private state", async (t) => {
  const html = Buffer.from('<div id="root" data-login></div>');
  const seen: unknown[] = [];
  const questions = questionsFor(async (info) => {
    seen.push(info);
    if (info.job === "server failure")
      throw new Error("sensitive upstream data");
    if (info.job === "bad response")
      return { service: "email me", questions: [] };
    return {
      service: "tailor",
      questions: [
        {
          field: "detail",
          label: "Fabric",
          prompt: "What material is the suit?",
          choices: ["Silk", "Velvet"],
        },
      ],
    };
  });
  const base = await listen(
    t,
    demoServer(html, "https://desk.test", "", questions),
  );
  const url = base + "/questions";
  const headers = {
    "X-Haggle-Practice": "1",
    "Content-Type": "application/json",
    Cookie: "haggle_owner=mock",
  };
  const body = JSON.stringify({ job: "Hem a suit", controls: [] });
  const send = (body: string) => fetch(url, { method: "POST", headers, body });
  assert.match(
    (await fetch(base)).headers.get("content-security-policy")!,
    /connect-src 'self'/,
  );
  assert.equal((await fetch(url)).status, 405);
  assert.equal(
    (await fetch(url + "?id=x", { method: "POST", headers, body })).status,
    404,
  );
  assert.equal((await fetch(url, { method: "POST", body })).status, 403);
  assert.equal(
    (
      await fetch(url, {
        method: "POST",
        headers: { ...headers, "Content-Type": "text/plain" },
        body,
      })
    ).status,
    415,
  );
  assert.equal(
    (
      await fetch(url, {
        method: "POST",
        headers: { ...headers, "Sec-Fetch-Site": "cross-site" },
        body,
      })
    ).status,
    403,
  );
  assert.equal((await send("x".repeat(2049))).status, 413);
  assert.equal((await send("{")).status, 400);
  for (const extra of [
    { model: "custom" },
    { tools: [] },
    { area: "Tacoma" },
    { job: "call me now" },
  ]) {
    assert.equal(
      (await send(JSON.stringify({ ...JSON.parse(body), ...extra }))).status,
      400,
    );
  }
  for (const path of ["/pip.mjs", "/.data", "/eve/v1/board", "/questions/"]) {
    assert.equal((await fetch(base + path)).status, 404);
  }
  assert.deepEqual(seen, []);
  const response = await send(body);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("access-control-allow-origin"), null);
  assert.equal(response.headers.get("set-cookie"), null);
  assert.match(await response.text(), /What material is the suit/);
  assert.deepEqual(seen, [JSON.parse(body)]);
  for (const job of ["server failure", "bad response"]) {
    const failed = await send(JSON.stringify({ job, controls: [] }));
    assert.equal(failed.status, 503);
    assert.equal(await failed.text(), "");
  }
  for (let n = 0; n < 5; n++) assert.equal((await send(body)).status, 200);
  assert.equal((await send(body)).status, 429);
  assert.equal(seen.length, 8);
});

test("only signed main pushes for the configured repo can notify the release worker", async (t) => {
  let starts = 0;
  const secret = randomBytes(32).toString("hex");
  const repository = { full_name: "sample/project", id: 1234 };
  const base = await listen(
    t,
    hookServer({
      secret,
      repository: repository.full_name,
      repositoryId: String(repository.id),
      notify: (...args: unknown[]) => {
        assert.deepEqual(args, []);
        starts++;
      },
    }),
  );
  const send = async (event: string, body: object) => {
    const data = JSON.stringify(body);
    const signature = createHmac("sha256", secret).update(data).digest("hex");
    return (
      await fetch(base + "/github", {
        method: "POST",
        body: data,
        headers: {
          "x-hub-signature-256": "sha256=" + signature,
          "x-github-event": event,
        },
      })
    ).status;
  };
  const main = { repository, ref: "refs/heads/main", deleted: false };
  assert.equal((await fetch(base + "/")).status, 404);
  assert.equal(
    (
      await fetch(base + "/github", {
        method: "POST",
        body: JSON.stringify(main),
      })
    ).status,
    403,
  );
  const signed = createHmac("sha256", secret)
    .update(JSON.stringify(main))
    .digest("hex");
  const headers = {
    "x-hub-signature-256": "sha256=" + signed,
    "x-github-event": "push",
  };
  assert.equal(
    (
      await fetch(base + "/github", {
        method: "POST",
        headers,
        body: JSON.stringify(main) + " ",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await fetch(base + "/github", {
        method: "POST",
        headers,
        body: "a".repeat(2 * 1024 * 1024 + 1),
      })
    ).status,
    413,
  );
  assert.equal(await send("ping", { repository }), 204);
  assert.equal(
    await send("push", {
      ...main,
      repository: { ...repository, full_name: "other/project" },
    }),
    403,
  );
  assert.equal(await send("push", { ...main, ref: "refs/heads/topic" }), 204);
  assert.equal(await send("push", { ...main, deleted: true }), 204);
  assert.equal(
    await send("push", { ...main, repository: { ...repository, id: 123 } }),
    403,
  );
  assert.equal(await send("pull_request", main), 204);
  assert.equal(starts, 0);
  assert.equal(await send("push", main), 202);
  assert.equal(starts, 1);
});

test("a burst of updates while a release is running checks main once more", async () => {
  let attempts = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const run = latestOnly(async () => {
    attempts++;
    await gate;
  });
  const first = run();
  await Promise.all([run(), run(), run()]);
  assert.equal(attempts, 1);
  release();
  await first;
  assert.equal(attempts, 2);
});

test("single site forwards only practice data, never owner credentials", async (t) => {
  const { POST } = await import("../app/practice/route.ts");
  const old = process.env;
  process.env = {
    ...old,
    HAGGLE_SINGLE_SITE: "yes",
    HAGGLE_URL: "https://desk.test",
  };
  t.onTestFinished(() => {
    process.env = old;
  });
  let forwarded = 0;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "http://127.0.0.1:8090/practice");
    const headers = new Headers(init.headers);
    assert.equal(headers.has("cookie"), false);
    assert.equal(headers.has("authorization"), false);
    assert.equal(init.redirect, "error");
    forwarded++;
    return Response.json(
      { ok: true },
      { headers: { "Set-Cookie": "never=forward" } },
    );
  });
  const post = (origin: string, body = "{}") =>
    POST(
      new Request("https://desk.test/practice", {
        method: "POST",
        headers: {
          origin,
          "content-type": "application/json",
          "x-haggle-practice": "1",
          cookie: "haggle_owner=private",
          authorization: "secret",
        },
        body,
      }),
    );
  assert.equal((await post("https://other.test")).status, 403);
  assert.equal(
    (await post("https://desk.test", "a".repeat(65537))).status,
    413,
  );
  const ok = await post("https://desk.test");
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.has("set-cookie"), false);
  assert.equal(forwarded, 1);
});
