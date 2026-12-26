import { createOpenAICompatible } from "@ai-sdk/openai-compatible";

/**
 * Every outside service, in one file. Tests replace it with stand-ins, so none can reach a real
 * model or phone line.
 */
const zerorouter = createOpenAICompatible({
  name: "zerorouter",
  // On the Sprite this can point at a connector, which adds the key without the Sprite seeing it.
  baseURL: process.env["HAGGLE_MODEL_URL"] ?? "https://zerorouter.fly.dev/v1",
  ...(process.env["ZEROROUTER_API_KEY"] ? { apiKey: process.env["ZEROROUTER_API_KEY"] } : {}),
  includeUsage: true,
});

export const model = zerorouter("auto");

/** Reaches the owner's call agent and its sign-in service. */
export const callAgentFetch: typeof fetch = (input, init) => fetch(input, init);
