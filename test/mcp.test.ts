import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { test, afterAll, beforeAll } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { searchToken } from "../mcp/local.ts";
import { POST } from "../app/api/mcp/route.ts";
import {
  searchRequest,
  startSearchServer,
  type RunningSearchServer,
} from "../mcp/search.ts";

interface SeenRequest {
  url: string;
  auth: string | undefined;
  body: { query: string; max_results?: number };
}

interface ToolResult {
  content?: { type: string; text?: string }[];
  isError?: boolean;
}

const seen: SeenRequest[] = [];
let upstream: Server;
let upstreamUrl = "";

async function open(
  env: Readonly<Record<string, string | undefined>>,
): Promise<{
  client: Client;
  running: RunningSearchServer;
  close: () => Promise<void>;
}> {
  const running = await startSearchServer({ env, host: "127.0.0.1", port: 0 });
  const client = new Client({ name: "mcp-test", version: "1.0.0" });

  await client.connect(new StreamableHTTPClientTransport(new URL(running.url)));

  return {
    client,
    running,
    close: async () => {
      await client.close();
      await running.close();
    },
  };
}

function text(result: unknown): string {
  const answer = result as ToolResult;

  return (answer.content ?? [])
    .filter((part) => part.type === "text")
    .map((part) => part.text ?? "")
    .join("\n");
}

function setEnv(name: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}

beforeAll(async () => {
  upstream = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk: Buffer) => (body += chunk.toString()));
    request.on("end", () => {
      const parsed = JSON.parse(body) as {
        query: string;
        max_results?: number;
      };
      seen.push({
        url: request.url ?? "",
        auth: request.headers.authorization,
        body: parsed,
      });
      response.setHeader("content-type", "application/json");

      if (parsed.query === "fail") {
        response.writeHead(503).end(JSON.stringify({ error: "down" }));

        return;
      }

      const results =
        parsed.query === "none"
          ? []
          : Array.from({ length: 12 }, (_, index) => ({
              title: `Shop ${index + 1}`,
              url: `https://shop${index + 1}.example`,
              content: `  Brake   pads ${index + 1}\n call +1 206 555 010${index + 1} `,
            }));

      response
        .writeHead(200)
        .end(JSON.stringify({ query: parsed.query, results }));
    });
  });

  await new Promise<void>((resolve) =>
    upstream.listen(0, "127.0.0.1", resolve),
  );
  upstreamUrl = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => {
    upstream.close(() => resolve());
    upstream.closeAllConnections();
  });
});

test("a direct key has no default destination and works only with an explicit provider origin", () => {
  const key = { ZEROROUTER_API_KEY: "sample-only" };
  for (const root of [
    "",
    "http://provider.example",
    "https://user@provider.example",
    "https://provider.example/v1",
    "https://provider.example/?q=1",
  ]) {
    assert.throws(
      () => searchRequest({ ...key, ZEROROUTER_ROOT: root }),
      /ZEROROUTER_ROOT/,
    );
  }
  assert.deepEqual(
    searchRequest({ ...key, ZEROROUTER_ROOT: "https://provider.example/" }),
    {
      url: "https://provider.example/v1/search",
      headers: { authorization: "Bearer sample-only" },
    },
  );
});

test("the MCP server publishes web_search and calls the configured ZeroRouter directly", async () => {
  const server = await open({
    ZEROROUTER_ROOT: upstreamUrl,
    ZEROROUTER_API_KEY: "test-key",
    HAGGLE_MODEL_URL: "https://gateway.invalid",
  });

  try {
    const listed = await server.client.listTools();
    assert.deepEqual(
      listed.tools.map((tool) => tool.name),
      ["web_search"],
    );
    seen.length = 0;
    const result = await server.client.callTool({
      name: "web_search",
      arguments: { query: "brake pads Seattle", max_results: 2 },
    });
    assert.equal((result as ToolResult).isError ?? false, false);
    assert.equal(
      text(result),
      "1. Shop 1\nhttps://shop1.example\nBrake pads 1 call +1 206 555 0101\n\n" +
        "2. Shop 2\nhttps://shop2.example\nBrake pads 2 call +1 206 555 0102",
    );
    assert.deepEqual(seen, [
      {
        url: "/v1/search",
        auth: "Bearer test-key",
        body: { query: "brake pads Seattle", max_results: 2 },
      },
    ]);
  } finally {
    await server.close();
  }
});

test("without an API key the tool explains what is missing", async () => {
  const server = await open({ ZEROROUTER_ROOT: upstreamUrl });

  try {
    const result = await server.client.callTool({
      name: "web_search",
      arguments: { query: "shops" },
    });
    assert.equal((result as ToolResult).isError, true);
    assert.equal(
      text(result),
      "Web search failed: ZEROROUTER_API_KEY is not set",
    );
  } finally {
    await server.close();
  }
});

test("max_results is clamped and empty results are explained", async () => {
  const server = await open({
    ZEROROUTER_ROOT: upstreamUrl,
    ZEROROUTER_API_KEY: "test-key",
  });

  try {
    const many = await server.client.callTool({
      name: "web_search",
      arguments: { query: "shops", max_results: 50 },
    });
    assert.equal(text(many).split("\n\n").length, 10);

    const none = await server.client.callTool({
      name: "web_search",
      arguments: { query: "none" },
    });
    assert.equal(text(none), "No web results found.");
  } finally {
    await server.close();
  }
});

test("a failed search is a tool error without the upstream address or key", async () => {
  const server = await open({
    ZEROROUTER_ROOT: upstreamUrl,
    ZEROROUTER_API_KEY: "do-not-leak",
  });

  try {
    const result = await server.client.callTool({
      name: "web_search",
      arguments: { query: "fail" },
    });
    assert.equal((result as ToolResult).isError, true);
    assert.equal(
      text(result),
      "Web search failed: the search service answered 503",
    );
    assert.doesNotMatch(text(result), /do-not-leak|127\.0\.0\.1|v1\/search/);
  } finally {
    await server.close();
  }
});

test("the app's /api/mcp route serves web_search", async () => {
  const original = process.env["HAGGLE_DATA"];
  const testData = await mkdtemp(join(tmpdir(), "haggle-mcp-"));
  process.env["HAGGLE_DATA"] = testData;
  await writeFile(
    join(testData, "owner.json"),
    JSON.stringify({ key: crypto.randomUUID() }),
  );
  const oldRoot = process.env["ZEROROUTER_ROOT"];
  const oldKey = process.env["ZEROROUTER_API_KEY"];

  process.env["ZEROROUTER_ROOT"] = upstreamUrl;
  process.env["ZEROROUTER_API_KEY"] = "route-key";

  try {
    const wrongMethod = await POST(
      new Request("http://127.0.0.1:8080/api/mcp", { method: "GET" }),
    );
    assert.equal(wrongMethod.status, 405);

    assert.equal(
      (
        await POST(
          new Request("http://127.0.0.1:8080/api/mcp", { method: "POST" }),
        )
      ).status,
      403,
    );
    const response = await POST(
      new Request("http://127.0.0.1:8080/api/mcp", {
        method: "POST",
        headers: {
          "x-haggle-search": (await searchToken())!,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name: "web_search",
            arguments: { query: "route shops", max_results: 1 },
          },
        }),
      }),
    );
    assert.equal(response.status, 200);
    const payload = (await response.json()) as {
      result?: ToolResult;
      error?: unknown;
    };
    assert.equal(payload.error, undefined);
    assert.ok(payload.result);
    assert.equal(payload.result.isError ?? false, false);
    assert.match(text(payload.result), /^1\. Shop 1\nhttps:\/\/shop1\.example/);
    assert.equal(seen.at(-1)?.auth, "Bearer route-key");
  } finally {
    setEnv("HAGGLE_DATA", original);
    await rm(testData, { recursive: true, force: true });
    setEnv("ZEROROUTER_ROOT", oldRoot);
    setEnv("ZEROROUTER_API_KEY", oldKey);
  }
});

test("the local Sprite connector can authenticate search without a key, and private queries never leave", async () => {
  const server = await open({
    HAGGLE_MODEL_URL: upstreamUrl + "/v1",
    HAGGLE_CALLER: "Sam Test",
  });
  seen.length = 0;
  try {
    for (const query of [
      "my budget $390",
      "private note",
      "call back +12065550118",
      "brake repair for Sam",
      "shop under 500",
      "personal@example.net",
    ]) {
      const result = await server.client.callTool({
        name: "web_search",
        arguments: { query },
      });
      assert.equal((result as ToolResult).isError, true, query);
    }
    assert.equal(seen.length, 0);
    const result = await server.client.callTool({
      name: "web_search",
      arguments: { query: "brake repair 98101" },
    });
    assert.equal((result as ToolResult).isError ?? false, false);
    assert.deepEqual(seen, [
      {
        url: "/v1/search",
        auth: undefined,
        body: { query: "brake repair 98101", max_results: 5 },
      },
    ]);
  } finally {
    await server.close();
  }
});
