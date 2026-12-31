import type { IncomingMessage, ServerResponse } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ACTIONS } from "../agent/lib/actions.ts";
import { Desk, DeskError } from "../agent/lib/desk.ts";
import { IntakeError } from "../src/intake.ts";
import { NotAllowed } from "../src/engine.ts";
import { GarageError } from "../src/garage.ts";
import type { View } from "../src/view.ts";

type Session = { desk: Desk; dir: string; touched: number };
const message = z.strictObject({
  token: z.uuid().optional(),
  action: z.enum([
    "request",
    "search",
    "receipts",
    "forget",
    "watch",
    "switch",
    "edit",
    "reset",
    "prepare",
    "post",
    "sync",
    "approve",
    "collect",
    "hangup",
    "skip",
    "retry",
    "choose",
    "view",
  ]),
  data: z.unknown().optional(),
});

// Tokens live in tab memory only. No cookies, owner routes or shared desk.
export function practiceHandler() {
  const sessions = new Map<string, Session>();
  const clients = new Map<string, number>();
  let minute = 0,
    total = 0,
    running = 0,
    hour = 0,
    hourly = 0;
  setInterval(() => {
    for (const [key, session] of sessions) {
      if (Date.now() - session.touched < 30 * 60_000) continue;
      sessions.delete(key);
      void rm(session.dir, {
        recursive: true,
        force: true,
        maxRetries: 3,
      }).catch(() => {});
    }
  }, 60_000).unref();

  return async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const fail = (status: number, error: string) => {
      res.writeHead(status).end(JSON.stringify({ error }));
    };
    if (req.method !== "POST") return fail(405, "Use POST.");
    if (
      req.headers["x-haggle-practice"] !== "1" ||
      (req.headers["sec-fetch-site"] &&
        req.headers["sec-fetch-site"] !== "same-origin")
    )
      return fail(403, "Open Practice directly.");
    if (req.headers["content-type"] !== "application/json")
      return fail(415, "Expected JSON.");
    let raw = "";
    try {
      req.setEncoding("utf8");
      for await (const chunk of req) {
        raw += chunk;
        if (Buffer.byteLength(raw) > 65536)
          return fail(413, "Request too large.");
      }
    } catch {
      return fail(400, "Check the request.");
    }
    let parsed;
    try {
      parsed = message.parse(JSON.parse(raw));
    } catch {
      return fail(400, "Check the request.");
    }
    const { action, data } = parsed;
    let token = parsed.token;
    let session = token ? sessions.get(token) : undefined;
    if (!session && (token || !["request", "receipts"].includes(action)))
      return fail(410, "Practice expired. Reload to start again.");
    const costly = [
      "request",
      "search",
      "receipts",
      "watch",
      "collect",
      "approve",
      "post",
      "retry",
    ].includes(action);
    if (costly) {
      const now = Date.now();
      if (now - minute >= 60000) {
        minute = now;
        total = 0;
        clients.clear();
      }
      if (now - hour >= 3600000) {
        hour = now;
        hourly = 0;
      }
      const client = String(
        req.headers["fly-client-ip"] ?? req.socket.remoteAddress,
      );
      const count = clients.get(client) ?? 0;
      if (
        count >= 8 ||
        total >= 30 ||
        hourly >= 300 ||
        running >= 4 ||
        (!session && sessions.size >= 100)
      )
        return fail(429, "Practice is busy. Try again in a minute.");
      clients.set(client, count + 1);
      total++;
      hourly++;
      running++;
    }
    let fresh: string | undefined;
    try {
      if (!session) {
        fresh = await mkdtemp(join(tmpdir(), "haggle-demo-"));
        const desk = await Desk.open(fresh);
        session = { desk, dir: fresh, touched: Date.now() };
        token = randomUUID();
        parsed.data = {
          ...z.object({ input: z.unknown() }).parse(data),
          base: (await desk.view()).revision,
        };
      }
      session.touched = Date.now();
      const { desk } = session;
      const result =
        action === "view"
          ? await desk.view()
          : ((await ACTIONS[action]!(desk, parsed.data)) as View);
      await desk.flush();
      if (!result.simulated || result.live || result.offline)
        throw new Error("Wrong desk");
      const { boardUrl: _private, radio: _chat, ...view } = result;
      sessions.set(token!, session);
      fresh = undefined;
      res.end(JSON.stringify({ token, view }));
    } catch (e) {
      if (
        e instanceof DeskError ||
        e instanceof IntakeError ||
        e instanceof GarageError ||
        e instanceof NotAllowed
      )
        return fail(409, e.message);
      if (e instanceof z.ZodError)
        return fail(400, "Check your request and try again.");
      fail(503, "Practice couldn’t finish. Please retry.");
    } finally {
      if (costly) running--;
      if (fresh)
        await rm(fresh, { recursive: true, force: true }).catch(() => {});
    }
  };
}
