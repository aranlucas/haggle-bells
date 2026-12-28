import type { IncomingMessage, ServerResponse } from "node:http";
import { practiceHandler } from "./practice-session.ts";
import { practicePlanner } from "../agent/lib/pip.ts";
import { checkPlan, questionInput, type Planner } from "../src/questions.ts";

// One bounded operation. No tools, user session, arbitrary prompts, lookup,
// history or client-selected upstream. No cross-origin access or stored jobs.
export function questionsFor(plan: Planner) {
  let running = 0;
  let windowStart = Date.now();
  let hourStart = windowStart;
  let hourly = 0;
  let total = 0;
  const clients = new Map<string, number>();

  return async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const fail = (code: number) => {
      res.writeHead(code).end();
    };
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return fail(405);
    }
    if (
      req.headers["x-haggle-practice"] !== "1" ||
      (req.headers["sec-fetch-site"] &&
        req.headers["sec-fetch-site"] !== "same-origin")
    )
      return fail(403);
    if (req.headers["content-type"]?.split(";")[0] !== "application/json")
      return fail(415);
    if (Number(req.headers["content-length"]) > 2048) return fail(413);

    let body = "";
    try {
      req.setEncoding("utf8");
      for await (const chunk of req) {
        body += chunk;
        if (Buffer.byteLength(body) > 2048) return fail(413);
      }
    } catch {
      return fail(400);
    }
    let value: unknown;
    try {
      value = JSON.parse(body);
    } catch {
      return fail(400);
    }
    const input = questionInput.safeParse(value);
    if (!input.success) return fail(400);

    const now = Date.now();
    if (now - windowStart >= 60_000) {
      clients.clear();
      total = 0;
      windowStart = now;
    }
    if (now - hourStart >= 3_600_000) {
      hourly = 0;
      hourStart = now;
    }
    const client = String(
      req.headers["fly-client-ip"] ?? req.socket.remoteAddress,
    );
    const perClient = clients.get(client) ?? 0;
    if (running >= 4 || total >= 30 || hourly >= 300 || perClient >= 8)
      return fail(429);
    clients.set(client, perClient + 1);
    total++;
    hourly++;
    running++;
    try {
      const result = checkPlan(input.data, await plan(input.data));
      res
        .writeHead(200, { "Content-Type": "application/json; charset=utf-8" })
        .end(JSON.stringify(result));
    } catch {
      fail(503);
    } finally {
      running--;
    }
  };
}

export function connect(endpoint: string) {
  const questions = questionsFor(practicePlanner(endpoint));
  const practice = practiceHandler();
  return (req: IncomingMessage, res: ServerResponse) =>
    req.url === "/practice" ? practice(req, res) : questions(req, res);
}
