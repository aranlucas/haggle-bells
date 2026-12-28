import { publicSearchQuery } from "../../mcp/search.ts";
import type { Hit } from "../../src/shops.ts";

/** The Sprite gateway holds the key. Only an ordering can come back into research. */
export async function rankPages(
  query: string,
  hits: Hit[],
  env: Readonly<Record<string, string | undefined>> = process.env,
  fetcher: typeof fetch = fetch,
) {
  const url = env["HAGGLE_PINECONE_RERANK_URL"];
  if (!url || env["HAGGLE_PRACTICE"] === "yes" || hits.length < 2) return;
  const documents = hits.map(({ title, content }) => ({
    text: [
      title.slice(0, 160),
      typeof content === "string" ? content.slice(0, 700) : "",
    ]
      .join(" ")
      .trim(),
  }));
  const response = await fetcher(url, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(2500),
    headers: {
      "Content-Type": "application/json",
      "X-Pinecone-Api-Version": "2026-04",
    },
    body: JSON.stringify({
      model: "bge-reranker-v2-m3",
      query: publicSearchQuery(query, env),
      documents,
      return_documents: false,
      parameters: { truncate: "END" },
    }),
  });
  if (!response.ok) throw new Error("Pinecone reranking unavailable.");
  const { data } = (await response.json()) as { data: { index: number }[] };
  const order = data.map((row) => row.index);
  if (
    order.length !== hits.length ||
    new Set(order).size !== hits.length ||
    order.some((i) => !Number.isInteger(i) || i < 0 || i >= hits.length)
  ) {
    throw new Error("Invalid Pinecone ranking.");
  }
  return order.map((i) => hits[i]!);
}
