import { DELETE, defineChannel, GET, PATCH, POST, PUT } from "eve/channels";
import { CALLBOARD } from "../lib/callboard.ts";
import { desk } from "../lib/desk.ts";

/** The whole message board, in Vercel Board's own viewer. Only the owner gets in. */
async function show(request: Request): Promise<Response> {
  const at = await desk();

  if (!(await at.isOwner(request))) {
    return new Response("Open Haggle Bells with your owner link.", { status: 401 });
  }

  // Next passes requests on under its own name. The viewer has to see the address the owner is on.
  const { pathname, search } = new URL(request.url);

  return at.callboard.page(new Request(new URL(pathname + search, at.self), request));
}

const PATHS = [CALLBOARD, `${CALLBOARD}/**`] as const;

export default defineChannel({ routes: PATHS.flatMap((path) => [GET(path, show), POST(path, show), PATCH(path, show), PUT(path, show), DELETE(path, show)]) });
