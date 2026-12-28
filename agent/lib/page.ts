import { lookup } from "node:dns/promises";
import { get } from "node:https";
import ipaddr from "ipaddr.js";
import { siteOf } from "../../src/shops.ts";

const LIMIT = 1_500_000;
export function publicAddress(value: string) {
  if (!ipaddr.isValid(value)) return false;
  const address = ipaddr.process(value);
  return (
    address.range() === "unicast" &&
    (address.kind() === "ipv4" || address.match(ipaddr.parse("2000::"), 3))
  );
}

/** Resolve once and connect to the checked address with normal hostname and TLS verification. */
async function read(
  url: URL,
  signal: AbortSignal,
): Promise<{ html?: string; redirect?: string }> {
  const answers = await lookup(url.hostname, { all: true, order: "ipv4first" });
  const address = answers[0];
  if (!address || !answers.every((a) => publicAddress(a.address))) return {};
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const request = get(
      url,
      {
        agent: false,
        signal,
        family: address.family,
        lookup: (_host, _options, done) =>
          done(null, address.address, address.family),
        headers: {
          Accept: "text/html",
          "Accept-Encoding": "identity",
          "User-Agent":
            "HaggleBells/0.2 (checks public business contact pages)",
        },
      },
      (response) => {
        const { statusCode = 0, headers } = response;
        if (statusCode >= 300 && statusCode < 400 && headers.location) {
          response.destroy();
          resolve({ redirect: headers.location });
          return;
        }
        if (statusCode !== 200 || !headers["content-type"]?.includes("html")) {
          response.destroy();
          resolve({});
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          // Large marketing sites often include a great deal of JS after the content.
          const remaining = LIMIT - size;
          chunks.push(chunk.subarray(0, remaining));
          size += chunk.length;
          if (size >= LIMIT) {
            resolve({ html: Buffer.concat(chunks).toString("utf8") });
            response.destroy();
          }
        });
        response.once("end", () =>
          resolve({ html: Buffer.concat(chunks).toString("utf8") }),
        );
        response.once("error", reject);
      },
    );
    request.once("error", reject);
  });
}

export async function readPage(url: string): Promise<string | undefined> {
  const site = siteOf(url);
  if (!site) return;
  const signal = AbortSignal.timeout(8_000);
  let next = new URL(url);
  for (let hop = 0; hop < 4 && siteOf(next.href) === site; hop++) {
    const result = await read(next, signal);
    if (!result.redirect) return result.html;
    next = new URL(result.redirect, next);
  }
  return;
}
