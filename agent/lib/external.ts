import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { Hit } from "../../src/shops.ts";

/**
 * Every outside service, in one file. Tests replace it with stand-ins, so none can reach a real
 * model or phone line.
 */
// On the Sprite this can point at a connector, which adds the key without the Sprite seeing it.
const modelUrl = (process.env["HAGGLE_MODEL_URL"] ?? "https://zerorouter.fly.dev/v1").replace(/\/$/, "");
const modelKey = process.env["ZEROROUTER_API_KEY"];

const zerorouter = createOpenAICompatible({
  name: "zerorouter",
  baseURL: modelUrl,
  ...(modelKey ? { apiKey: modelKey } : {}),
  includeUsage: true,
});

export const model = zerorouter("auto");

/** Reaches the owner's call agent and its sign-in service. */
export const callAgentFetch: typeof fetch = (input, init) => fetch(input, init);

/** Searches the web through the same service as the model. */
export async function searchWeb(query: string): Promise<Hit[]> {
  const response = await fetch(`${modelUrl}/search`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(modelKey ? { Authorization: `Bearer ${modelKey}` } : {}) },
    body: JSON.stringify({ query, max_results: 10 }),
    signal: AbortSignal.timeout(20_000),
  });

  if (!response.ok) {
    throw new Error(`The web search answered ${response.status}.`);
  }

  return ((await response.json()) as { results?: Hit[] }).results ?? [];
}

const PAGE_LIMIT = 1_500_000;

/** Reads one public web page. An address from a search result must never reach anything private. */
export async function readPage(url: string): Promise<string | undefined> {
  let next = new URL(url);

  for (let hops = 0; hops < 4; hops += 1) {
    if (next.protocol !== "https:" || next.port || !/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(next.hostname) || /\.(internal|local|localhost|test|home|lan)$/i.test(next.hostname)) {
      return undefined;
    }

    const response = await fetch(next, {
      redirect: "manual",
      headers: { Accept: "text/html", "User-Agent": "HaggleBells/0.1 (reads a shop's phone number)" },
      signal: AbortSignal.timeout(8_000),
    });
    const location = response.headers.get("location");

    if (response.status >= 300 && response.status < 400 && location) {
      next = new URL(location, next);
      continue;
    }

    if (!response.ok || !response.headers.get("content-type")?.includes("html") || !response.body) {
      return undefined;
    }

    const decoder = new TextDecoder();
    let html = "";

    for await (const chunk of response.body) {
      html += decoder.decode(chunk, { stream: true });

      if (html.length > PAGE_LIMIT) {
        break;
      }
    }

    return html;
  }

  return undefined;
}
