import assert from "node:assert/strict";
import { test } from "node:test";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { shopResponses } from "../agent/lib/simulation.ts";
import { Haggle } from "../src/engine.ts";
import {
  practiceBusinesses,
  practiceJob,
  PracticeCaller,
} from "../src/practice.ts";

const terms = {
  greeting: "Let me check the pad prices for that Forester.",
  callback: "Let me see what flexibility we have on labor.",
  base: 410,
  fees: 35,
  bestTotal: 405,
  extras: [150, 170, 260, 0],
};
function provider(reply: unknown, requests: string[]) {
  return createOpenAICompatible({
    name: "test",
    baseURL: "https://model.invalid/v1",
    supportsStructuredOutputs: true,
    fetch: async (_, init) => {
      requests.push(String(init?.body));
      return Response.json({
        id: "mock",
        created: 1,
        model: "test",
        object: "chat.completion",
        choices: [
          {
            index: 0,
            finish_reason: "stop",
            message: { role: "assistant", content: JSON.stringify(reply) },
          },
        ],
      });
    },
  })("test");
}
const start = () => Haggle.create(practiceJob, [practiceBusinesses[0]!]);

test("AI shop terms survive a restart and drive a separately approved callback", async () => {
  const requests: string[] = [];
  const model = provider(terms, requests);
  const state = start();
  const round = new Haggle(
    state,
    new PracticeCaller(0, shopResponses(state, model)),
  );
  assert.equal(requests.length, 0);
  const plan = state.plans[0]!;
  await round.approve(plan.id, plan);
  assert.equal(state.quotes[0]?.total, 44500);
  assert.ok(state.records[0]?.lines.some((l) => l.text === terms.greeting));
  assert.deepEqual(state.records[0]?.slips, []);
  assert.doesNotMatch(requests[0]!, /70000|Sam Rivera|1206555|Brake Dancers/);
  const restored = JSON.parse(JSON.stringify(state));
  const again = new Haggle(
    restored,
    new PracticeCaller(0, shopResponses(restored, model)),
  );
  const next = again.state.plans.find((p) => p.kind === "bargain")!;
  await again.approve(next.id, next);
  assert.equal(again.state.quotes.at(-1)?.total, 40500);
  assert.ok(
    again.state.records[1]?.lines.some((l) => l.text === terms.callback),
  );
  assert.equal(requests.length, 1);
});

test("inconsistent model prices fail without a quote and cancellation stops generation", async () => {
  const requests: string[] = [];
  const state = start();
  const model = provider({ ...terms, bestTotal: 999 }, requests);
  const caller = new PracticeCaller(0, shopResponses(state, model));
  const plan = state.plans[0]!;
  await assert.rejects(
    caller.call(
      plan,
      state.businesses[0]!,
      () => {},
      state.job,
      AbortSignal.abort(),
    ),
    { name: "AbortError" },
  );
  assert.equal(requests.length, 0);
  const round = new Haggle(state, caller);
  await round.approve(plan.id, plan);
  assert.equal(state.quotes.length, 0);
  assert.equal(plan.state, "failed");
  assert.match(plan.note!, /Retry the simulation/);
  assert.equal(requests.length, 1);
  assert.equal(state.scenarios?.[plan.businessId], undefined);
});
