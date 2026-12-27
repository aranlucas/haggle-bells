import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { gzipSync } from "node:zlib";

// Serve only the rehearsal and a fixed link to the host's sign-in gate.
// No owner credentials, requests, or query parameters are forwarded.
export function demoServer(html, liveOrigin = "") {
  const login = liveOrigin ? new URL(liveOrigin) : undefined;
  if (login && (login.protocol !== "https:" || login.href !== login.origin + "/")) {
    throw new Error("Set a bare HTTPS origin for the private sign-in gate.");
  }
  if (html.includes('<div id="root" data-login>') !== !!login) {
    throw new Error("The demo and its sign-in configuration must match.");
  }
  const compressed = gzipSync(html);
  return createServer((req, res) => {
    const path = req.url.split("?")[0];
    const signingIn = !!login && req.url === "/live";
    if (!signingIn && path !== "/" && path !== "/index.html") return res.writeHead(404).end();
    if (req.method !== "GET" && req.method !== "HEAD") {
      return res.writeHead(405, { Allow: "GET, HEAD" }).end();
    }
    if (signingIn) {
      return res.writeHead(303, {
        Location: login.href, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
      }).end();
    }
    const gzip = /\bgzip\b/.test(req.headers["accept-encoding"] ?? "");
    const body = gzip ? compressed : html;
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Length": body.length,
      "Cache-Control": "no-cache",
      "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Permissions-Policy": "microphone=(), camera=(), geolocation=()",
      Vary: "Accept-Encoding",
      ...(gzip ? { "Content-Encoding": "gzip" } : {}),
    });
    res.end(req.method === "HEAD" ? undefined : body);
  });
}

if (import.meta.main) {
  const html = readFileSync(new URL("index.html", import.meta.url));
  if (!html.includes("default-src 'none'") || !html.includes("Haggle Bells")) throw new Error("Build the practice page first.");
  demoServer(html, process.env.HAGGLE_LIVE_ORIGIN).listen(Number(process.env.PORT || 8090), "0.0.0.0");
}
