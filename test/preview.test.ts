import { sampleReceipts } from "../src/garage.ts";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, vi } from "vitest";
import { promisify } from "node:util";
import { createServer } from "node:http";
import { emptyView } from "../src/view.ts";
import { coordinate, SAMPLE } from "../src/intake.ts";

const { JSDOM, VirtualConsole } = createRequire(import.meta.url)("jsdom");

test("hosted Practice recovers from expiry without losing tab drafts or replaying reset", async (t) => {
  const out = await mkdtemp(join(tmpdir(), "bells-expiry-"));
  t.onTestFinished(() => rm(out, { recursive: true, force: true }));
  await promisify(execFile)(process.execPath, [
    "web/build.mjs",
    out,
    "--with-login",
  ]);
  const html = await readFile(join(out, "index.html"), "utf8");
  const view = {
    ...emptyView({ live: false, linked: true }),
    simulated: true,
    revision: "first",
    work: {
      id: "job",
      revision: "draft",
      phase: "details",
      draft: coordinate({ text: SAMPLE }),
    },
    requests: [{ id: "job", title: "Saved job" }],
  };
  const sent: { action: string; token?: string }[] = [];
  const { window }: { window: Window & typeof globalThis } = new JSDOM(html, {
    runScripts: "dangerously",
    url: "https://demo.test/",
    beforeParse(win: Window) {
      Object.assign(win, {
        scrollTo() {},
        fetch(url: string, init: RequestInit) {
          assert.equal(url, "/practice");
          sent.push(JSON.parse(String(init.body)));
          if (sent.length === 2)
            return Response.json({ error: "Retry later" }, { status: 503 });
          if (sent.length === 3)
            return Response.json({ error: "Reload" }, { status: 410 });
          return Response.json({ token: "session", view });
        },
      });
    },
  });
  t.onTestFinished(() => window.close());
  const doc = window.document;
  const click = async (selector: string) => {
    await vi.waitFor(() => assert.ok(doc.querySelector(selector)));
    doc.querySelector<HTMLButtonElement>(selector)!.click();
  };
  await click(".sample");
  await click(".requests button");
  await vi.waitFor(() =>
    assert.match(doc.querySelector("#requests")!.textContent, /Draft/),
  );
  await click(".sample");
  await click(".start button.primary");
  await click("button.reset");
  await vi.waitFor(() => assert.match(doc.body.textContent, /Retry later/));
  await click("button.reset");
  await vi.waitFor(() => assert.ok(doc.querySelector("#need")));
  assert.match(doc.querySelector('[role="alert"]')!.textContent, /expired/i);
  const picker = doc.querySelector<HTMLSelectElement>("#requests")!;
  assert.equal(picker.options.length, 2);
  assert.match(picker.options[1]!.text, /Draft/);
  picker.selectedIndex = 1;
  picker.dispatchEvent(new window.Event("change", { bubbles: true }));
  await vi.waitFor(() =>
    assert.equal(
      doc.querySelector<HTMLTextAreaElement>("#need")!.value,
      SAMPLE,
    ),
  );
  await click(".start button.primary");
  await vi.waitFor(() => assert.ok(doc.querySelector("button.reset")));
  assert.equal(doc.querySelector('[role="alert"]'), null);
  assert.deepEqual(
    sent.map(({ action, token }) => [action, token]),
    [
      ["request", undefined],
      ["reset", "session"],
      ["reset", "session"],
      ["request", undefined],
    ],
  );
});

test("hosted Practice isolates tabs, researches an oil change and uses only simulated calls", async (t) => {
  const out = await mkdtemp(join(tmpdir(), "bells-hosted-"));
  t.onTestFinished(() => rm(out, { recursive: true, force: true }));
  await promisify(execFile)(process.execPath, [
    "web/build.mjs",
    out,
    "--with-login",
  ]);
  const html = await readFile(join(out, "index.html"), "utf8");
  const requests: string[] = [];
  const old = process.env;
  process.env = {
    ...old,
    TMPDIR: out,
    HAGGLE_MODEL_URL: "https://model.invalid/v1",
    HAGGLE_GATEWAY: "https://never-dial.invalid",
    HAGGLE_PRIVATE_TRANSCRIPTS: "yes",
    HAGGLE_PACE: "0",
  };
  delete process.env["ZEROROUTER_API_KEY"];
  t.onTestFinished(() => {
    process.env = old;
  });
  const http = globalThis.fetch;
  const upstream: string[] = [];
  let unavailable = false;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    upstream.push(String(url));
    if (unavailable) return new Response(null, { status: 503 });
    if (String(url).endsWith("/search")) return Response.json({ results: [] });
    const body = JSON.parse(String(init.body));
    const scenario = body.messages[0].content.includes("Role-play");
    if (!scenario)
      assert.deepEqual(JSON.parse(body.messages[1].content), {
        job: "oil change",
        controls: ["vehicle", "oil", "filter"],
      });
    const guide = {
      service: "oil change",
      questions: [
        {
          field: "vehicle",
          label: "vehicle",
          prompt: "What car are we quoting for?",
          choices: [],
        },
        {
          field: "oil",
          label: "oil",
          prompt: "Which oil do you prefer for your engine?",
          choices: [],
        },
        {
          field: "filter",
          label: "filter",
          prompt: "Should shops include an oil filter?",
          choices: [],
        },
        {
          field: "detail",
          label: "Budget",
          prompt: "What is your budget?",
          choices: [],
        },
      ],
    };
    const reply = scenario
      ? {
          greeting: "Let me check that oil for you.",
          callback: "I can check with the desk.",
          base: 70,
          fees: 8,
          bestTotal: 73,
          extras: [],
        }
      : guide;
    return Response.json({
      id: "mock",
      created: 1,
      model: "test",
      object: "chat.completion",
      choices: [
        {
          index: 0,
          finish_reason: "stop",
          message: { role: "assistant", content: JSON.stringify(reply) },
        },
      ],
    });
  });
  await symlink(
    join(process.cwd(), "node_modules"),
    join(out, "node_modules"),
    "junction",
  );
  const { connect } = await import(join(out, "pip.mjs"));
  const server = createServer(connect(process.env["HAGGLE_MODEL_URL"]));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.onTestFinished(() => {
    server.close();
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const endpoint = "http://127.0.0.1:" + address.port + "/practice";
  let session = "";
  const headers = {
    "Content-Type": "application/json",
    "X-Haggle-Practice": "1",
  };
  const post = (body: unknown) =>
    http(endpoint, { method: "POST", headers, body: JSON.stringify(body) });
  assert.equal((await post({ action: "signin" })).status, 400);
  assert.equal(
    (await post({ token: crypto.randomUUID(), action: "view" })).status,
    410,
  );
  const { window }: { window: Window & typeof globalThis } = new JSDOM(html, {
    runScripts: "dangerously",
    url: "https://demo.test/?mode=live",
    beforeParse(win: Window) {
      Object.assign(win, {
        scrollTo() {},
        structuredClone,
        AbortSignal,
        async fetch(url: string, init: RequestInit) {
          requests.push(url);
          assert.equal(init.credentials, "omit");
          const body = JSON.parse(String(init.body));
          if (body.action === "search")
            body.data.input.edit = {
              ...body.data.input.edit,
              named: [
                { name: "Pine", phone: "2065550137", main: true },
                { name: "Maple Auto", phone: "", main: false },
              ],
            };
          const response = await post(body);
          const result = await response.json();
          assert.equal(response.status, 200, JSON.stringify(result));
          if (session) assert.equal(session, result.token);
          session = result.token;
          assert.equal(result.view.simulated, true);
          assert.equal(result.view.live, false);
          assert.equal(result.view.offline, false);
          assert.equal(result.view.boardUrl, undefined);
          return Response.json(result);
        },
      });
    },
  });
  t.onTestFinished(() => window.close());
  const doc = window.document;
  await vi.waitFor(() => assert.ok(doc.querySelector("#need")));
  assert.equal(
    doc.querySelector(".modes [aria-current]")?.textContent,
    "Practice",
  );
  assert.equal(
    doc.querySelector('.modes a[href="/live"]')?.getAttribute("href"),
    "/live",
  );
  assert.equal(
    doc.querySelector<HTMLAnchorElement>(".modes a")?.getAttribute("href"),
    "/?mode=challenge",
  );
  assert.equal(doc.querySelector("#my-quotes"), null);
  const submit = async (selector: string) => {
    await vi.waitFor(() => assert.ok(doc.querySelector(selector)));
    doc.querySelector<HTMLButtonElement>(selector)!.click();
  };
  const type = (selector: string, value: string) => {
    const field = doc.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      selector,
    )!;
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(field),
      "value",
    )!.set!.call(field, value);
    field.dispatchEvent(new window.Event("input", { bubbles: true }));
  };
  assert.deepEqual(requests, []);
  type("#need", "I need an oil change. My budget is $138.");
  await submit(".requests button");
  await vi.waitFor(() =>
    assert.equal(doc.querySelector<HTMLTextAreaElement>("#need")?.value, ""),
  );
  const picker = doc.querySelector<HTMLSelectElement>("#requests")!;
  assert.match(picker.options[1]!.text, /Draft · I need an oil change/);
  picker.selectedIndex = 1;
  picker.dispatchEvent(new window.Event("change", { bubbles: true }));
  await vi.waitFor(() =>
    assert.match(
      doc.querySelector<HTMLTextAreaElement>("#need")!.value,
      /oil change/,
    ),
  );
  await submit(".start button.primary");
  // These transitions now wait for the server and real Board writes on the release runner.
  const serverWait = { timeout: 15_000, interval: 50 };
  await vi.waitFor(
    () =>
      assert.ok(
        doc.querySelector("#answer"),
        doc.querySelector(".sheet")?.textContent ?? "",
      ),
    serverWait,
  );
  assert.match(
    doc.querySelector(".sheet")!.textContent,
    /Which oil do you prefer for your engine/,
  );
  assert.doesNotMatch(doc.querySelector(".sheet")!.textContent, /budget|138/i);
  assert.equal(
    doc.querySelector("input[name=rotors], input[name=service]"),
    null,
  );
  type(
    "#answer",
    "Seattle, 2020 Subaru Forester, full synthetic with a filter.",
  );
  await vi.waitFor(() =>
    assert.ok(doc.querySelector("input[name=oil][value=synthetic]:checked")),
  );
  assert.ok(doc.querySelector(".intake input[type=checkbox]:checked"));
  await submit(".intake button.primary");
  await vi.waitFor(
    () => assert.equal(doc.querySelectorAll(".shop .script").length, 1),
    serverWait,
  );
  assert.doesNotMatch(
    doc.querySelector(".sheet")!.textContent,
    /\b(?:brakes?|pads?|rotors?|drums?|axles?)\b/i,
  );
  for (const plan of doc.querySelectorAll(".shop .script")) {
    assert.match(
      plan.textContent,
      /oil change for a 2020 Subaru Forester using full synthetic oil/,
    );
    assert.match(plan.textContent, /new oil filter/);
    assert.match(plan.textContent, /all labor/);
  }
  assert.deepEqual(requests, ["/practice", "/practice"]);
  assert.ok(upstream.some((url) => url.endsWith("/search")));
  const read = async () =>
    (await (await post({ token: session, action: "view" })).json()).view;
  const ready = await read();
  assert.equal(ready.plans.length, 1);
  assert.ok(ready.work.researchTask);
  assert.equal(
    (await post({ token: session, action: "collect", data: ready.plans }))
      .status,
    200,
  );
  await vi.waitFor(
    async () => assert.equal((await read()).quotes[0]?.total, 7800),
    serverWait,
  );
  assert.ok(upstream.every((url) => url.startsWith("https://model.invalid/")));
  const other = await (
    await post({ action: "request", data: { input: { text: "oil change" } } })
  ).json();
  assert.notEqual(other.token, session);
  assert.equal(other.view.quotes.length, 0);
  unavailable = true;
  const failed = await post({
    action: "request",
    data: { input: { text: "oil change" } },
  });
  assert.equal(failed.status, 409);
  assert.match((await failed.json()).error, /retry/i);
  // Receipts still read when the model is down, and the page says rules did it.
  assert.equal(
    (await post({ action: "watch", data: { jump: true } })).status,
    410,
  );
  const garage = await (
    await post({
      action: "receipts",
      data: { input: { text: sampleReceipts() } },
    })
  ).json();
  assert.notEqual(garage.token, session);
  assert.equal(garage.view.garage.readBy, "rules");
  assert.equal(garage.view.garage.plan.stop, 60000);
  const woke = await (
    await post({
      token: garage.token,
      action: "watch",
      data: { base: garage.view.revision, jump: true, area: "Seattle" },
    })
  ).json();
  assert.match(woke.view.garage.note.text, /couldn’t start the request/);
  assert.deepEqual(woke.view.garage.note.requestId, undefined);
  assert.equal(woke.view.plans.length, 0);
});

// Exercise the actual file judges receive, including its bundled assets and approval controls.
test("the one-file demo takes an uncertain driver from a blank request to a saved practice quote", async (t) => {
  const out = await mkdtemp(join(tmpdir(), "bells-preview-"));
  t.onTestFinished(() => rm(out, { recursive: true, force: true }));
  await promisify(execFile)(process.execPath, ["web/build.mjs", out]);
  const html = await readFile(join(out, "index.html"), "utf8");
  assert.match(html, /default-src 'none'/);
  const errors: Error[] = [];
  const { window }: { window: Window & typeof globalThis } = new JSDOM(html, {
    runScripts: "dangerously", // Only our own build. No external resources or phone client.
    url: "file:///index.html",
    virtualConsole: new VirtualConsole().on("jsdomError", (error: Error) =>
      errors.push(error),
    ),
    beforeParse(win: Window) {
      // jsdom doesn't enforce the page's CSP. Catch even a library probing
      // whether code generation is allowed and swallowing the exception.
      const blocked = () => {
        const error = new Error(
          "Offline practice attempted dynamic code generation",
        );
        errors.push(error);
        throw error;
      };
      Object.assign(win, {
        Function: new Proxy((win as typeof window).Function, {
          construct: blocked,
          apply: blocked,
        }),
        scrollTo() {},
        structuredClone,
        fetch() {
          const error = new Error("Offline practice requested the network");
          errors.push(error);
          throw error;
        },
      });
    },
  });
  t.onTestFinished(() => window.close());
  const doc = window.document;
  const root = doc.querySelector("#root")!;
  const urls = [
    ...doc.querySelector("style")!.textContent.matchAll(/url\(["']?([^"')]+)/g),
  ];
  assert.ok(
    urls.length && urls.every((match) => match[1]!.startsWith("data:")),
    "embed artwork and fonts in the page",
  );
  const button = (name: RegExp) =>
    Array.from(doc.querySelectorAll("button")).find((el) =>
      name.test((el.getAttribute("aria-label") || el.textContent).trim()),
    );
  async function press(name: RegExp) {
    await vi.waitFor(
      () =>
        assert.ok(button(name)?.matches(":enabled"), "Expected button " + name),
      { timeout: 5_000, interval: 20 },
    );
    button(name)!.click();
  }
  const shows = (pattern: RegExp) =>
    vi.waitFor(() => assert.match(root.textContent, pattern), {
      timeout: 15_000,
      interval: 20,
    });

  await press(/^Check my request/);
  await shows(/Describe a job/);
  await press(/Try the Subaru example/);
  await vi.waitFor(() =>
    assert.equal(
      doc.querySelector<HTMLTextAreaElement>("#need")?.value,
      SAMPLE,
    ),
  );
  assert.equal(doc.querySelector('[role="alert"]'), null);
  await press(/^Check my request/);
  await shows(/2020 Subaru Forester/);
  assert.match(root.textContent, /rear discs/);
  assert.equal(button(/Run .*calls/), undefined);
  assert.equal(
    doc.querySelector(".modes"),
    null,
    "the offline file has no login endpoint",
  );
  assert.equal(
    doc.querySelectorAll(".option-group > fieldset > legend + .options").length,
    2,
    "keep both legends outside the flex and grid rows so they stay above the radio choices on mobile",
  );

  const reply = doc.querySelector<HTMLInputElement>("#answer")!;
  // Use the native setter so React receives an edit from outside its controlled input.
  const set = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value",
  )!.set!;
  set.call(reply, "98115, installed. I’m not sure if I need rotors.");
  reply.dispatchEvent(new window.Event("input", { bubbles: true }));
  await shows(/any inspection fee/);
  await press(/^Find shops/);
  await shows(/Review 3 practice calls/);
  assert.match(root.textContent, /98115/);
  assert.equal(button(/Pick .* at /), undefined);
  await press(/^Run 3 practice calls/);
  await shows(/Sleigh Stoppers leads at \$315/);
  assert.match(root.textContent, /\$30 unexplained/);
  assert.match(root.textContent, /Practice · Fictional prices/);
  assert.doesNotMatch(root.textContent, /Live call results/);
  assert.equal(button(/Pick The Grinding Grinch/), undefined);

  await press(/^Review price match$/);
  await shows(/Another company quoted \$315/);
  assert.match(root.textContent, /Fictional practice offer/);
  assert.doesNotMatch(root.textContent, /leads at \$305/);
  await press(/^Run practice callback/);
  await shows(/Brake Dancers leads at \$305/);
  await press(/What if I need rotors/);
  await shows(/Sleigh Stoppers · \$455 calculated/);
  assert.match(root.textContent, /\$465/);
  assert.equal(button(/Pick .* at |Review price match/), undefined);
  await press(/^Common total/);
  await press(/^Pick Brake Dancers at \$305/);
  await shows(/You picked Brake Dancers/);
  assert.match(root.textContent, /Nothing was booked or purchased/);
  await press(/^New request$/);
  await vi.waitFor(() =>
    assert.equal(doc.querySelector<HTMLTextAreaElement>("#need")?.value, ""),
  );
  const picker = doc.querySelector<HTMLSelectElement>("#requests")!;
  assert.equal(picker.options.length, 2);
  picker.selectedIndex = 1;
  picker.dispatchEvent(new window.Event("change", { bubbles: true }));
  await shows(/You picked Brake Dancers/);
  assert.deepEqual(errors, []);
});
