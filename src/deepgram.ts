import { execFile } from "node:child_process";
import { promisify } from "node:util";

let expires = 0;
let lookup: Promise<string | undefined> | undefined;

async function discover() {
  try {
    const { stdout } = await promisify(execFile)(
      "sprite-env",
      ["connectors", "find", "deepgram"],
      { timeout: 1500 },
    );
    const { match, connector } = JSON.parse(stdout);
    const url = connector?.gateway_base_url;
    if (
      match === "connected" &&
      typeof url === "string" &&
      /^http:\/\/sprite\.internal\/v1\/gateway\/deepgram\/[\w-]+$/.test(url)
    )
      return url;
  } catch {
    // Outside a Sprite or temporarily unavailable. Typing still works.
  }
}

export function deepgram() {
  if (process.env.HAGGLE_SINGLE_SITE !== "yes") return;
  if (!lookup || Date.now() >= expires) {
    expires = Date.now() + 60000;
    lookup = discover();
  }
  return lookup;
}

// Bound public connector use per minute and per process, including unknown clients.
const clients = new Map<string, number>();
let reset = 0;
let total = 0;
function admit(ip: string) {
  if (Date.now() >= reset) {
    reset = Date.now() + 60000;
    total = 0;
    clients.clear();
  }
  const count = clients.get(ip) ?? 0;
  if (count >= 5 || total >= 20) return false;
  clients.set(ip, count + 1);
  total++;
  return true;
}

// Speaking replies use the same connector but their own per-minute budget.
const speaking = new Map<string, number>();
let speakReset = 0;
let speakTotal = 0;
function admitSpeech(ip: string) {
  if (Date.now() >= speakReset) {
    speakReset = Date.now() + 60000;
    speakTotal = 0;
    speaking.clear();
  }
  const count = speaking.get(ip) ?? 0;
  if (count >= 12 || speakTotal >= 40) return false;
  speaking.set(ip, count + 1);
  speakTotal++;
  return true;
}

/** Speak one short reply (at most 320 characters) through Deepgram Aura. */
export async function speak(
  request: Request,
  gateway: string,
  send: typeof fetch = fetch,
) {
  const json = (status: number, error = "") =>
    Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
  const headers = request.headers;
  const type = headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (
    headers.get("origin") !== process.env.HAGGLE_URL?.replace(/\/$/, "") ||
    headers.get("x-haggle-voice") !== "1" ||
    type !== "application/json"
  )
    return json(403, "Open the challenge directly.");
  const raw = await request.text().catch(() => undefined);
  if (raw === undefined) return json(400, "Expected JSON.");
  if (raw.length > 1400) return json(413, "Reply too long.");
  let text: string;
  try {
    const value = JSON.parse(raw) as { text?: unknown };
    if (typeof value?.text !== "string") return json(400, "Expected text.");
    text = value.text.replace(/\s+/g, " ").trim();
  } catch {
    return json(400, "Expected JSON.");
  }
  if (
    !text ||
    text.length > 320 ||
    /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(text)
  )
    return json(400, "Expected a short spoken line.");
  if (!admitSpeech(headers.get("fly-client-ip") ?? "unknown"))
    return json(429, "Voice limit reached. Wait a minute or keep typing.");
  try {
    const response = await send(
      gateway +
        "/v1/speak?model=aura-asteria-en&encoding=mp3",
      {
        method: "POST",
        redirect: "error",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify({ text }),
      },
    );
    if (!response.ok) return json(502, "Voice unavailable.");
    const audio = await response.arrayBuffer();
    if (audio.byteLength < 64 || audio.byteLength > 1_500_000)
      return json(502, "Voice unavailable.");
    const upstream = response.headers
      .get("content-type")
      ?.split(";")[0]
      ?.trim()
      .toLowerCase();
    return new Response(audio, {
      status: 200,
      headers: {
        "Content-Type": upstream?.startsWith("audio/") ? upstream : "audio/mpeg",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return json(502, "Voice unavailable.");
  }
}

export async function dictate(
  request: Request,
  gateway: string,
  send: typeof fetch = fetch,
) {
  const reply = (status: number, text = "") =>
    Response.json(
      { text },
      { status, headers: { "Cache-Control": "no-store" } },
    );
  const headers = request.headers;
  if (
    headers.get("origin") !== process.env.HAGGLE_URL?.replace(/\/$/, "") ||
    headers.get("x-haggle-voice") !== "1" ||
    headers.get("content-type") !== "application/octet-stream"
  )
    return reply(403);
  const length = Number(headers.get("content-length"));
  if (!Number.isInteger(length) || length < 2 || length % 2 || length > 640000)
    return reply(413);
  if (!admit(headers.get("fly-client-ip") ?? "unknown")) return reply(429);
  try {
    const audio = await request.arrayBuffer();
    if (audio.byteLength !== length) return reply(400);
    const response = await send(
      gateway +
        "/v1/listen?model=nova-3&smart_format=true&encoding=linear16&sample_rate=16000&channels=1",
      {
        method: "POST",
        redirect: "error",
        cache: "no-store",
        headers: { "Content-Type": "application/octet-stream" },
        signal: AbortSignal.timeout(15000),
        body: audio,
      },
    );
    if (!response.ok) return reply(502);
    const transcript = (
      await response.json()
    ).results.channels[0].alternatives[0].transcript.trim();
    return transcript ? reply(200, transcript) : reply(422);
  } catch {
    return reply(502);
  }
}
