import { strict as assert } from "node:assert";
import { test } from "node:test";
import { estimates, requestStatus } from "../agent/lib/radio.ts";
import { Haggle } from "../src/engine.ts";
import { coordinate, SAMPLE, scopeFor, searchBrief } from "../src/intake.ts";
import {
  PRACTICE_CALLBACK,
  practiceResearch,
  PracticeCaller,
} from "../src/practice.ts";
import { emptyView, viewOf } from "../src/view.ts";

test("the radio distinguishes oil choices from required details and drops answered questions", () => {
  const status = (text: string) =>
    requestStatus({
      ...emptyView({ live: false, linked: false }),
      work: {
        id: "oil",
        revision: "one",
        phase: "details",
        draft: coordinate({ text }),
      },
    });
  const plain = status("Get an oil change.");
  assert.ok("needed" in plain);
  assert.deepEqual(plain.needed, ["town or ZIP"]);
  assert.deepEqual(plain.optional, [
    "year, make and model",
    "oil preference",
    "whether to include a new oil filter",
  ]);
  const full = status(
    "Full synthetic oil change with a new filter for a 2020 Forester.",
  );
  assert.ok("needed" in full && !("optional" in full));
  assert.doesNotMatch(
    JSON.stringify([plain, full]),
    /brake|pads?|rotors?|drums?|axle/i,
  );
});

test("the radio explains an uncertain rotor request and distinguishes web research from phone quotes", () => {
  const first = coordinate({ text: SAMPLE });
  const work = {
    id: "quote",
    revision: "one",
    phase: "details" as const,
    draft: first,
  };
  const base = {
    ...emptyView({ live: false, linked: true }),
    offline: false,
    work,
  };
  const initial = JSON.stringify(requestStatus(base));
  assert.match(initial, /2020 Subaru Forester/);
  assert.match(initial, /inspection fee/);
  assert.match(initial, /town or ZIP/);
  const draft = coordinate(
    { text: "98115, installed, we don't know if we need rotor" },
    first,
  );
  const sample = practiceResearch(searchBrief(draft));
  const next = JSON.stringify(
    requestStatus({
      ...base,
      work: { ...work, draft, result: sample, phase: "shortlist" },
    }),
  );
  assert.match(next, /both rear rotors if needed/);
  assert.match(next, /rotor inspection and any fee/);
  assert.match(next, /calling is disabled/i);
  assert.doesNotMatch(next, /55501|approval|seal|practice-/);
});

test("the radio can explain a change in ranking without turning estimates into offers", async () => {
  const draft = coordinate(
    { text: "Seattle, installed, unsure about rotors." },
    coordinate({ text: SAMPLE }),
  );
  const shops = practiceResearch(searchBrief(draft)).shops;
  const job = {
    ...scopeFor(draft),
    id: "practice-what-if",
    caller: "Sam",
    callback: PRACTICE_CALLBACK,
  };
  const crew = new Haggle(Haggle.create(job, shops), new PracticeCaller(0));
  await crew.collect([...crew.state.plans]);
  const plan = crew.state.plans.find(
    (plan) => plan.leverage?.cents === 31_500,
  )!;
  await crew.approve(plan.id, plan);
  const view = viewOf(crew, { live: false, linked: true });
  assert.equal(view.comparison?.best, "sample0");
  const scenario = estimates(view);
  assert.equal(scenario.length, 1);
  const rows = scenario[0]!.calculations;
  assert.deepEqual(
    rows.map((r) => [r.shop, r.common_total, r.add, r.calculated_estimate]),
    [
      ["Brake Dancers", "$305", "$160", "$465"],
      ["Sleigh Stoppers", "$315", "$140", "$455"],
    ],
  );
  for (const row of rows)
    assert.ok(row.evidence_for_addition.includes(row.add));
  assert.doesNotMatch(JSON.stringify(crew.state.plans), /\$(455|465)\b/);
  assert.equal(crew.state.choice, undefined);
});
