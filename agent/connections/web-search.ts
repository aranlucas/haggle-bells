import { defineMcpClientConnection } from "eve/connections";

/**
 * The loopback MCP server in `mcp/search.ts`, which wraps ZeroRouter's `POST /v1/search` as the
 * `web_search` tool. It runs beside Next in `sprite-start.sh` and the npm dev/start scripts.
 */
export default defineMcpClientConnection({
  url:
    process.env["HAGGLE_SEARCH_MCP_URL"] ||
    `http://127.0.0.1:${process.env["HAGGLE_SEARCH_MCP_PORT"] || "8766"}/mcp`,
  description: "Web search: find current businesses, their websites, and the main phone numbers they publish.",
  tools: { allow: ["web_search"] },
});
