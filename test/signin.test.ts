import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, vi } from "vitest";
import { Pairing } from "../src/pairing.ts";
import { PrivateFile, SignIn, type Grant } from "../src/signin.ts";

test("DIGITS registers native loopback and HTTPS web clients with exactly their own redirect", async (t) => {
  const data = await mkdtemp(join(tmpdir(), "elf-oauth-test-"));
  t.onTestFinished(() => rm(data, { recursive: true, force: true }));
  const gateway = "https://calls.example";
  const done = "/eve/v1/board/signin/done";
  const issuer = "https://auth.example";
  for (const [self, kind] of [
    ["http://localhost:8844", "native"],
    ["http://127.0.0.1:5176", "native"],
    ["https://workshop.example", "web"],
    ["http://localhost.example", "invalid"],
  ] as const) {
    const registered: Array<{
      application_type: string;
      redirect_uris: string[];
    }> = [];
    const signIn = new SignIn({
      gateway,
      self,
      done,
      store: new PrivateFile<Grant>(join(data, "grant.json")),
      fetch: async (request, init) => {
        assert.notEqual(
          kind,
          "invalid",
          "Non-local HTTP refused before discovery",
        );
        const url = String(request);
        if (url === gateway + "/.well-known/oauth-protected-resource/mcp") {
          return Response.json({
            resource: gateway + "/mcp",
            authorization_servers: [issuer],
          });
        }
        if (url === issuer + "/.well-known/oauth-authorization-server") {
          return Response.json({
            issuer,
            authorization_endpoint: issuer + "/auth",
            token_endpoint: issuer + "/token",
            registration_endpoint: issuer + "/reg",
          });
        }
        assert.equal(url, issuer + "/reg");
        registered.push(JSON.parse(String(init?.body)));
        return Response.json({ client_id: "local-test" });
      },
    });
    if (kind === "invalid") {
      await assert.rejects(signIn.start(), /HTTPS/);
      continue;
    }
    const auth = new URL(await signIn.start());
    assert.equal(registered.length, 1);
    assert.equal(registered[0]?.application_type, kind);
    assert.deepEqual(registered[0]?.redirect_uris, [self + done]);
    assert.equal(auth.searchParams.get("redirect_uri"), self + done);
    assert.equal(auth.searchParams.get("code_challenge_method"), "S256");
    await assert.rejects(
      signIn.finish(new URLSearchParams({ state: "stale", code: "denied" })),
      /expired/,
    );
    assert.equal(await signIn.linked(), false);
  }
});

test("a browser code expires, is bound to this desk, limits guesses and works only once", async (t) => {
  const data = await mkdtemp(join(tmpdir(), "elf-browser-"));
  t.onTestFinished(() => rm(data, { recursive: true, force: true }));
  vi.useFakeTimers({ toFake: ["Date"] });
  t.onTestFinished(() => { vi.useRealTimers(); });
  const signed = new Pairing(data, "first");
  const desk = new Pairing(data, "first");
  const { code } = await signed.issue();
  assert.match(code, /^\d{8}$/);
  assert.equal(await new Pairing(data, "second").redeem(code), false);
  assert.equal(
    (await Promise.all([desk.redeem(code), desk.redeem(code)])).filter(Boolean)
      .length,
    1,
  );
  assert.equal(await signed.redeem(code), false);

  const bad = await signed.issue();
  const wrong = bad.code === "00000000" ? "10000000" : "00000000";
  for (let i = 0; i < 5; i++) assert.equal(await desk.redeem(wrong), false);
  assert.equal(await desk.redeem(bad.code), false);

  const stale = await signed.issue();
  vi.advanceTimersByTime(300_000);
  assert.equal(await desk.redeem(stale.code), false);
});
