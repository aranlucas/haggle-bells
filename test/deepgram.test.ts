import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test, vi } from "vitest";
import { build } from "esbuild";
import { dictate, speak } from "../src/deepgram.ts";

test("voice sends only bounded same-origin PCM through the fixed connector", async () => {
  const origin = "https://desk.test";
  process.env.HAGGLE_URL = origin;
  const gateway = "http://sprite.internal/v1/gateway/deepgram/test";
  const audio = new Int16Array([1, 2, 3]);
  const post = (overrides = {}) =>
    new Request(origin + "/api/dictate", {
      method: "POST",
      body: audio,
      headers: {
        origin,
        "content-length": "6",
        "content-type": "application/octet-stream",
        "x-haggle-voice": "1",
        cookie: "private",
        ...overrides,
      },
    });
  let calls = 0;
  const send: typeof fetch = async (url, options) => {
    calls++;
    assert.equal(
      String(url),
      gateway +
        "/v1/listen?model=nova-3&smart_format=true&encoding=linear16&sample_rate=16000&channels=1",
    );
    assert.deepEqual(options?.headers, {
      "Content-Type": "application/octet-stream",
    });
    assert.deepEqual(options?.body, audio.buffer);
    return Response.json({
      results: {
        channels: [
          {
            alternatives: [
              { transcript: "  Oil change. ", words: ["private"] },
            ],
          },
        ],
      },
    });
  };
  for (const [headers, status] of [
    [{ origin: "https://elsewhere.test" }, 403],
    [{ "content-type": "application/json" }, 403],
    [{ "content-length": "640002" }, 413],
    [{ "content-length": "4" }, 400],
  ] as const)
    assert.equal((await dictate(post(headers), gateway, send)).status, status);
  assert.equal(calls, 0);
  assert.deepEqual(await (await dictate(post(), gateway, send)).json(), {
    text: "Oil change.",
  });
  assert.equal(calls, 1);
  assert.equal(
    (
      await dictate(
        post(),
        gateway,
        async () => new Response(null, { status: 500 }),
      )
    ).status,
    502,
  );
  for (let i = 0; i < 2; i++) await dictate(post(), gateway, send);
  assert.equal((await dictate(post(), gateway, send)).status, 429);
});

test("voice cancellation sends nothing and transcription only edits the draft", async (t) => {
  const { JSDOM } = createRequire(import.meta.url)("jsdom");
  const { outputFiles } = await build({
    stdin: {
      contents: `
    import {createRoot} from "react-dom/client";
    import {HostedPractice} from "./app/_components/hosted.tsx";
    createRoot(document.body).render(<HostedPractice voice />);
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
    url: "https://desk.test/",
  });
  t.onTestFinished(() => w.close());
  const sent: string[] = [];
  let released = false;
  w.navigator.mediaDevices = {
    getUserMedia: async () => ({
      getTracks: () => [
        {
          stop() {
            released = true;
          },
        },
      ],
    }),
  };
  w.MediaRecorder = class {
    onstop = () => {};
    start() {}
    stop() {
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
  w.fetch = async (url: string) => {
    sent.push(url);
    return Response.json({ text: "In Seattle." });
  };
  w.eval(outputFiles[0]!.text);
  const click = async (text: string) => {
    const find = () =>
      Array.from<HTMLButtonElement>(w.document.querySelectorAll("button")).find(
        (b) => b.textContent.includes(text),
      );
    await vi.waitFor(() => assert.ok(find()));
    find()!.click();
  };
  await click("Try the Subaru");
  const field = w.document.querySelector("#need");
  await vi.waitFor(() => assert.ok(field.value));
  const draft = field.value;
  await click("Speak your request");
  await click("Cancel");
  assert.ok(released);
  assert.deepEqual(sent, []);
  await click("Speak your request");
  await click("Stop and transcribe");
  await vi.waitFor(() => assert.equal(field.value, draft + " In Seattle."));
  assert.deepEqual(sent, ["/api/dictate"]);
  assert.equal(field.disabled, false);
});

test("spoken replies use the fixed connector, stay bounded and rate limited", async () => {
  const origin = "https://desk.test";
  process.env.HAGGLE_URL = origin;
  const gateway = "http://sprite.internal/v1/gateway/deepgram/test";
  const post = (body: unknown = { text: "Hi, this is Holly." }, overrides = {}) =>
    new Request(origin + "/api/speak", {
      method: "POST",
      body: JSON.stringify(body),
      headers: {
        origin,
        "content-type": "application/json",
        "x-haggle-voice": "1",
        cookie: "private",
        ...overrides,
      },
    });
  const audio = new Uint8Array(256).fill(7);
  let calls = 0;
  const send: typeof fetch = async (url, options) => {
    calls++;
    assert.equal(
      String(url),
      gateway + "/v1/speak?model=aura-asteria-en&encoding=mp3",
    );
    assert.equal(options?.method, "POST");
    assert.deepEqual(options?.headers, { "Content-Type": "application/json" });
    assert.equal(
      String(options?.body),
      JSON.stringify({ text: "Hi, this is Holly." }),
    );
    return new Response(audio, {
      headers: { "Content-Type": "audio/mpeg; charset=binary" },
    });
  };
  for (const [bad, status] of [
    [post({ text: "Hi" }, { origin: "https://elsewhere.test" }), 403],
    [post({ text: "Hi" }, { "content-type": "text/plain" }), 403],
    [post({ text: "Hi" }, { "x-haggle-voice": "0" }), 403],
    [post({ text: "" }), 400],
    [post({ text: "x".repeat(321) }), 400],
    [post({ text: "bad\u0000line" }), 400],
    [post({ text: 42 }), 400],
  ] as const)
    assert.equal((await speak(bad, gateway, send)).status, status);
  assert.equal(calls, 0);
  const ok = await speak(post(), gateway, send);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("content-type"), "audio/mpeg");
  assert.equal(ok.headers.get("cache-control"), "no-store");
  assert.deepEqual(new Uint8Array(await ok.arrayBuffer()), audio);
  assert.equal(calls, 1);
  assert.equal(
    (
      await speak(
        post(),
        gateway,
        async () => new Response(null, { status: 500 }),
      )
    ).status,
    502,
  );
  assert.equal(
    (
      await speak(
        post(),
        gateway,
        async () => new Response(new Uint8Array(8), { status: 200 }),
      )
    ).status,
    502,
  );
  // Several requests already succeeded above; keep going until the per-client cap.
  let limited = false;
  for (let i = 0; i < 14; i++) {
    const response = await speak(post(), gateway, send);
    if (response.status === 429) {
      limited = true;
      break;
    }
    assert.equal(response.status, 200);
  }
  assert.equal(limited, true);
});
