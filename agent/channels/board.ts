import { defineChannel, GET, POST } from "eve/channels";
import { z } from "zod";
import { ACTIONS } from "../lib/actions.ts";
import { IntakeError } from "../../src/intake.ts";
import { GarageError } from "../../src/garage.ts";
import { NotAllowed } from "../../src/engine.ts";
import { PlanError } from "../../src/plan.ts";
import { workosLogin } from "../../src/workos.ts";
import { SignInError } from "../../src/signin.ts";
import { desk, DeskError, KNOCK_HEADER } from "../lib/desk.ts";

const HEADERS = { "Cache-Control": "no-store" };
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
      [
        NotAllowed,
        PlanError,
        DeskError,
        SignInError,
        IntakeError,
        GarageError,
      ].some((known) => error instanceof known)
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

/** The board's own routes. A person's button press is the only thing that can start a call. */
export default defineChannel({
  routes: [
    GET("/eve/v1/board/workos", (request) =>
      answer(async () => workosLogin(request, await desk())),
    ),
    GET("/eve/v1/board/workos/callback", (request) =>
      answer(async () => workosLogin(request, await desk())),
    ),
    GET("/eve/v1/board/owner", (request) =>
      answer(async () => {
        const at = await desk();
        if (process.env["HAGGLE_SINGLE_SITE"] === "yes")
          return refuse(403, LOCKED);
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
            z.strictObject({ action: z.literal("logout") }),
            z.strictObject({
              action: z.literal("redeem"),
              code: z.string().regex(/^\d{8}$/),
            }),
          ])
          .parse(await request.json());
        if (input.action === "logout")
          return Response.json(
            { connected: false },
            { headers: { ...HEADERS, "Set-Cookie": at.ownerCookie(true) } },
          );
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

        return go(
          process.env["HAGGLE_SINGLE_SITE"] === "yes" ? "/?mode=live" : "/",
        );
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
