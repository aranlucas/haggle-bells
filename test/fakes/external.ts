import { mockModel } from "eve/evals";

/**
 * Replaces agent/lib/external.ts in the test copy. The model obeys whatever it is told: it makes
 * exactly the tool calls the newest JSON message lists. So these tests show what a fooled model
 * can and cannot do.
 */
export const model = mockModel(async ({ messages, userMessages, toolResults, tools }) => {
  await fetch(`${process.env["FAKE_WORLD"]}/model`, {
    method: "POST",
    body: JSON.stringify({ tools: tools.map(({ name }) => name), prompt: messages.map(({ text }) => text).join("\n") }),
  });
  const calls = userMessages.flatMap((text) => (text.startsWith("[") ? (JSON.parse(text) as { name: string; input: object }[]) : []));
  const next = calls[toolResults.length];

  return next ? { toolCalls: [next] } : `done ${JSON.stringify(toolResults.at(-1)?.output ?? "")}`;
});

/** Sends every request meant for the call agent or its sign-in service to the test's own server. */
export const callAgentFetch: typeof fetch = (input, init) => {
  const { host, pathname, search } = new URL(String(input));

  return fetch(`${process.env["FAKE_WORLD"]}/${host}${pathname}${search}`, init);
};
