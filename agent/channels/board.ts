import { defineChannel, GET, POST } from "eve/channels";
import { z } from "zod";
import { NotAllowed } from "../../src/engine.ts";
import { PlanError } from "../../src/plan.ts";
import { SignInError } from "../../src/signin.ts";
import { desk, DeskError, OWNER_COOKIE, type Desk } from "../lib/desk.ts";

const HEADERS = { "Cache-Control": "no-store" };
const approval = z.object({ id: z.string(), opening: z.string(), task: z.string() });
const planId = z.object({ id: z.string() });
const pick = z.object({ businessId: z.string() });

const refuse = (status: number, error: string) => Response.json({ error }, { status, headers: HEADERS });
const LOCKED = "Open Haggle Bells with your owner link.";
const ownerCookie = (at: Desk, key: string) =>
  `${OWNER_COOKIE}=${key}; HttpOnly; SameSite=Lax; Path=/; Max-Age=1209600${at.self.startsWith("https://") ? "; Secure" : ""}`;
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

const ACTIONS: Record<string, (at: Desk, body: unknown) => Promise<unknown>> = {
  signin: async (at) => {
    if (!at.signIn) {
      throw new DeskError("Practice calls need no sign-in.");
    }

    return { url: await at.signIn.start() };
  },
  approve: async (at, body) => {
    const { id, ...seen } = approval.parse(body);

    if (at.signIn && !(await at.signIn.linked())) {
      throw new DeskError("Sign in to your call agent first.");
    }

    // The checks run before the first pause, so a refusal gets back and the call then runs on.
    let refused: unknown;
    const call = at.active().approve(id, seen).catch((error: unknown) => {
      refused = error;
    });
    await Promise.race([call, new Promise((resolve) => setImmediate(resolve))]);

    if (refused) {
      throw refused;
    }

    return at.view();
  },
  door: async (at) => (at.openDoor(), at.view()),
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

        return go("/", ownerCookie(at, key));
      }),
    ),
    GET("/eve/v1/board", (request) =>
      answer(async () => {
        const at = await desk();

        return at.isOwner(request)
          ? Response.json(await at.view(), { headers: HEADERS })
          : Response.json({ error: LOCKED, claim: at.canClaim() }, { status: 401, headers: HEADERS });
      }),
    ),
    GET("/eve/v1/board/signin/done", (request) =>
      answer(async () => {
        const at = await desk();

        if (!at.isOwner(request) || !at.signIn) {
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

        if (params["action"] === "claim") {
          const cookie = ownerCookie(at, await at.claim());

          return Response.json(await at.view(), { headers: { ...HEADERS, "Set-Cookie": cookie } });
        }

        if (!at.isOwner(request)) {
          return refuse(401, LOCKED);
        }

        return run ? Response.json(await run(at, await request.json()), { headers: HEADERS }) : refuse(404, "Nothing here.");
      }),
    ),
  ],
});
