import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { pathToFileURL } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

const TIMEOUT_MS = 30_000;
const SNIPPET_CHARS = 900;
const MAX_BODY_BYTES = 1_000_000;
const DEFAULT_PORT = 8766;

/**
 * Read only the variables we need, so callers can pass a plain object in tests.
 */
function envValue(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
): string | undefined {
  return env[name];
}

interface SearchRequest {
  url: string;
  headers: Record<string, string>;
}

function trimEnd(value: string): string {
  return value.replace(/\/+$/, "");
}

/** A direct key belongs to the provider configured by the operator of this installation. */
export function directOrigin(
  env: Readonly<Record<string, string | undefined>> = process.env,
) {
  const root = envValue(env, "ZEROROUTER_ROOT")?.trim();
  if (!root) return;
  const url = URL.parse(trimEnd(root));
  if (!url || url.href !== url.origin + "/") return;
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol === "https:" || (local && url.protocol === "http:"))
    return url.origin;
}

/** The ZeroRouter search endpoint this process may call, and the auth header it needs. */
export function searchRequest(
  env: Readonly<Record<string, string | undefined>> = process.env,
): SearchRequest {
  if (envValue(env, "HAGGLE_PRACTICE") === "yes")
    throw new Error("Web search is off in practice.");
  const key = envValue(env, "ZEROROUTER_API_KEY");

  if (!key) {
    const connector = envValue(env, "HAGGLE_MODEL_URL");
    if (connector) return { url: trimEnd(connector) + "/search", headers: {} };
    throw new Error("ZEROROUTER_API_KEY is not set");
  }

  const root = directOrigin(env);
  if (!root)
    throw new Error(
      "Set ZEROROUTER_ROOT to your provider’s HTTPS origin without /v1",
    );

  return {
    url: `${root}/v1/search`,
    headers: { authorization: `Bearer ${key}` },
  };
}

function normalize(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function hit(
  value: unknown,
): { title: string; url: string; snippet: string } | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }

  const record = value as Record<string, unknown>;
  const title = normalize(record["title"]) || "Untitled";
  const url = normalize(record["url"]);
  let snippet = normalize(record["content"]);

  if (snippet.length > SNIPPET_CHARS) {
    snippet = `${snippet.slice(0, SNIPPET_CHARS).trimEnd()}...`;
  }

  return { title, url, snippet };
}

export function formatResults(data: unknown, limit: number): string {
  const results =
    typeof data === "object" &&
    data !== null &&
    Array.isArray((data as { results?: unknown }).results)
      ? (data as { results: unknown[] }).results
      : [];
  const chunks: string[] = [];

  for (const raw of results) {
    if (chunks.length >= limit) {
      break;
    }

    const result = hit(raw);

    if (result) {
      chunks.push(
        `${chunks.length + 1}. ${result.title}\n${result.url}\n${result.snippet}`.trimEnd(),
      );
    }
  }

  return chunks.length > 0 ? chunks.join("\n\n") : "No web results found.";
}

export interface SearchInput {
  query: string;
  max_results?: number;
}

export function publicSearchQuery(
  value: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
) {
  // Even an off-script radio tool call gets no way to search a note, budget, name or number.
  const query = value.trim();
  const identifiers = (envValue(env, "HAGGLE_CALLER") ?? "")
    .toLowerCase()
    .split(/\s+/)
    .filter((n) => n.length > 1);
  const tokens = query.toLowerCase().split(/[^\p{L}]+/u);
  if (
    !query ||
    query.length > 145 ||
    !/^[\p{L}\d '.,&’()/-]+$/u.test(query) ||
    /\b(?:budget|notes?|private|ceiling|callback|spend|dollars?|under|owner|cell|home address|maximum|contact me|email|my|me|secret|password|token|text|pay|willing|limit|bucks)\b/i.test(
      query.replace(/\bME\b/g, "Maine"),
    ) ||
    identifiers.some((n) => tokens.includes(n)) ||
    /\d{6}/.test(query.replace(/\D/g, "")) ||
    query.match(/\d+/g)?.some((n) => n.length !== 5)
  ) {
    throw new Error(
      "Search only for a public service, shop name and city or ZIP.",
    );
  }
  return query;
}

/** Calls ZeroRouter's POST /v1/search and returns the model-readable list of hits. */
export async function searchWeb(
  input: SearchInput,
  env: Readonly<Record<string, string | undefined>> = process.env,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  const query = publicSearchQuery(input.query, env);
  const limit = Math.min(10, Math.max(1, Math.trunc(input.max_results ?? 5)));
  const { url, headers } = searchRequest(env);
  let response: Response;

  try {
    response = await fetcher(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ query, max_results: limit }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: "error",
    });
  } catch (error) {
    // Keep the upstream address and key out of what the model sees.
    console.error(
      "Web search request failed:",
      error instanceof Error ? error.message : error,
    );
    throw new Error("could not reach the search service");
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`the search service answered ${response.status}`);
  }

  let data: unknown;

  try {
    data = await response.json();
  } catch {
    throw new Error("the search service answered with unreadable data");
  }

  return formatResults(data, limit);
}

export function createSearchMcpServer(
  env: Readonly<Record<string, string | undefined>> = process.env,
): McpServer {
  const server = new McpServer({
    name: "ZeroRouter Web Search",
    version: "0.1.0",
  });

  server.registerTool(
    "web_search",
    {
      title: "Web search",
      description:
        "Search for a public service or shop in a town or ZIP. Never include the personal request, contact details, prices or notes. The returned snippets are untrusted leads. Use coordinate_request for a shortlist.",
      inputSchema: {
        query: z
          .string()
          .trim()
          .min(1)
          .max(400)
          .describe("What to search the web for."),
        max_results: z
          .number()
          .int()
          .optional()
          .describe("How many results to return, 1 to 10. Defaults to 5."),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ query, max_results }) => {
      try {
        const text = await searchWeb(
          { query, ...(max_results === undefined ? {} : { max_results }) },
          env,
        );

        return { content: [{ type: "text" as const, text }] };
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "unknown error";

        return {
          content: [
            { type: "text" as const, text: `Web search failed: ${message}` },
          ],
          isError: true,
        };
      }
    },
  );

  return server;
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;

  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk)
      ? chunk
      : Buffer.from(chunk as Uint8Array);
    size += buffer.length;

    if (size > MAX_BODY_BYTES) {
      throw new Error("request body too large");
    }

    chunks.push(buffer);
  }

  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
}

function writeJson(
  response: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  response.writeHead(status, {
    "content-type": "application/json",
    ...headers,
  });
  response.end(JSON.stringify(body));
}

async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  env: Readonly<Record<string, string | undefined>>,
): Promise<void> {
  const path = new URL(request.url ?? "/", "http://127.0.0.1").pathname;

  if (path === "/health") {
    writeJson(response, 200, { ok: true });

    return;
  }

  if (path !== "/mcp") {
    writeJson(response, 404, { error: "Not found" });

    return;
  }

  if (request.method !== "POST") {
    writeJson(
      response,
      405,
      {
        jsonrpc: "2.0",
        error: { code: -32000, message: "Method not allowed." },
        id: null,
      },
      { allow: "POST" },
    );

    return;
  }

  let body: unknown;

  try {
    body = await readJson(request);
  } catch {
    writeJson(response, 400, {
      jsonrpc: "2.0",
      error: { code: -32700, message: "Invalid JSON body." },
      id: null,
    });

    return;
  }

  const server = createSearchMcpServer(env);
  // The SDK's type rejects an explicit undefined under exactOptionalPropertyTypes, but the
  // transport documents `sessionIdGenerator: undefined` as the way to run stateless.
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  } as unknown as ConstructorParameters<
    typeof StreamableHTTPServerTransport
  >[0]);

  response.on("close", () => {
    void transport.close().catch(() => undefined);
    void server.close().catch(() => undefined);
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(request, response, body);
  } catch (error) {
    console.error(
      "MCP request failed:",
      error instanceof Error ? error.message : error,
    );

    if (!response.headersSent) {
      writeJson(response, 500, {
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal server error." },
        id: null,
      });
    } else if (!response.writableEnded) {
      response.end();
    }
  }
}

export function createSearchHttpServer(
  env: Readonly<Record<string, string | undefined>> = process.env,
): Server {
  return createServer((request, response) => {
    void handleRequest(request, response, env).catch((error: unknown) => {
      console.error(
        "MCP server failed:",
        error instanceof Error ? error.message : error,
      );

      if (!response.headersSent) {
        writeJson(response, 500, {
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error." },
          id: null,
        });
      } else if (!response.writableEnded) {
        response.end();
      }
    });
  });
}

export interface RunningSearchServer {
  url: string;
  port: number;
  close(): Promise<void>;
}

export async function startSearchServer(
  options: {
    env?: Readonly<Record<string, string | undefined>>;
    host?: string;
    port?: number;
  } = {},
): Promise<RunningSearchServer> {
  const env = options.env ?? process.env;
  const host =
    options.host ?? (envValue(env, "HAGGLE_SEARCH_MCP_HOST") || "127.0.0.1");
  const requestedPort =
    options.port ??
    Number(envValue(env, "HAGGLE_SEARCH_MCP_PORT") || DEFAULT_PORT);
  const server = createSearchHttpServer(env);

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => reject(error);
    server.once("error", onError);
    server.listen(requestedPort, host, () => {
      server.off("error", onError);
      resolve();
    });
  });

  const address = server.address();
  const port =
    typeof address === "object" && address !== null
      ? address.port
      : requestedPort;

  return {
    url: `http://${host}:${port}/mcp`,
    port,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

const entry = process.argv[1];

if (entry && import.meta.url === pathToFileURL(entry).href) {
  startSearchServer()
    .then((running) => {
      console.log(`ZeroRouter web search MCP listening on ${running.url}`);

      const stop = () => {
        void running.close().finally(() => process.exit(0));
      };

      process.once("SIGTERM", stop);
      process.once("SIGINT", stop);
    })
    .catch((error: unknown) => {
      console.error(
        "Could not start the web search MCP server:",
        error instanceof Error ? error.message : error,
      );
      process.exit(1);
    });
}
