import { searchToken } from "../../../mcp/local.ts";
import { same } from "../../../src/signin.ts";
import { createSearchMcpServer } from "../../../mcp/search.ts";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function jsonRpcError(
  status: number,
  code: number,
  message: string,
  headers: Record<string, string> = {},
): Response {
  return Response.json(
    { jsonrpc: "2.0", error: { code, message }, id: null },
    { status, headers },
  );
}

async function handle(request: Request): Promise<Response> {
  if (request.method !== "POST") {
    return jsonRpcError(405, -32000, "Method not allowed.", { allow: "POST" });
  }

  const local = request.headers.get("x-haggle-search");
  const expected = local ? await searchToken() : undefined;
  if (
    !expected ||
    !local ||
    !same(expected, local) ||
    process.env["HAGGLE_PRACTICE"] === "yes"
  ) {
    return jsonRpcError(403, -32000, "Use the signed-in workshop to search.");
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return jsonRpcError(400, -32700, "Invalid JSON body.");
  }

  const server = createSearchMcpServer(process.env);
  // Stateless Streamable HTTP: no session id, and the response is complete JSON, not an SSE stream.
  const transport = new WebStandardStreamableHTTPServerTransport({
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    return await transport.handleRequest(request, { parsedBody: body });
  } catch (error) {
    console.error(
      "MCP request failed:",
      error instanceof Error ? error.message : error,
    );

    return jsonRpcError(500, -32603, "Internal server error.");
  }
}

export { handle as DELETE, handle as GET, handle as POST };
