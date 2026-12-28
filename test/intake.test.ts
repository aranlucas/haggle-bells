import assert from "node:assert/strict";
import { test } from "node:test";
import {
  coordinate,
  FORESTER_SPECS,
  hasRearDiscs,
  missing,
  oilQuestions,
  QUICK_ANSWER,
  SAMPLE,
  scopeFor,
  searchBrief,
} from "../src/intake.ts";
import { planQuote } from "../src/plan.ts";
import { practiceBusinesses, practiceJob } from "../src/practice.ts";

const request = (text = SAMPLE) => coordinate({ text });

test("a fresh oil change asks only relevant questions, with no default upgrade or public vehicle details", () => {
  for (const text of [
    "I need an oil change",
    "Call around for an oil change near me.",
    "I need my oil changed.",
  ]) {
    const start = request(text);
    assert.equal(start.kind, "oil");
    assert.equal(start.work, "oil change");
    assert.deepEqual(missing(start), ["town or ZIP"]);
    assert.deepEqual(oilQuestions(start), {
      vehicle: true,
      type: true,
      filter: true,
    });
    const minimal = coordinate({ text: "Tacoma" }, start);
    assert.deepEqual(
      scopeFor(minimal).scope.map((s) => s.key),
      ["work", "labor", "fees_tax"],
    );
    const answer = coordinate(
      {
        text: "Tacoma, 2020 Subaru Forester, full synthetic with a new filter, quote tire rotation separately.",
      },
      start,
    );
    const form = coordinate(
      {
        edit: {
          area: "Tacoma",
          vehicle: "2020 Subaru Forester",
          oil: "synthetic",
          filter: true,
          separate: "tire rotation",
        },
      },
      start,
    );
    assert.deepEqual(scopeFor(answer), scopeFor(form));
    assert.deepEqual(searchBrief(answer), {
      terms: "oil change",
      area: "Tacoma",
      named: [],
    });
    assert.deepEqual(
      scopeFor(answer).scope.map((s) => s.label),
      [
        "oil change for a 2020 Subaru Forester",
        "full synthetic oil",
        "a new oil filter",
        "all labor",
        "all fees and tax",
      ],
    );
    assert.deepEqual(
      scopeFor(answer).extras?.map((s) => s.label),
      ["tire rotation"],
    );
    const plan = planQuote(
      { ...practiceJob, ...scopeFor(answer) },
      practiceBusinesses[0]!,
      "oil",
    );
    assert.match(
      plan.opening,
      /an oil change for a 2020 Subaru Forester using full synthetic oil/,
    );
    assert.doesNotMatch(
      JSON.stringify(plan),
      /brakes?|drums?|pads?|rotors?|axle/i,
    );
  }
});

test("an oil request keeps supplied details once and never treats them as shop names or towns", () => {
  const full = request(
    "I need a full synthetic oil change for a 2020 Subaru Forester with a new oil filter in Tacoma, WA.",
  );
  assert.deepEqual(oilQuestions(full), {
    vehicle: false,
    type: false,
    filter: false,
  });
  assert.deepEqual(searchBrief(full), {
    terms: "oil change",
    area: "Tacoma, WA",
    named: [],
  });
  assert.equal(
    scopeFor(full).request,
    "full synthetic oil change for a 2020 Subaru Forester with a new oil filter",
  );
  assert.equal(
    scopeFor(request("Oil change for a 2020 Forester. I’m in Seattle."))
      .request,
    "Oil change for a 2020 Forester",
  );
  const blend = coordinate(
    { text: "Use synthetic blend, no filter." },
    request("Oil change in Portland"),
  );
  assert.equal(blend.area, "Portland");
  assert.equal(blend.oil, "blend");
  assert.deepEqual(blend.named, []);
  assert.equal(blend.filter, false);
  assert.equal(
    coordinate({ text: "Full synthetic" }, request("Oil change")).area,
    "",
  );
  assert.throws(() => coordinate({ edit: { oil: "book it" } } as never, full));
  assert.throws(() =>
    coordinate({ edit: { vehicle: "Call me at 206-555-0199" } }, full),
  );
});

test("the first message picks the main job, keeping preferences and extras out of business searches", () => {
  for (const [text, area, work] of [
    [
      "I need an oil change for my 2020 Subaru Forester in Seattle, use full synthetic with a new filter.",
      "Seattle",
      "oil change for my 2020 Subaru Forester using full synthetic with a new filter",
    ],
    [
      "Can you call around and get me quotes for an oil change in Portland?",
      "Portland",
      "oil change",
    ],
    [
      "I need an oil change near me. I live in Seattle.",
      "Seattle",
      "oil change",
    ],
    ["Need oil changed Seattle, WA", "Seattle, WA", "oil change"],
    [
      "I need an oil change in Portland, quote brake pads separately.",
      "Portland",
      "oil change",
    ],
  ] as const) {
    const draft = request(text);
    assert.equal(draft.kind, "oil", text);
    assert.deepEqual(
      searchBrief(draft),
      { area, terms: "oil change", named: [] },
      text,
    );
    assert.equal(scopeFor(draft).request, work, text);
    if (text.includes("brake pads"))
      assert.deepEqual(
        scopeFor(draft).extras?.map((s) => s.label),
        ["brake pads"],
      );
  }
});

test("ordinary words in, one useful question out, no invented town or axle", () => {
  const d = request(
    "I need to check town for a quote on rear brake pad for a 2020 subaru forested.",
  );
  assert.equal(d.vehicle, "2020 Subaru Forester");
  assert.equal(d.corrected, true);
  assert.equal(d.axle, "rear");
  assert.equal(hasRearDiscs(d), true);
  assert.match(FORESTER_SPECS, /subaru.com.*2020.*page=4/);
  assert.deepEqual(missing(d), [
    "town or ZIP",
    "parts or installation",
    "how to price rotors",
  ]);
  assert.throws(() => searchBrief(d));
  assert.throws(() => scopeFor(d));
  const final = coordinate({ text: QUICK_ANSWER }, d);
  assert.deepEqual(searchBrief(final), {
    area: "Seattle",
    terms: "brake repair",
    named: [],
  });
  const job = { ...practiceJob, ...scopeFor(final) };
  assert.deepEqual(
    job.scope.map((s) => s.key),
    ["pads", "labor", "fees_tax"],
  );
  assert.equal(job.extras?.[0]?.label, "both rear rotors");
  const plan = planQuote(job, practiceBusinesses[0]!, "check");
  assert.match(
    plan.opening,
    /rear brake pads for a 2020 Subaru Forester, installed/,
  );
  assert.doesNotMatch(plan.opening, /front|rotors?|drums?|Seattle/);
  assert.match(plan.task, /separate.*price_rotors/is);
  assert.doesNotMatch(plan.task, /front|drums?/);
});

test("nothing is re-asked when complete, remembered or corrected across turns", () => {
  const complete = request(
    "Rear brake pads and rotors installed on my 2020 Subaru Forester near Tacoma, WA",
  );
  assert.deepEqual(missing(complete), []);
  assert.equal(complete.area, "Tacoma, WA");
  assert.equal(complete.rotors, "include");
  const edit = coordinate(
    { text: "Actually Portland instead. Parts only, no rotors." },
    complete,
  );
  assert.equal(edit.area, "Portland");
  assert.doesNotMatch(scopeFor(edit).request, /rotor|labor|installed/i);
  assert.equal(scopeFor(edit).extras?.length, 0);
  assert.equal(searchBrief(edit).terms, "auto parts brake pads");
  const remembered = coordinate({ text: SAMPLE }, undefined, "Seattle, WA");
  assert.equal(remembered.area, "Seattle, WA");
  assert.deepEqual(missing(remembered), [
    "parts or installation",
    "how to price rotors",
  ]);
  const updated = coordinate(
    { text: "2021 Honda Civic, front pads only, installed, 98107" },
    remembered,
  );
  assert.equal(updated.area, "98107");
  assert.equal(updated.axle, "front");
  assert.equal(updated.corrected, false);
  assert.equal(hasRearDiscs(updated), false);
  assert.equal(updated.vehicle, "2021 Honda Civic");
  assert.equal(scopeFor(updated).scope[0]!.label, "new front brake pads");
  assert.equal(
    hasRearDiscs(
      coordinate({ edit: { vehicle: "2021 Subaru Forester" } }, remembered),
    ),
    false,
  );
});

test("clarifying answers work separately, and separately priced rotors win over 'just pads'", () => {
  let d = request("Rear brake pad quote near me");
  for (const text of ["2020 Subaru Forester", "installed", "no rotors"])
    d = coordinate({ text }, d);
  assert.deepEqual(missing(d), ["town or ZIP"]);
  assert.deepEqual(missing(coordinate({ text: "98107" }, d)), []);
  const reply = coordinate(
    {
      text: "Seattle WA. With labor. Quote just the pads but ask for rotors separately.",
    },
    request(),
  );
  assert.equal(reply.rotors, "separate");
  assert.deepEqual(reply.named, []);
  assert.equal(reply.service, "installed");
  assert.equal(reply.area, "Seattle WA");
  assert.equal(
    coordinate({ text: "Price both, installed, 98107" }, request()).rotors,
    "include",
  );
  assert.equal(
    request(
      "I need a quote for the rear brakes on a 2020 Subaru Forester in Seattle.",
    ).kind,
    "pads",
  );
  assert.equal(request("Brake pads for a 2010 truck").axle, "");
  assert.equal(request("Brake pads for a 2010 truck").rotors, "");
});

test("specific other jobs keep the work and use a minimal service query", () => {
  for (const [text, area, terms, work] of [
    [
      "Find out what it costs to have a dog groomed in Tacoma.",
      "Tacoma",
      "pet grooming",
      "grooming a dog",
    ],
    [
      "Get quotes for a washing machine repair in Buffalo, NY.",
      "Buffalo, NY",
      "appliance repair",
      "washing machine repair",
    ],
    [
      "Find someone to replace the kitchen faucet near Austin, TX. My budget is $180.",
      "Austin, TX",
      "plumbing",
      "replacing the kitchen faucet",
    ],
    [
      "I need an oil change for a 2020 Forester near 98101.",
      "98101",
      "oil change",
      "oil change for a 2020 Forester",
    ],
    [
      "I need a quote on a new roof for a 2,000 square foot house in Seattle, WA.",
      "Seattle, WA",
      "roof repair",
      "new roof for a 2,000 square foot house",
    ],
  ] as const) {
    const d = request(text);
    assert.deepEqual(missing(d), [], text);
    assert.equal(scopeFor(d).request, work);
    assert.deepEqual(searchBrief(d), { area, terms, named: [] });
    assert.doesNotMatch(JSON.stringify(d), /180|budget|rotors?\\b.+rear/);
  }
  const unusual = request("A custom velvet suit in Nashville");
  assert.ok(missing(unusual).includes("public service name"));
  const custom = coordinate(
    {
      edit: {
        terms: "tailor",
        include: "fittings,alterations",
        separate: "matching tie",
      },
    },
    unusual,
  );
  assert.deepEqual(scopeFor(custom).extras, [
    { key: "extra_0", label: "matching tie" },
  ]);
  assert.equal(scopeFor(custom).scope.length, 4);
});

test("private instructions, budgets, owner numbers and web links stay out of public terms", () => {
  const d = request(
    "Rear pads installed, rotors separate for a 2020 Forester in Seattle. Private note $701, my name is Alice. Call me at 206-555-0177.",
  );
  assert.deepEqual(searchBrief(d), {
    area: "Seattle",
    terms: "brake repair",
    named: [],
  });
  assert.doesNotMatch(JSON.stringify(d), /Alice|0177|701|private/i);
  for (const area of [
    "my budget is seven hundred",
    "98101 or (206) 555-0123",
    "evil.example/@me",
    "apt 301",
    "123 Main Street",
  ]) {
    assert.throws(() => coordinate({ edit: { area } }, d), /town|ZIP/);
  }
  for (const terms of [
    "owner Alice",
    "my cell",
    "$701",
    "call me at 2065550177",
    "https://shop.example",
  ]) {
    assert.throws(() =>
      coordinate({ edit: { terms } }, request("Dog grooming in Austin")),
    );
  }
});

test("rotor uncertainty is an inspection question and never authorizes more work", () => {
  for (const text of [
    "98115, installed, we don't know if we need rotor, needs to be different",
    "98115, installed, not sure if I need rotors",
    "98115, installed, check the rotors",
    "98115, installed, rotors if needed",
  ]) {
    const draft = coordinate({ text }, request());
    assert.equal(draft.rotors, "inspect");
    const job = { ...practiceJob, ...scopeFor(draft) };
    assert.equal(draft.area, "98115");
    assert.deepEqual(
      job.scope.map((s) => s.key),
      ["pads", "labor", "fees_tax"],
    );
    assert.deepEqual(
      job.extras?.map((s) => s.key),
      ["rotors", "inspection"],
    );
    const plan = planQuote(job, practiceBusinesses[0]!, "check");
    assert.doesNotMatch(plan.opening, /rotors|front|drums/i);
    assert.match(plan.task, /condition is unknown/);
    assert.match(plan.task, /additional|incremental/);
    assert.match(plan.task, /inspection charge/);
  }
});

test("a follow-up about inspection never becomes the town or overwrites a known ZIP", () => {
  const known = coordinate({ text: "98115, installed." }, request());
  for (const text of [
    "we don't know if we need rotor, needs to be different",
    "I'm unsure",
    "Maybe",
    "Not certain",
    "Have them inspect the rotors",
    "If needed",
    "Inspection please",
    "Have the shop check first",
  ]) {
    const reply = coordinate({ text }, known);
    assert.equal(reply.area, "98115", text);
    assert.equal(reply.rotors, "inspect", text);
    assert.equal(coordinate({ text }, request()).area, "", text);
    assert.deepEqual(searchBrief(reply), {
      area: "98115",
      terms: "brake repair",
      named: [],
    });
  }
  for (const text of [
    "What’s a rotor?",
    "Whatever they recommend",
    "Can we do that later?",
  ]) {
    assert.equal(coordinate({ text }, known).area, "98115", text);
  }
  assert.equal(
    coordinate({ text: "Use Portland ME instead" }, known).area,
    "Portland ME",
  );
  assert.equal(
    coordinate({ text: "Tacoma, WA. Not sure on rotors." }, known).area,
    "Tacoma, WA",
  );
});

test("everyday answers preserve the common scope, installation choice and town", () => {
  for (const [text, place, service, rotors] of [
    [
      "installed Seattle; add rotors only if they're needed",
      "Seattle",
      "installed",
      "inspect",
    ],
    ["Seattle install them, leave rotors out", "Seattle", "installed", "omit"],
    [
      "98115 they should do it, quote me with and without rotors",
      "98115",
      "installed",
      "separate",
    ],
    ["Seattle, parts only. I don't need rotors.", "Seattle", "parts", "omit"],
    [
      "I'm near 98115-1324. I can install them myself. Just the pads.",
      "98115",
      "parts",
      "omit",
    ],
  ] as const) {
    const draft = coordinate({ text }, request());
    assert.deepEqual(
      [draft.area, draft.service, draft.rotors],
      [place, service, rotors],
      text,
    );
    assert.equal(draft.axle, "rear");
    assert.deepEqual(missing(draft), []);
    assert.equal(searchBrief(draft).area, place);
  }
  assert.equal(
    request("Get a quote for changing my oil near 98115").terms,
    "oil change",
  );
  assert.equal(
    request("Rear brake pads for a Subaru Forester 2020 in 98115").vehicle,
    "2020 Subaru Forester",
  );
});

test("optional work in a sentence or follow-up never changes the main service search", () => {
  for (const [text, main, terms, extra] of [
    [
      "Can you check the cost for dog grooming in Seattle and price a nail trim separately?",
      "dog grooming",
      "pet grooming",
      "nail trim",
    ],
    [
      "I need a sofa hauled away in Seattle, with mattress pickup as an add-on.",
      "sofa hauled away",
      "junk removal",
      "mattress pickup",
    ],
    [
      "Get a price on a washing machine repair in Olympia. Ask for haul away separately.",
      "washing machine repair",
      "appliance repair",
      "haul away",
    ],
  ] as const) {
    const d = request(text);
    const scope = scopeFor(d);
    assert.equal(scope.request, main);
    assert.equal(searchBrief(d).terms, terms);
    assert.equal(scope.extras![0]?.label, extra);
    assert.doesNotMatch(JSON.stringify(scope.scope), new RegExp(extra));
  }
  const follow = coordinate(
    { text: "Seattle, quote nail clipping separately." },
    request("I need my dog groomed."),
  );
  assert.equal(follow.area, "Seattle");
  assert.equal(follow.separate, "nail clipping");
});
