import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { WorkOS } from "@workos-inc/node";
import { workosLogin } from "../src/workos.ts";

const config = {
  apiKey: "sk_test_fake",
  clientId: "client_fake",
  email: "owner@example.org",
};
const desk = {
  self: "https://example.org",
  ownerCookie: () => "haggle_owner=private",
};
const start = desk.self + "/eve/v1/board/workos";

test("AuthKit binds Live to the initiating browser and verified owner", async () => {
  const auth = new WorkOS(config.apiKey).userManagement;
  const login = (request: Request) => workosLogin(request, desk, config, auth);
  const response = await login(new Request(start));
  assert.equal(response.status, 303);
  const params = new URL(response.headers.get("location")!).searchParams;
  assert.equal(params.get("redirect_uri"), start + "/callback");
  assert.equal(params.get("code_challenge_method"), "S256");
  const cookie = response.headers.get("set-cookie")!;
  assert.match(cookie, /HttpOnly; SameSite=Lax; Max-Age=600; Secure/);
  const ticket = cookie.split(";")[0]!;
  const state = params.get("state")!;
  const finish = (value = state, browser = ticket) =>
    login(
      new Request(start + "/callback?code=one&state=" + value, {
        headers: { cookie: browser },
      }),
    );
  let identity = { email: "stranger@example.org", emailVerified: true };
  let impersonator = false;
  const exchange = vi.fn(async (input: { codeVerifier: string }) => {
      assert.equal(input.codeVerifier, ticket.split(".")[1]);
      return { user: identity, impersonator: impersonator ? {} : undefined };
    },
  );
  Object.assign(auth, { authenticateWithCode: exchange });
  const denied = (result: Response) => {
    assert.equal(result.headers.get("location"), "/?mode=live&auth=failed");
    assert.doesNotMatch(result.headers.get("set-cookie")!, /haggle_owner/);
  };
  denied(await finish("wrong"));
  denied(await finish(state, ""));
  assert.equal(exchange.mock.calls.length, 0);
  denied(await finish());
  identity = { email: config.email, emailVerified: false };
  denied(await finish());
  identity.emailVerified = true;
  impersonator = true;
  denied(await finish());
  impersonator = false;
  const ok = await finish();
  assert.equal(ok.headers.get("location"), "/?mode=live");
  assert.deepEqual(ok.headers.getSetCookie(), [
    desk.ownerCookie(),
    cookie.replace(/=.+?;/, "=;").replace("Max-Age=600", "Max-Age=0"),
  ]);
  exchange.mockImplementationOnce(async () => {
    throw new Error("provider failed");
  });
  denied(await finish());
});
