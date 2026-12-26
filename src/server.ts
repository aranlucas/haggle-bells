import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import { DigitsCaller } from "./digits.ts";
import { Haggle, NotAllowed, type State } from "./engine.ts";
import { PlanError } from "./plan.ts";
import { PracticeCaller, practiceBusinesses, practiceJob } from "./practice.ts";
import { PrivateFile, same, SignIn, SignInError, type Grant } from "./signin.ts";
import type { Business, Job } from "./types.ts";
import { viewOf } from "./view.ts";

export interface ServerOptions {
  /** This agent's own public address, without a trailing slash. */
  self: string;
  /** The key that proves the visitor is the owner. Nobody else sees or does anything. */
  ownerKey: string;
  data: string;
  assets: string;
  /** The call agent's address. Leave it out to practise. */
  gateway?: string;
  expectedLine?: string;
  job?: Job;
  businesses?: Business[];
  fetch?: typeof fetch;
}

const TYPES: Record<string, string> = { "index.html": "text/html; charset=utf-8", "core.js": "text/javascript; charset=utf-8" };

class Refused extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function createApp(options: ServerOptions): Promise<Server> {
  const live = options.gateway !== undefined;
  const files = new PrivateFile<State>(`${options.data}/${live ? "live" : "practice"}.json`);
  const signIn = options.gateway === undefined ? undefined : new SignIn({
    gateway: options.gateway,
    self: options.self,
    store: new PrivateFile<Grant>(`${options.data}/grant.json`),
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
  const fresh = () => Haggle.create(options.job ?? practiceJob, options.businesses ?? practiceBusinesses);
  const saved = await files.read();

  if (saved) {
    // A restart cannot tell how a running call ended, so it is never quietly dialled again.
    for (const plan of saved.plans.filter((candidate) => candidate.state === "calling")) {
      plan.state = "failed";
      plan.note = "Haggle Bells restarted during this call. Check your call history.";
    }
  }

  let writing = Promise.resolve();
  const save = (state: State) => {
    const copy = structuredClone(state);
    writing = writing.then(() => files.write(copy)).catch((error: unknown) => console.error("Could not save:", error));
  };
  const caller = options.gateway !== undefined && signIn
    ? new DigitsCaller({
        origin: options.gateway,
        token: () => signIn.token(),
        ...(options.expectedLine ? { expectedLine: options.expectedLine } : {}),
        ...(options.fetch ? { fetch: options.fetch } : {}),
      })
    : new PracticeCaller(750);
  const haggle = new Haggle(saved ?? fresh(), caller, { changed: save });

  const isOwner = (request: IncomingMessage) => {
    const cookie = /(?:^|;\s*)haggle_owner=([^;]+)/.exec(request.headers.cookie ?? "")?.[1];

    return cookie !== undefined && same(cookie, options.ownerKey);
  };

  async function route(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? "/", options.self);
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(body));
    };
    const go = (to: string, cookie?: string) => {
      response.writeHead(303, { Location: to, "Cache-Control": "no-store", ...(cookie ? { "Set-Cookie": cookie } : {}) }).end();
    };

    if (request.method === "GET" && url.pathname === "/owner") {
      if (!same(url.searchParams.get("key") ?? "", options.ownerKey)) {
        throw new Refused(403, "That owner link is not right.");
      }

      const secure = options.self.startsWith("https://") ? "; Secure" : "";
      go("/", `haggle_owner=${options.ownerKey}; HttpOnly; SameSite=Lax; Path=/; Max-Age=1209600${secure}`);

      return;
    }

    if (!isOwner(request)) {
      throw new Refused(401, "Open Haggle Bells with your owner link.");
    }

    if (request.method === "GET") {
      const asset = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      const type = TYPES[asset];

      if (type) {
        response.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" }).end(await readFile(`${options.assets}/${asset}`));
      } else if (url.pathname === "/api/view") {
        send(200, viewOf(haggle, { live, linked: signIn ? await signIn.linked() : true }));
      } else if (url.pathname === "/signin/done" && signIn) {
        await signIn.finish(url.searchParams);
        go("/");
      } else {
        throw new Refused(404, "Nothing here.");
      }

      return;
    }

    // Another site cannot make the owner's browser place a call.
    if (request.method !== "POST" || request.headers.origin !== new URL(options.self).origin) {
      throw new Refused(403, "That request did not come from this page.");
    }

    const body = await readBody(request);
    const text = (key: string) => {
      const value = body[key];

      if (typeof value !== "string") {
        throw new Refused(400, `Missing ${key}.`);
      }

      return value;
    };

    if (url.pathname === "/api/signin" && signIn) {
      send(200, { url: await signIn.start() });

      return;
    }

    if (url.pathname === "/api/approve") {
      if (signIn && !(await signIn.linked())) {
        throw new Refused(409, "Sign in to your call agent first.");
      }

      // Checks run before the first pause, so a refusal reaches the owner and the call then runs on.
      let refused: unknown;
      const call = haggle.approve(text("id"), { opening: text("opening"), task: text("task") }).catch((error: unknown) => {
        refused = error;
      });
      await Promise.race([call, new Promise((resolve) => setImmediate(resolve))]);

      if (refused) {
        throw refused;
      }
    } else if (url.pathname === "/api/skip") {
      haggle.skip(text("id"));
    } else if (url.pathname === "/api/retry") {
      haggle.retry(text("id"));
    } else if (url.pathname === "/api/choose") {
      haggle.choose(text("businessId"));
    } else {
      throw new Refused(404, "Nothing here.");
    }

    send(200, viewOf(haggle, { live, linked: signIn ? await signIn.linked() : true }));
  }

  return createServer((request, response) => {
    route(request, response).catch((error: unknown) => {
      const status = error instanceof Refused ? error.status : error instanceof NotAllowed || error instanceof PlanError || error instanceof SignInError ? 409 : 500;

      if (status === 500) {
        console.error(error);
      }

      const message = status === 500 ? "Something went wrong. Check the log." : (error as Error).message;
      response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify({ error: message }));
    });
  });
}

async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  let text = "";

  for await (const chunk of request.setEncoding("utf8")) {
    text += chunk;

    if (text.length > 64_000) {
      throw new Refused(413, "That request is too big.");
    }
  }

  try {
    const body: unknown = JSON.parse(text);

    return typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  } catch {
    throw new Refused(400, "That request is not readable.");
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = process.env;
  const port = Number(env["PORT"] ?? 8080);
  const data = env["HAGGLE_DATA"] ?? "data";
  const keys = new PrivateFile<{ key: string }>(`${data}/owner.json`);
  let owner = await keys.read();

  if (!owner) {
    owner = { key: randomBytes(32).toString("base64url") };
    await keys.write(owner);
  }

  const plan = env["HAGGLE_JOB"] ? (JSON.parse(await readFile(env["HAGGLE_JOB"], "utf8")) as { job: Job; businesses: Business[] }) : undefined;
  const self = env["HAGGLE_URL"] ?? `http://localhost:${port}`;
  const app = await createApp({
    self,
    ownerKey: owner.key,
    data,
    assets: "dist",
    ...(env["HAGGLE_GATEWAY"] ? { gateway: env["HAGGLE_GATEWAY"] } : {}),
    ...(env["HAGGLE_LINE"] ? { expectedLine: env["HAGGLE_LINE"] } : {}),
    ...plan,
  });

  if (env["HAGGLE_GATEWAY"] && !plan) {
    throw new Error("Real calls need a real job. Set HAGGLE_JOB to its file.");
  }

  app.listen(port, () => console.log(`Haggle Bells is at ${self}. Your owner link's key is in ${data}/owner.json.`));
}
