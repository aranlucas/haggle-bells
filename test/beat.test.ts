import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test, vi } from "vitest";
import { build } from "esbuild";
import {
  applyBeatOffer,
  beatView,
  BEAT_SCENARIOS,
  BEAT_REASONS,
  createBeat,
  parseBeatReply,
  reasonsIn,
  type BeatView,
} from "../src/beat.ts";
import {
  BEAT_TTL,
  BeatError,
  BeatSessions,
} from "../src/beat-session.ts";

test("the shop owner's words become an all-in price, with itemized fees caught", () => {
  assert.deepEqual(parseBeatReply("$310 out the door"), {
    kind: "offer",
    total: 31_000,
    base: 31_000,
    fee: 0,
  });
  assert.deepEqual(
    parseBeatReply("I can do 285 plus 25 environmental fee."),
    {
      kind: "offer",
      total: 31_000,
      base: 28_500,
      fee: 2_500,
      feeLabel: "environmental fee",
    },
  );
  assert.deepEqual(parseBeatReply("three hundred ten dollars all in"), {
    kind: "offer",
    total: 31_000,
    base: 31_000,
    fee: 0,
  });
  assert.deepEqual(
    parseBeatReply(
      "two hundred eighty five plus twenty five dollars disposal fee",
    ),
    {
      kind: "offer",
      total: 31_000,
      base: 28_500,
      fee: 2_500,
      feeLabel: "disposal fee",
    },
  );
  // Saying fees are inside the number keeps it all-in instead of adding them twice.
  assert.deepEqual(parseBeatReply("310 including the 25 fee"), {
    kind: "offer",
    total: 31_000,
    base: 31_000,
    fee: 0,
  });
  // Two off-the-cuff numbers settle on the lowest one.
  assert.deepEqual(parseBeatReply("I can do 305 or 295"), {
    kind: "offer",
    total: 29_500,
    base: 29_500,
    fee: 0,
  });
  assert.deepEqual(parseBeatReply("$310 for the 2020 Subaru"), {
    kind: "offer",
    total: 31_000,
    base: 31_000,
    fee: 0,
  });
  assert.deepEqual(parseBeatReply("$310 plus tax"), { kind: "ask-fee" });
  assert.deepEqual(parseBeatReply("$310 including tax"), {
    kind: "offer",
    total: 31_000,
    base: 31_000,
    fee: 0,
  });
  assert.deepEqual(parseBeatReply("deal"), { kind: "accept" });
  assert.deepEqual(parseBeatReply("I'll take it"), { kind: "accept" });
  assert.deepEqual(parseBeatReply("goodbye"), { kind: "end" });
  assert.deepEqual(parseBeatReply("hmm"), { kind: "unclear" });
  assert.deepEqual(parseBeatReply("five dollars"), { kind: "unclear" });
  assert.deepEqual(Object.keys(BEAT_SCENARIOS[0]!).length > 0, true);
});

test("warranty lengths, deadlines and sizes never become the price", () => {
  for (const reply of [
    "$340 with a 10-year warranty",
    "340 dollars with a twelve month warranty",
    "$340 within twenty-four hours",
    "$340, done by 10 am on the 15th",
    "$340 by 10:30 on 12/28",
    "three hundred forty twelve month warranty",
    "$340 with a 50-point inspection, 100% guaranteed",
    "$340 with a 60k-mile warranty",
    "$340 for the 12-by-14 floor",
    "$340 in 24 to 48 hours",
    "$340, ready in 10-14 days",
    "$340 in three to five business days",
    "340 - 12 month warranty",
    "340 by 5 pm",
    "$340 on December 15",
    "$340 with a 12 mo warranty",
    "Family shop since 1985, $340",
  ]) {
    const parsed = parseBeatReply(reply);
    assert.equal(parsed.kind === "offer" && parsed.total, 34_000, reply);
  }
  // A tax rate is not a dollar amount. Holly asks for the full total.
  assert.deepEqual(parseBeatReply("$340 plus 10% tax"), { kind: "ask-fee" });
  // The floor job opens at $1,900, which is not a model year.
  assert.deepEqual(parseBeatReply("1900 plus 50 disposal fee"), {
    kind: "offer",
    total: 195_000,
    base: 190_000,
    fee: 5_000,
    feeLabel: "disposal fee",
  });
});

test("a refusal or a question never closes the deal", () => {
  for (const reply of [
    "I can't accept that",
    "I can’t take it that low, sorry",
    "I'm not sure",
    "That's not okay",
    "Are you sure?",
    "Let me make sure first",
    "Please don't hang up",
  ])
    assert.equal(parseBeatReply(reply).kind, "unclear", reply);
  for (const reply of ["Okay, I can't argue with that", "Sure", "Why not, deal"])
    assert.equal(parseBeatReply(reply).kind, "accept", reply);
  assert.equal(parseBeatReply("I'm not interested").kind, "end");
});

test("reasons are counted only when they are new and useful", () => {
  assert.deepEqual(
    reasonsIn("$320 with a two-year warranty, same-day service and genuine parts."),
    ["warranty", "same-day", "premium"],
  );
  assert.deepEqual(reasonsIn("$310 plus a $25 disposal fee, out the door"), []);
  assert.deepEqual(BEAT_REASONS.map((reason) => reason.id), [
    "warranty",
    "same-day",
    "premium",
    "extras",
  ]);
});

test("Holly catches hidden fees and wins when the shop comes down to the quote", () => {
  let state = createBeat(() => 0);
  assert.equal(state.scenario.id, "brakes");
  assert.match(state.transcript[0]!.text, /\$295/);

  state = applyBeatOffer(state, "I can do $340 out the door.");
  assert.equal(state.offers, 1);
  assert.equal(state.holly, 29_500);
  assert.equal(state.done, false);
  assert.match(state.transcript.at(-1)!.text, /\$295/);

  state = applyBeatOffer(state, "I can do 285 plus 25 environmental fee.");
  assert.equal(state.offers, 2);
  assert.equal(state.feesCaught, 1);
  assert.match(state.transcript.at(-1)!.text, /comes to \$310 all in/);
  assert.equal(state.done, false);

  state = applyBeatOffer(state, "Fine, 290 out the door.");
  assert.equal(state.done, true);
  assert.equal(state.offers, 3);
  const result = state.result!;
  assert.equal(result.winner, "holly");
  assert.equal(result.final, 29_000);
  assert.equal(result.savings, 6_000);
  assert.equal(result.feesCaught, 1);
  assert.equal(result.rounds, 3);
  assert.equal(result.belowFloor, false);
  assert.match(result.verdict, /at or below the \$295/);
});

test("reasons lift Holly's offer above the competing quote and can win the job", () => {
  const won = applyBeatOffer(
    createBeat(() => 0),
    "$310 out the door with a two-year warranty and same-day service.",
  );
  assert.equal(won.done, true);
  assert.equal(won.result!.winner, "you");
  assert.equal(won.result!.final, 31_000);
  assert.equal(won.result!.savings, 4_000);
  assert.deepEqual(
    won.result!.reasons.map((reason) => reason.id),
    ["warranty", "same-day"],
  );

  let countered = applyBeatOffer(
    createBeat(() => 0),
    "$330 with a two-year warranty.",
  );
  assert.equal(countered.done, false);
  assert.equal(countered.holly, 30_500);
  assert.match(countered.transcript.at(-1)!.text, /\$305/);
  countered = applyBeatOffer(countered, "deal");
  assert.equal(countered.done, true);
  assert.equal(countered.result!.winner, "you");
  assert.equal(countered.result!.final, 30_500);
  assert.equal(countered.result!.reason, "agreed");
});

test("only the first three reasons count, and four stubborn offers lose the job", () => {
  let stacked = applyBeatOffer(
    createBeat(() => 0),
    "$350 with a warranty, same-day service, genuine parts, and a free loaner.",
  );
  assert.equal(stacked.reasons.length, 3);
  assert.equal(stacked.holly, 32_500);
  assert.match(stacked.transcript.at(-1)!.text, /\$325/);
  assert.equal(stacked.done, false);

  let stubborn = createBeat(() => 0);
  for (let i = 0; i < 3; i++) {
    stubborn = applyBeatOffer(stubborn, "$350 out the door.");
    assert.equal(stubborn.done, false);
  }
  stubborn = applyBeatOffer(stubborn, "$350 out the door.");
  assert.equal(stubborn.done, true);
  assert.equal(stubborn.result!.winner, "holly");
  assert.equal(stubborn.result!.reason, "walked");
  assert.equal(stubborn.result!.final, null);
  assert.equal(stubborn.result!.rounds, 4);
});

test("an unclear fee question costs no offer, and a below-floor deal is flagged", () => {
  let state = createBeat(() => 0);
  state = applyBeatOffer(state, "$310 plus tax");
  assert.equal(state.offers, 0);
  assert.match(state.transcript.at(-1)!.text, /how much/i);
  state = applyBeatOffer(state, "$310 including tax");
  assert.equal(state.offers, 1);
  assert.equal(state.done, false);

  const low = applyBeatOffer(createBeat(() => 0), "$260 out the door.");
  assert.equal(low.done, true);
  assert.equal(low.result!.winner, "holly");
  assert.equal(low.result!.belowFloor, true);

  let chatty = createBeat(() => 0);
  for (let i = 0; i < 12; i++) {
    chatty = applyBeatOffer(chatty, "hmm");
    assert.equal(chatty.done, false);
  }
  chatty = applyBeatOffer(chatty, "hmm");
  assert.equal(chatty.done, true);
  assert.equal(chatty.result!.reason, "walked");
});

test("game calls expire, stay private to their token and limit starts per client", () => {
  let counter = 0;
  const sessions = new BeatSessions(
    () => 0,
    () => `token-${++counter}`,
  );
  const { token, view } = sessions.start("ip", 1_000);
  assert.equal(token, "token-1");
  assert.equal(view.done, false);
  const finished = sessions.offer(
    token,
    "$310 out the door with a two-year warranty and same-day service.",
    "ip",
    1_100,
  );
  assert.equal(finished.done, true);
  // A repeat of the same request after the call ended is idempotent.
  assert.deepEqual(
    sessions.offer(token, "anything else", "ip", 1_200),
    finished,
  );
  assert.throws(
    () => sessions.offer("missing", "deal", "ip", 1_000),
    (error: unknown) => error instanceof BeatError && error.status === 410,
  );

  const expiring = sessions.start("ip", 2_000);
  assert.throws(
    () =>
      sessions.offer(
        expiring.token,
        "deal",
        "ip",
        2_000 + BEAT_TTL + 1,
      ),
    (error: unknown) => error instanceof BeatError && error.status === 410,
  );

  for (let i = 0; i < 6; i++) sessions.start("burst", 10_000);
  assert.throws(
    () => sessions.start("burst", 10_000),
    (error: unknown) => error instanceof BeatError && error.status === 429,
  );
  assert.doesNotThrow(() => sessions.start("burst", 71_000));
});

test("the call screen answers, transcribes a spoken offer and shows the scorecard", async (t) => {
  const { JSDOM } = createRequire(import.meta.url)("jsdom");
  const { outputFiles } = await build({
    stdin: {
      contents: `
        import {createRoot} from "react-dom/client";
        import {Challenge} from "./app/_components/challenge.tsx";
        createRoot(document.body).render(<Challenge voice />);
      `,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    jsx: "automatic",
    bundle: true,
    write: false,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const intro = beatView(createBeat(() => 0));
  const scoreView = (text: string): BeatView =>
    beatView(applyBeatOffer(createBeat(() => 0), text));
  const beatBodies: unknown[] = [];
  const speakBodies: unknown[] = [];
  const dictateCalls: string[] = [];
  const { window: w } = new JSDOM("<body></body>", {
    runScripts: "outside-only",
    pretendToBeVisual: true,
    url: "https://desk.test/?mode=challenge",
  });
  t.onTestFinished(() => w.close());
  w.navigator.mediaDevices = {
    getUserMedia: async () => ({
      getTracks: () => [{ stop() {} }],
    }),
  };
  w.MediaRecorder = class {
    state = "inactive";
    onstop = () => {};
    start() {
      this.state = "recording";
    }
    stop() {
      this.state = "inactive";
      this.onstop();
    }
  };
  w.Blob = Blob;
  w.AbortController = AbortController;
  w.OfflineAudioContext = class {
    async decodeAudioData() {
      return { getChannelData: () => new Float32Array([1, 0, -1]) };
    }
  };
  Object.assign(w.URL, {
    createObjectURL: () => "blob:mock-audio",
    revokeObjectURL: () => {},
  });
  w.Audio = class {
    onended = () => {};
    play() {
      return Promise.resolve();
    }
    pause() {}
  };
  w.fetch = async (url: string, init?: RequestInit) => {
    if (url === "/api/beat") {
      const body = JSON.parse(String(init?.body));
      beatBodies.push(body);
      if (body.action === "start")
        return Response.json({ token: "call-token", view: intro });
      return Response.json({ view: scoreView(body.text) });
    }
    if (url === "/api/speak") {
      speakBodies.push(JSON.parse(String(init?.body)));
      return new Response(new Uint8Array(128), {
        headers: { "Content-Type": "audio/mpeg" },
      });
    }
    if (url === "/api/dictate") {
      dictateCalls.push(String(init?.body));
      return Response.json({
        text: "$310 out the door with a two-year warranty and same-day service",
      });
    }
    throw new Error("Unexpected request " + url);
  };
  w.eval(outputFiles[0]!.text);
  const doc = w.document;
  const button = (label: string) =>
    (Array.from(doc.querySelectorAll("button")) as HTMLButtonElement[]).find(
      (b) => b.textContent?.includes(label),
    );
  const press = async (label: string) => {
    await vi.waitFor(() => assert.ok(button(label), `missing button ${label}`));
    button(label)!.click();
  };
  await vi.waitFor(() => assert.ok(button("Answer the phone")));
  assert.match(doc.querySelector(".modes")!.textContent, /Challenge/);
  assert.ok(doc.querySelector('.modes a[href="/"]'));
  await press("Answer the phone");
  await vi.waitFor(() =>
    assert.ok(doc.body.textContent?.includes("Another shop quoted $295")),
  );
  assert.deepEqual(beatBodies[0], { action: "start" });
  await vi.waitFor(() => assert.equal(speakBodies.length, 1));
  assert.match(
    (speakBodies[0] as { text: string }).text,
    /Holly from Haggle Bells/,
  );

  await press("Speak your reply");
  await press("Stop and transcribe");
  await vi.waitFor(() => assert.equal(dictateCalls.length, 1));
  const field = doc.querySelector("#offer") as HTMLTextAreaElement;
  await vi.waitFor(() =>
    assert.match(field.value, /two-year warranty and same-day service/),
  );
  await press("Send offer");
  await vi.waitFor(() =>
    assert.match(doc.body.textContent ?? "", /You beat the elf/),
  );
  assert.deepEqual(beatBodies[1], {
    action: "offer",
    token: "call-token",
    text: "$310 out the door with a two-year warranty and same-day service",
  });
  assert.match(doc.body.textContent ?? "", /\$310/);
  assert.match(doc.body.textContent ?? "", /Reasons that landed/);
  assert.equal(speakBodies.length, 2);
});

test("a slow voice reply never talks over the next one", async (t) => {
  const { JSDOM } = createRequire(import.meta.url)("jsdom");
  const { outputFiles } = await build({
    stdin: {
      contents: `
        import {createRoot} from "react-dom/client";
        import {Challenge} from "./app/_components/challenge.tsx";
        createRoot(document.body).render(<Challenge voice />);
      `,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    jsx: "automatic",
    bundle: true,
    write: false,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const { window: w } = new JSDOM("<body></body>", {
    runScripts: "outside-only",
    pretendToBeVisual: true,
    url: "https://desk.test/?mode=challenge",
  });
  t.onTestFinished(() => w.close());
  const spoken: { text: string; finish: (ok: boolean) => void }[] = [];
  let played = 0;
  Object.assign(w.URL, {
    createObjectURL: () => "blob:mock-audio",
    revokeObjectURL: () => {},
  });
  w.Audio = class {
    play() {
      played++;
      return Promise.resolve();
    }
    pause() {}
  };
  const opening = createBeat(() => 0);
  w.fetch = async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    if (url === "/api/speak")
      return new Promise<Response>((resolve) =>
        spoken.push({
          text: body.text,
          finish: (ok) =>
            resolve(
              new Response(new Uint8Array(128), { status: ok ? 200 : 502 }),
            ),
        }),
      );
    return Response.json(
      body.action === "start"
        ? { token: "call-token", view: beatView(opening) }
        : { view: beatView(applyBeatOffer(opening, body.text)) },
    );
  };
  w.eval(outputFiles[0]!.text);
  const press = async (label: string) => {
    const find = () =>
      (
        Array.from(
          w.document.querySelectorAll("button"),
        ) as HTMLButtonElement[]
      ).find((b) => b.textContent?.includes(label) && !b.disabled);
    await vi.waitFor(() => assert.ok(find(), `missing button ${label}`));
    find()!.click();
  };
  await press("Answer the phone");
  await vi.waitFor(() => assert.equal(spoken.length, 1));
  await press("Add a warranty");
  await press("Send offer");
  await vi.waitFor(() => assert.equal(spoken.length, 2));
  spoken[1]!.finish(true);
  await vi.waitFor(() => assert.equal(played, 1));
  spoken[0]!.finish(true);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(played, 1, "the late greeting stays silent");
  assert.match(w.document.body.textContent, /Holly is talking/);
});
