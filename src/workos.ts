import { WorkOS } from "@workos-inc/node";
import { same } from "./signin.ts";

export function ownerAuth() {
  const apiKey = process.env.WORKOS_API_KEY;
  const clientId = process.env.WORKOS_CLIENT_ID;
  const email = process.env.HAGGLE_OWNER_EMAIL?.trim().toLowerCase();
  if (!apiKey || !clientId || !email || process.env.HAGGLE_PRACTICE) return;
  return { apiKey, clientId, email };
}

const start = "/eve/v1/board/workos";
const callback = start + "/callback";

export async function workosLogin(
  request: Request,
  desk: { self: string; ownerCookie(): string },
  config = ownerAuth(),
  auth = config && new WorkOS(config.apiKey).userManagement,
) {
  const origin = new URL(desk.self);
  const secure = origin.protocol === "https:";
  if (!config || !auth || (!secure && origin.hostname !== "localhost"))
    return new Response(null, { status: 404 });

  const name = secure ? "__Host-haggle_workos" : "haggle_workos_" + origin.port;
  const cookie = (value: string) =>
    `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${value ? 600 : 0}${secure ? "; Secure" : ""}`;
  const headers = new Headers({
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
  });
  const redirect = (to: string, value = "") => {
    headers.append("Set-Cookie", cookie(value));
    headers.set("Location", to);
    return new Response(null, { status: 303, headers });
  };

  const { pathname, searchParams } = new URL(request.url);
  const { clientId, email } = config;
  if (pathname === start) {
    const { url, state, codeVerifier } = await auth.getAuthorizationUrlWithPKCE(
      {
        clientId,
        provider: "authkit",
        redirectUri: origin.origin + callback,
        screenHint: "sign-in",
        prompt: "login",
      },
    );
    return redirect(url, state + "." + codeVerifier);
  }

  const failed = "/?mode=live&auth=failed";
  const [state, codeVerifier] =
    request.headers
      .get("cookie")
      ?.split(/;\s*/)
      .find((part) => part.startsWith(name + "="))
      ?.slice(name.length + 1)
      .split(".") ?? [];
  const code = searchParams.get("code");
  if (
    !state ||
    !codeVerifier ||
    !code ||
    searchParams.has("error") ||
    !same(state, searchParams.get("state") ?? "")
  )
    return redirect(failed);

  try {
    const { user, impersonator } = await auth.authenticateWithCode({
      clientId,
      code,
      codeVerifier,
    });
    if (
      impersonator ||
      !user.emailVerified ||
      user.email.toLowerCase() !== email
    )
      return redirect(failed);
  } catch {
    // Provider errors can contain account details. Keep them out of logs and URLs.
    return redirect(failed);
  }
  headers.append("Set-Cookie", desk.ownerCookie());
  return redirect("/?mode=live");
}
