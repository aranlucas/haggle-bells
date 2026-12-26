import { defineChannel, GET, POST } from "eve/channels";
import { z } from "zod";
import { callFields } from "../../src/brief.ts";
import { NotAllowed } from "../../src/engine.ts";
import { PlanError } from "../../src/plan.ts";
import { SignInError } from "../../src/signin.ts";
import { desk, DeskError, KNOCK_HEADER, OWNER_COOKIE, type Desk } from "../lib/desk.ts";

const HEADERS = { "Cache-Control": "no-store" };
const approval = callFields.extend({ id: z.string(), opening: z.string(), task: z.string() });
const round = z.array(approval.extend({ phone: z.string() })).min(1).max(5);
const planId = z.object({ id: z.string() });
const pick = z.object({ businessId: z.string() });

const refuse = (status: number, error: string) => Response.json({ error }, { status, headers: HEADERS });
const LOCKED = "Open Haggle Bells with your owner link.";
const go = (to: string, cookie?: string) =>
  new Response(null, { status: 303, headers: { ...HEADERS, Location: to, ...(cookie ? { "Set-Cookie": cookie } : {}) } });

/** Answers expected refusals in plain words and keeps everything else in the log. */
async function answer(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    if ([NotAllowed, PlanError, DeskError, SignInError].some((known) => error instanceof known)) {
      return refuse(409, (error as Error).message);
    }

    if (error instanceof z.ZodError || error instanceof SyntaxError) {
      return refuse(400, "That request is not readable.");
    }

    console.error(error);

    return refuse(500, "Something went wrong. Check the log.");
  }
}

async function start(at: Desk, body: unknown, batch: boolean) {
  if (at.signIn && !(await at.signIn.linked())) {
    throw new DeskError("Sign in to your call agent first.");
  }

  // The checks run before the first pause, so a refusal gets back and the call then runs on.
  let refused: unknown;
  const haggle = at.active();
  const seen = batch ? round.parse(body) : approval.parse(body);
  const pending = Array.isArray(seen) ? haggle.collect(seen) : haggle.approve(seen.id, seen);
  const call = pending.catch((error: unknown) => {
    refused = error;
  });
  await Promise.race([call, new Promise((resolve) => setImmediate(resolve))]);

  if (refused) {
    throw refused;
  }

  return at.view();
}

const ACTIONS: Record<string, (at: Desk, body: unknown) => Promise<unknown>> = {
  post: async (at, body) => {
    const note = z.object({
      jobId: z.string(), id: z.uuid(), text: z.string().trim().min(1).max(1000),
      replyTo: z.string().optional(), strategy: z.enum(["note", "private", "match"]).default("note"),
    }).strict().parse(body);
    await at.callboard.post(at.active(), note);
    return at.view();
  },
  sync: async (at) => {
    at.callboard.update(at.active(), true);
    return at.view();
  },
  signin: async (at) => {
    if (!at.signIn) {
      throw new DeskError("Practice calls need no sign-in.");
    }

    return { url: await at.signIn.start() };
  },
  approve: (at, body) => start(at, body, false),
  collect: (at, body) => start(at, body, true),

  hangup: async (at, body) => (at.active().hangUp(planId.parse(body).id), at.view()),
  skip: async (at, body) => (at.active().skip(planId.parse(body).id), at.view()),
  retry: async (at, body) => (at.active().retry(planId.parse(body).id), at.view()),
  choose: async (at, body) => (at.active().choose(pick.parse(body).businessId), at.view()),
};

/** The board's own routes. A person's button press is the only thing that can start a call. */
export default defineChannel({
  routes: [
    GET("/eve/v1/board/owner", (request) =>
      answer(async () => {
        const at = await desk();
        const key = new URL(request.url).searchParams.get("key") ?? "";

        if (!at.isOwnerKey(key)) {
          return refuse(403, "That owner link is not right.");
        }

        const secure = at.self.startsWith("https://") ? "; Secure" : "";

        return go("/", `${OWNER_COOKIE}=${key}; HttpOnly; SameSite=Lax; Path=/; Max-Age=1209600${secure}`);
      }),
    ),
    GET("/eve/v1/board", (request) =>
      answer(async () => {
        const at = await desk();

        return (await at.isOwner(request)) ? Response.json(await at.view(), { headers: HEADERS }) : refuse(401, LOCKED);
      }),
    ),
    GET("/eve/v1/board/knock", async () => new Response(null, { status: 401, headers: { ...HEADERS, [KNOCK_HEADER]: "here" } })),
    GET("/eve/v1/board/signin/done", (request) =>
      answer(async () => {
        const at = await desk();

        if (!(await at.isOwner(request)) || !at.signIn) {
          return refuse(401, LOCKED);
        }

        await at.signIn.finish(new URL(request.url).searchParams);

        return go("/");
      }),
    ),
    POST("/eve/v1/board/do/:action", (request, { params }) =>
      answer(async () => {
        const at = await desk();
        const run = Object.hasOwn(ACTIONS, params["action"] ?? "") ? ACTIONS[params["action"] ?? ""] : undefined;

        // Another site cannot make the owner's browser place a call.
        if (request.headers.get("origin") !== new URL(at.self).origin) {
          return refuse(403, "That request did not come from this page.");
        }

        if (!(await at.isOwner(request))) {
          return refuse(401, LOCKED);
        }

        return run ? Response.json(await run(at, await request.json()), { headers: HEADERS }) : refuse(404, "Nothing here.");
      }),
    ),
  ],
});
