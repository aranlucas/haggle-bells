import { z } from "zod";
import { BeatError, BeatSessions } from "../../../src/beat-session.ts";

export const dynamic = "force-dynamic";

const sessions = new BeatSessions();

const message = z.strictObject({
  action: z.enum(["start", "offer"]),
  token: z.uuid().optional(),
  text: z.string().max(500).optional(),
});

export async function POST(request: Request) {
  const headers = request.headers;
  const json = (status: number, body: unknown) =>
    Response.json(body, {
      status,
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  const type = headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (
    headers.get("origin") !== process.env.HAGGLE_URL?.replace(/\/$/, "") ||
    headers.get("x-haggle-beat") !== "1" ||
    type !== "application/json" ||
    (headers.has("sec-fetch-site") &&
      headers.get("sec-fetch-site") !== "same-origin")
  )
    return json(403, { error: "Open the challenge directly." });
  if (Number(headers.get("content-length")) > 8192)
    return json(413, { error: "Reply too long." });
  const raw = await request.text().catch(() => undefined);
  if (raw === undefined) return json(400, { error: "Check the request." });
  if (raw.length > 8192) return json(413, { error: "Reply too long." });
  let parsed;
  try {
    parsed = message.parse(JSON.parse(raw));
  } catch {
    return json(400, { error: "Check the request." });
  }
  const client = headers.get("fly-client-ip") ?? "unknown";
  try {
    if (parsed.action === "start") {
      const { token, view } = sessions.start(client);
      return json(200, { token, view });
    }
    if (!parsed.token || typeof parsed.text !== "string")
      return json(400, { error: "Check the request." });
    const view = sessions.offer(parsed.token, parsed.text, client);
    return json(200, { view });
  } catch (error) {
    if (error instanceof BeatError)
      return json(error.status, { error: error.message });
    return json(503, { error: "Challenge unavailable. Please retry." });
  }
}
