import { defineChannel, GET, POST } from "eve/channels";
import { z } from "zod";
import { callFields } from "../../src/brief.ts";
import { IntakeError, turn } from "../../src/intake.ts";
import { NotAllowed } from "../../src/engine.ts";
import { PlanError } from "../../src/plan.ts";
import { SignInError } from "../../src/signin.ts";
import { desk, DeskError, KNOCK_HEADER, type Desk } from "../lib/desk.ts";

const HEADERS = { "Cache-Control": "no-store" };
const approval = callFields.extend({
  id: z.string(),
  phone: z.string(),
  seal: z.string(),
  opening: z.string(),
  task: z.string(),
});
const round = z.array(approval).min(1).max(5);
const planId = z.object({ id: z.string() });
const pick = z.object({
  businessId: z.string(),
  jobId: z.string(),
  total: z.number().int(),
});
const revision = z.strictObject({ base: z.string() });
const answerTurn = revision.extend({ input: turn });

const refuse = (status: number, error: string) =>
  Response.json({ error }, { status, headers: HEADERS });
const LOCKED = "This desk is private. Sign in under My quotes.";
const go = (to: string, cookie?: string) =>
  new Response(null, {
    status: 303,
    headers: {
      ...HEADERS,
      Location: to,
      ...(cookie ? { "Set-Cookie": cookie } : {}),
    },
  });

/** Answers expected refusals in plain words and keeps everything else in the log. */
async function answer(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    if (
      [NotAllowed, PlanError, DeskError, SignInError, IntakeError].some(
        (known) => error instanceof known,
      )
    ) {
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
  const seen = batch ? round.parse(body) : approval.parse(body);
  const haggle = at.reviewed(Array.isArray(seen) ? seen : [seen]);
  const pending = Array.isArray(seen)
    ? haggle.collect(seen)
    : haggle.approve(seen.id, seen);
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
  request: async (at, body) => {
    const { base, input } = answerTurn.parse(body);
    return at.request(base, input, false);
  },
  search: async (at, body) => {
    const { base, input } = answerTurn.parse(body);
    return at.request(base, input, true);
  },
  switch: (at, body) => {
    const { base, id } = revision.extend({ id: z.string() }).parse(body);
    return at.switchRequest(base, id);
  },
  edit: (at, body) => at.reset(revision.parse(body).base, true),
  reset: (at, body) => at.reset(revision.parse(body).base, false),
  prepare: (at, body) => at.prepare(revision.parse(body).base),
  post: async (at, body) => {
    const note = z
      .object({
        jobId: z.string(),
        id: z.uuid(),
        text: z.string().trim().min(1).max(1000),
        replyTo: z.string().optional(),
        strategy: z.enum(["note", "private", "match"]).default("note"),
      })
      .strict()
      .parse(body);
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

  hangup: async (at, body) => (
    at.active().hangUp(planId.parse(body).id),
    at.view()
  ),
  skip: async (at, body) => (
    at.active().skip(planId.parse(body).id),
    at.view()
  ),
  retry: async (at, body) => (
    at.active().retry(planId.parse(body).id),
    at.view()
  ),
  choose: async (at, body) => {
    const { jobId, businessId, total } = pick.parse(body);
    const current = at.active();
    if (
      current.state.job.id !== jobId ||
      !current
        .current()
        .some((q) => q.businessId === businessId && q.total === total)
    ) {
      throw new NotAllowed("The price changed. Check the latest quote.");
    }
    current.choose(businessId);
    return at.view();
  },
};

/** The board's own routes. A person's button press is the only thing that can start a call. */
export default defineChannel({
  routes: [
    GET("/eve/v1/board/owner", (request) =>
      answer(async () => {
        const at = await desk();
        const key = new URL(request.url).searchParams.get("key") ?? "";

        if (!at.isOwnerKey(key)) {
          return refuse(403, "That sign-in is invalid.");
        }

        return go("/", at.ownerCookie());
      }),
    ),
    // A bare URL always opens. New browsers get an empty, in-tab rehearsal
    // without a desk identifier, Board data, grant or ability to run actions.
    GET("/eve/v1/board/session", (request) =>
      answer(async () => {
        const at = await desk();
        const headers = new Headers(HEADERS);
        const release = process.env["HAGGLE_RELEASE"];
        if (release && /^[a-f0-9]{40}$/.test(release))
          headers.set("X-Haggle-Release", release);
        if (!(await at.isOwner(request)))
          return Response.json({ guest: true }, { headers });
        return Response.json(
          { view: await at.view(), canPair: at.hasCookie(request) },
          { headers },
        );
      }),
    ),
    POST("/eve/v1/board/browser", (request) =>
      answer(async () => {
        const at = await desk();
        const self = new URL(at.self);
        if (
          request.headers.get("origin") !== self.origin ||
          !(
            self.protocol === "https:" ||
            (self.protocol === "http:" &&
              ["localhost", "127.0.0.1", "[::1]"].includes(self.hostname))
          )
        ) {
          return refuse(403, "Use this desk’s secure address.");
        }
        const input = z
          .discriminatedUnion("action", [
            z.strictObject({ action: z.literal("issue") }),
            z.strictObject({
              action: z.literal("redeem"),
              code: z.string().regex(/^\d{8}$/),
            }),
          ])
          .parse(await request.json());
        if (input.action === "issue") {
          if (!at.hasCookie(request)) return refuse(401, LOCKED);
          return Response.json(await at.issueCode(), { headers: HEADERS });
        }
        if (!(await at.redeemCode(input.code)))
          return refuse(
            403,
            "That code is incorrect or expired. Generate a new code on your signed-in device.",
          );
        return Response.json(
          { connected: true },
          { headers: { ...HEADERS, "Set-Cookie": at.ownerCookie() } },
        );
      }),
    ),
    GET("/eve/v1/board", (request) =>
      answer(async () => {
        const at = await desk();

        return (await at.isOwner(request))
          ? Response.json(await at.view(), { headers: HEADERS })
          : refuse(401, LOCKED);
      }),
    ),
    GET(
      "/eve/v1/board/knock",
      async () =>
        new Response(null, {
          status: 401,
          headers: { ...HEADERS, [KNOCK_HEADER]: "here" },
        }),
    ),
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
        const run = Object.hasOwn(ACTIONS, params["action"] ?? "")
          ? ACTIONS[params["action"] ?? ""]
          : undefined;

        // Another site cannot make the owner's browser place a call.
        if (request.headers.get("origin") !== new URL(at.self).origin) {
          return refuse(403, "That request did not come from this page.");
        }

        if (!(await at.isOwner(request))) {
          return refuse(401, LOCKED);
        }

        if (!run) return refuse(404, "Nothing here.");
        const result = await run(at, await request.json());
        await at.flush();
        return Response.json(result, { headers: HEADERS });
      }),
    ),
  ],
});
