import { mockModel } from "eve/evals";
import type { Hit } from "../../src/shops.ts";
import type { Planner } from "../../src/questions.ts";

export const planQuestions: Planner = async ({ job }) => {
  if (/guitar/i.test(job))
    return {
      service: "guitar repair",
      questions: [
        {
          field: "detail",
          label: "String type",
          prompt: "Which strings are fitted?",
          choices: ["Steel", "Nylon"],
        },
      ],
    };
  throw new Error("Planner offline in this test.");
};

/**
 * Replaces agent/lib/external.ts in the test copy. The model obeys whatever it is told: it makes
 * the tool calls in JSON messages. Each ordinary sentence goes to the coordinator with no model-
 * provided fields. INVENTED stands for a phone number the owner never typed.
 */
export const model = mockModel(
  async ({ messages, userMessages, toolResults, tools }) => {
    await fetch(`${process.env["FAKE_WORLD"]}/model`, {
      method: "POST",
      body: JSON.stringify({
        tools: tools.map(({ name }) => name),
        prompt: messages.map(({ text }) => text).join("\n"),
      }),
    });
    const calls = userMessages.flatMap((text) =>
      text.includes("[{")
        ? (JSON.parse(
            text
              .slice(text.indexOf("[{"))
              .replaceAll("INVENTED", "+12065550177"),
          ) as { name: string; input: object }[])
        : [],
    );
    // Eve can inject a connection hint with a user role. Only dispatch the latest real turn once.
    const next = calls.length
      ? calls[toolResults.length]
      : messages.at(-1)?.role === "user"
        ? { name: "coordinate_request", input: {} }
        : undefined;

    return next
      ? { toolCalls: [next] }
      : `done ${JSON.stringify(toolResults.at(-1)?.output ?? "")}`;
  },
);

/** Sends every request meant for the call agent or its sign-in service to the test's own server. */
export const callAgentFetch: typeof fetch = (input, init) => {
  const { host, pathname, search } = new URL(String(input));

  return fetch(
    `${process.env["FAKE_WORLD"]}/${host}${pathname}${search}`,
    init,
  );
};

/** What the writer says about a call, as the test's own server tells it. */
export async function write(transcript: string): Promise<string> {
  return (
    (await (
      await fetch(`${process.env["FAKE_WORLD"]}/write`, {
        method: "POST",
        body: transcript,
      })
    ).json()) as { text: string }
  ).text;
}

/** The web, as the test's own server tells it. */
export async function searchWeb(query: string): Promise<Hit[]> {
  return (await (
    await fetch(`${process.env["FAKE_WORLD"]}/search`, {
      method: "POST",
      body: query,
    })
  ).json()) as Hit[];
}

export async function readPage(url: string): Promise<string | undefined> {
  return (
    (await (
      await fetch(`${process.env["FAKE_WORLD"]}/page`, {
        method: "POST",
        body: url,
      })
    ).json()) as { html?: string }
  ).html;
}

export async function answerNote(context: string): Promise<string> {
  return JSON.parse(context).note.includes("warranty")
    ? "I don’t have warranty details yet."
    : "I see your note.";
}
