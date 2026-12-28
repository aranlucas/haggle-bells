import { DELETE, defineChannel, GET, PATCH, POST, PUT } from "eve/channels";
import { CALLBOARD } from "../lib/callboard.ts";
import { desk } from "../lib/desk.ts";

/** The whole message board, in Vercel Board's own viewer. Only the owner gets in. */
async function show(request: Request): Promise<Response> {
  const at = await desk();

  if (!(await at.isOwner(request))) {
    return new Response("This board is private. Sign in under My quotes.", {
      status: 401,
    });
  }

  // Next passes requests on under its own name. The viewer has to see the address the owner is on.
  const { pathname, search } = new URL(request.url);

  const viewer = new Request(new URL(pathname + search, at.self), request);
  // The inspector accepts mixed case, but local Board handles are lowercase.
  // Keep structured parameters (especially case-sensitive avatar URLs) intact.
  const profile = viewer.headers.get("x-board-profile");
  if (profile) {
    viewer.headers.set(
      "x-board-profile",
      profile.replace(/^[A-Za-z][A-Za-z0-9-]*(?=;|$)/, (name) =>
        name.toLowerCase(),
      ),
    );
  }

  return at.callboard.page(viewer);
}

const PATHS = [CALLBOARD, `${CALLBOARD}/**`] as const;

export default defineChannel({
  routes: PATHS.flatMap((path) => [
    GET(path, show),
    POST(path, show),
    PATCH(path, show),
    PUT(path, show),
    DELETE(path, show),
  ]),
});
