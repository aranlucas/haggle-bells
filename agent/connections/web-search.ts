import { searchToken } from "../../mcp/local.ts";
import { defineMcpClientConnection } from "eve/connections";

function searchMcpUrl(): string {
  const override = process.env["HAGGLE_SEARCH_MCP_URL"];

  if (override) {
    return override;
  }

  const port =
    process.env["PORT"] ||
    (process.env["NODE_ENV"] === "production" ? "8080" : "3000");

  return `http://127.0.0.1:${port}/api/mcp`;
}

/**
 * The app's own `/api/mcp` route (`mcp/search.ts`), which wraps ZeroRouter's `POST /v1/search`
 * as the `web_search` tool.
 */
export default defineMcpClientConnection({
  url: searchMcpUrl(),
  ...(process.env["HAGGLE_SEARCH_MCP_URL"]
    ? {}
    : {
        headers: async () => ({
          "x-haggle-search": (await searchToken()) ?? "",
        }),
      }),
  description:
    "Web search: find current businesses, their websites, and the main phone numbers they publish.",
  tools: { allow: ["web_search"] },
});
