import assert from "node:assert/strict";
import { test } from "node:test";
import { Haggle } from "../src/engine.ts";
import { amountsIn, firmAmount } from "../src/money.ts";
import { findLeverage, planBargain } from "../src/plan.ts";
import { comparable, readQuote } from "../src/quote.ts";
import type { Business, Job, Line } from "../src/types.ts";

const job: Job = {
  id: "rear",
  title: "Rear pads",
  request: "rear brake pads installed on a 2020 Subaru Forester",
  caller: "Robin",
  callback: "+12065550100",
  scope: [
    { key: "pads", label: "rear pads" },
    { key: "labor", label: "installation labor" },
    { key: "tax", label: "all taxes and fees" },
  ],
  extras: [{ key: "rotors", label: "rear rotor replacement" }],
};
const shop: Business = {
  id: "shop",
  name: "The Workshop",
  phone: "+12065550111",
  line: "business_main",
};
const rival = {
  ...shop,
  id: "rival",
  name: "The Garage",
  phone: "+12065550122",
};
const yes = {
  includes_pads: "yes",
  includes_labor: "yes",
  includes_tax: "yes",
};
const now = new Date("2026-12-27T18:00:00Z");
const say = (text: string): Line => ({ speaker: "business", text });
const ask = (text: string): Line => ({ speaker: "agent", text });
function heard(
  lines: Line[],
  findings: Record<string, string> = {},
  work = job,
) {
  return readQuote(
    work,
    shop,
    {
      callId: "first",
      reached: true,
      findings: { ...yes, total_price: "$250", ...findings },
      lines,
    },
    now,
  );
}
const other = readQuote(
  job,
  rival,
  {
    callId: "other",
    reached: true,
    findings: { ...yes, total_price: "$315" },
    lines: [say("$315 all in.")],
  },
  now,
);

test("a required oil filter, grade or labor left out of the price keeps it out of the comparison", () => {
  const work = {
    ...job,
    request: "oil change",
    title: "Oil change",
    extras: [],
    scope: [
      { key: "filter", label: "a new oil filter" },
      { key: "oil", label: "full synthetic oil" },
      { key: "labor", label: "all labor" },
      { key: "tax", label: "all fees and taxes" },
    ],
  };
  const price = (answer: string) =>
    heard(
      [say("The total is $75."), say(answer)],
      { total_price: "$75", includes_filter: "yes", includes_oil: "yes" },
      work,
    );
  for (const answer of [
    "The oil filter is extra.",
    "The filter costs extra.",
    "That doesn’t include a new oil filter.",
    "Full synthetic oil is separate.",
    "Labor is not included.",
  ]) {
    const quote = price(answer);
    assert.equal(comparable(quote, now), false, answer);
    assert.ok(
      quote.problems.some((p) => p.code === "left_out"),
      answer,
    );
  }
  assert.ok(
    comparable(
      price("All of that is included. The cabin air filter is extra."),
      now,
    ),
  );
});

test("a note cannot turn a range, estimate, or caller's words into a firm quote", () => {
  for (const lines of [
    [say("It'll be around $250, maybe more.")],
    [say("Between $250 and $360.")],
    [say("We charge $250–350 depending on the job.")],
    [say("Two hundred fifty dollars or more.")],
    [say("I can't do $250.")],
    [say("$250 and change.")],
    [say("Did somebody quote $250?")],
    [say("It won't be $250. It's $325.")],
    [ask("Can you do $250?"), say("Let me check.")],
  ]) {
    const quote = heard(lines);
    assert.equal(quote.total, undefined, JSON.stringify(lines));
    assert.equal(quote.proof, undefined);
    assert.equal(quote.problems[0]?.code, "not_heard");
    assert.equal(findLeverage(other, [quote], now), undefined);
    assert.doesNotMatch(
      planBargain(job, shop, quote, [], "retry", now).opening,
      /\$250/,
    );
  }
  const year = heard([ask("Which year?"), say("2020")], {
    total_price: "$2,020",
  });
  assert.equal(year.total, undefined);
});

test("a component price cannot win against an installed price", () => {
  for (const text of [
    "Just parts, $250.",
    "$250 for the rotors alone.",
    "$250 plus tax.",
    "The parts are $250.",
    "It’s $250 for parts.",
    "$250 before shop fees.",
    "$250 before taxes.",
    "Labor is $250.",
    "$250 for labor.",
    "That's $250 a month.",
    "$250 per axle.",
    "It's $250 all in. Fees and taxes are extra.",
    "That's $250 in total. Parts aren't included.",
    "Pads $250 before tax, that will be $280 out the door.",
    "Labor only is $250.",
    "Our deposit is $250.",
    "$250 per wheel.",
    "It's $250, excluding labor.",
    "$250 total plus shop fees.",
    "The price is $250. Tax is extra.",
    "My price is $250 total, no labor included.",
    "The total is $250, plus sales tax.",
    "The pads are $315 installed. Rotors would be $250.",
    "The total is $250, maybe $325 depending on the car.",
    "The total is $315. Rotors are an additional $250.",
    "It's $315 out the door. Parts and labor are $250.",
    "It's $315 out the door. $250 of that is labor.",
    "$250 for labor, with parts billed separately.",
  ]) {
    assert.equal(comparable(heard([say(text)]), now), false, text);
  }
  const optional = heard(
    [ask("And the separate price for rotors?"), say("$250.")],
    { price_rotors: "$250" },
  );
  assert.equal(optional.total, undefined);
  assert.equal(optional.extras["rear rotor replacement"], "$250");
});

test("a later qualification overrides optimistic notes even when the shop never repeats its price", () => {
  for (const after of [
    "It doesn’t include sales tax.",
    "That excludes tax and supplies.",
    "This price does not cover installation.",
    "We'll need to add the sales tax.",
    "This is just for parts.",
    "Actually it's just an estimate.",
    "That's a ballpark price.",
    "It's just a starting price.",
    "I cannot guarantee that total.",
    "Prices are subject to change once we inspect your car.",
  ]) {
    const quote = heard([say("For the rear pads that's $250."), say(after)]);
    assert.equal(comparable(quote, now), false, after);
    assert.equal(findLeverage(other, [quote], now), undefined, after);
  }
  const complete = heard([
    say("It's $250 for parts and labor."),
    say("That includes fees and tax."),
  ]);
  assert.equal(comparable(complete, now), true);
});

test("a genuine all-in reply can describe the breakdown and explicitly rule out extra charges", () => {
  for (const text of [
    "$250 total, no extra fees.",
    "The total is $250 with no additional charges.",
    "$225 in parts and labor plus $25 tax for a total of $250.",
    "$225 plus tax is $250 total.",
    "The total is $250 after a $25 discount.",
    "$250 out the door, including labor and tax.",
    "$250 out the door for pads, and $150 for rotors.",
    "It's $250 all in, plus $80 if you also choose rotors.",
  ]) {
    const quote = heard([say(text)]);
    assert.equal(quote.total, 25_000, text);
    assert.equal(comparable(quote, now), true, text);
  }
  const partsOnly = {
    ...job,
    request: "a set of rear brake pads for pickup",
    scope: job.scope.filter((s) => s.key !== "labor"),
  };
  const quote = heard([say("Parts only, $250 including tax.")], {}, partsOnly);
  assert.equal(comparable(quote, now), true);
});

test("a disposal fee or tax amount cannot become the installed total on an incomplete call", () => {
  const partial = say("We can do the pads for $289.95 plus tax.");
  for (const lines of [
    [partial, say("Our disposal fee is $8.")],
    [partial, say("It's $8.")],
    [say("Tax is $8.")],
    [say("It's $8 for shop supplies.")],
    [say("$8 disposal fee.")],
    [say("The total fee for disposal is $8.")],
    [ask("How much is the disposal fee?"), say("$8.")],
    [ask("Is there a sales tax?"), say("$8.")],
  ]) {
    const fee = heard(lines, { total_price: "$8" });
    assert.equal(fee.total, undefined, JSON.stringify(lines));
    assert.equal(findLeverage(other, [fee], now), undefined);
  }
  const full = heard(
    [
      partial,
      say("Our disposal fee is $8."),
      ask("What is the full total?"),
      say("$326.72 with tax and fees."),
    ],
    { total_price: "$326.72" },
  );
  assert.equal(comparable(full, now), true);
});

test("the caller can clarify an estimate, and the latest explicit total supersedes an earlier one", () => {
  const lines = [
    say("Around $250."),
    ask("Could you check the firm total?"),
    say("$250 including everything."),
  ];
  assert.equal(heard(lines).proof, lines.at(-1)?.text);
  assert.equal(comparable(heard(lines), now), true);
  lines.push(say("Correction, the final total is $275."));
  assert.equal(comparable(heard(lines), now), false);
  const corrected = heard(lines, { total_price: "$275" });
  assert.equal(corrected.proof, lines.at(-1)?.text);
  assert.equal(comparable(corrected, now), true);
  assert.equal(
    heard([say("$250 out the door. Sorry, it's actually $285.")]).total,
    undefined,
  );
  assert.equal(
    heard([say("$250 all in."), say("I was wrong. Let me check again.")]).total,
    undefined,
  );
  assert.equal(
    heard([say("$250 all in."), say("I can't honor that price after all.")])
      .total,
    undefined,
  );
  assert.equal(
    heard([say("$250 all in."), say("I can’t honor that price after all.")])
      .total,
    undefined,
  );
  assert.equal(
    heard([say("It's $250."), say("Sorry, our price is $315.")]).total,
    undefined,
  );
});

test("a separate price stays out of the total and must be heard from the shop", () => {
  const lines = [
    say("$250 out the door."),
    ask("The rotors separately?"),
    say("Another $125 for both."),
  ];
  const quote = heard(lines, { price_rotors: "$125" });
  assert.equal(quote.total, 25_000);
  assert.equal(quote.extras["rear rotor replacement"], "$125");
  assert.equal(comparable(quote, now), true);
  assert.deepEqual(heard(lines, { price_rotors: "$150" }).extras, {});
  assert.deepEqual(
    heard(lines, { price_rotors: "includes $125 and a brand new tire" }).extras,
    {},
  );
  assert.deepEqual(
    heard([ask("$150 for rotors?"), say("$250 out the door.")], {
      price_rotors: "$150",
    }).extras,
    {},
  );
  assert.deepEqual(heard(lines, { price_rotors: "$250" }).extras, {});
  assert.deepEqual(heard(lines, { price_rotors: "$125.993" }).extras, {});
  assert.deepEqual(
    heard([say("Rotors are around $125.")], { price_rotors: "$125" }).extras,
    {},
  );
  assert.deepEqual(
    heard([say("The total is $250. Rotors would be another $125.")], {
      price_rotors: "$125",
    }).extras,
    { "rear rotor replacement": "$125" },
  );
  assert.deepEqual(
    heard([say("The total is $250. Rotors would be another $125.")], {
      price_rotors: "$250",
    }).extras,
    {},
  );
});

test("unknown rotor wear leaves the pad price separate and inspection-dependent totals out of comparisons", () => {
  for (const text of [
    "$250 pending inspection.",
    "The total is $250 if the rotors check out.",
    "I can do $250 subject to inspecting the vehicle.",
    "$250. We need to inspect the car first before we can confirm a price.",
    "Our total is $250. That price could change after inspection.",
    "Our total is $250. That's only an estimate until we inspect it.",
  ]) {
    const quote = heard([say(text)]);
    assert.equal(quote.total, undefined, text);
    assert.equal(comparable(quote, now), false);
    assert.equal(findLeverage(other, [quote], now), undefined);
    assert.match(quote.problems[0]?.text ?? "", /inspect/i);
  }
  const lines = [
    say(
      "The total is $250 including pads, labor and tax. We can inspect the rotors at no charge.",
    ),
    ask("How much extra for both rear rotors only if needed?"),
    say("Another $125 for the pair if needed."),
  ];
  const firm = heard(lines, { price_rotors: "$125 for the pair" });
  assert.equal(comparable(firm, now), true);
  assert.deepEqual(firm.extras, {
    "rear rotor replacement": "$125 for the pair",
  });
  const clarified = heard([
    say("$250, pending inspection."),
    ask("Is the pads price firm?"),
    say("Yes, it's $250 out the door for the pads installed."),
  ]);
  assert.equal(comparable(clarified, now), true);
  const padsOnly = heard([
    say("The pads are $250 installed."),
    say("We can't quote rotors until we inspect them."),
  ]);
  assert.equal(comparable(padsOnly, now), true);
});

test("inspection fees, replacement add-ons and the installed price cannot borrow one another’s evidence", () => {
  const check = {
    ...job,
    extras: [
      { key: "rotors", label: "both rear rotors if needed" },
      { key: "inspection", label: "rotor inspection and any fee" },
    ],
  };
  const fields = {
    total_price: "$50",
    price_rotors: "$50",
    price_inspection: "$50",
  };
  for (const question of [
    "Do you charge to inspect the rotors?",
    "Is there a rotor inspection fee?",
    "How much to check rotor thickness?",
  ]) {
    const quote = heard(
      [say("The installed pads are $250."), ask(question), say("$50.")],
      fields,
      check,
    );
    assert.equal(quote.total, undefined, question);
    assert.deepEqual(quote.extras, { "rotor inspection and any fee": "$50." });
  }
  const rotors = heard(
    [ask("What would the added cost be for both rotors?"), say("$50 total.")],
    fields,
    check,
  );
  assert.equal(rotors.total, undefined);
  assert.deepEqual(rotors.extras, { "both rear rotors if needed": "$50" });
  const waived = heard(
    [
      say("The total is $250."),
      ask("Is there an inspection fee?"),
      say("Normally $50. It's waived when we do the work."),
    ],
    { price_inspection: "$50" },
    check,
  );
  assert.equal(comparable(waived, now), true);
  assert.deepEqual(waived.extras, {
    "rotor inspection and any fee":
      "Normally $50. It's waived when we do the work.",
  });
  const credited = heard(
    [
      say("Pads installed cost $250."),
      ask("How do you inspect the rotors?"),
      say("Inspection is $40, credited toward the repair."),
    ],
    { price_inspection: "$40" },
    check,
  );
  assert.deepEqual(credited.extras, {
    "rotor inspection and any fee":
      "Inspection is $40, credited toward the repair.",
  });
  const wrongFee = heard(
    [
      say("Pads installed cost $250."),
      ask("Is there an inspection fee?"),
      say("It's $50.75 for the inspection."),
    ],
    { price_inspection: "$50" },
    check,
  );
  assert.deepEqual(wrongFee.extras, {});
  const pending = heard(
    [
      say("Pads installed cost $250."),
      ask("And the rotors separately?"),
      say("Add $120 for both rear rotors, pending inspection."),
    ],
    { price_rotors: "$120" },
    check,
  );
  assert.deepEqual(pending.extras, {});
  assert.equal(comparable(pending, now), true);
});

test("only the out-the-door amount in an itemized reply is comparable", () => {
  const lines = [
    say("Parts and labor are $225."),
    say("There's $25 for tax, so $250 out the door."),
  ];
  const fields = { base_price: "$225", fees: "tax $25" };
  const quote = heard(lines, fields);
  assert.equal(comparable(quote, now), true);
  assert.equal(quote.proof, lines[1]?.text);
  assert.deepEqual(quote.fees, [{ label: "tax", cents: 2_500 }]);
  assert.equal(
    heard(lines, { ...fields, total_price: "$25" }).total,
    undefined,
  );
  const combined = heard(
    [
      say(
        "The base is $225. There's $25 for shop supplies and tax, so $250 out the door.",
      ),
    ],
    { ...fields, fees: "shop supplies and tax $25" },
  );
  assert.deepEqual(combined.fees, [
    { label: "shop supplies and tax", cents: 2_500 },
  ]);
  const split = heard(
    [
      say(
        "The base is $225. $20 for tax and $5 for supplies. The total is $250.",
      ),
    ],
    { ...fields, fees: "tax $20 and supplies $5" },
  );
  assert.deepEqual(split.fees, [
    { label: "tax", cents: 2_000 },
    { label: "supplies", cents: 500 },
  ]);
  assert.equal(comparable(split, now), true);
  const over = heard([say("The fee was $300. The total is $250.")], {
    fees: "delivery $300",
  });
  assert.equal(over.problems[0]?.code, "mismatch");
});

test("missing, conflicting or invented charges prevent a price match even when the model checked every box", () => {
  for (const [base, fees] of [
    ["$200", ""],
    ["$275", ""],
    ["$200", "labor $100"],
    ["$200", "tax $50"],
  ] as const) {
    const quote = heard(
      [say("Base " + base + "."), say("The total is $250.")],
      { base_price: base, fees },
    );
    assert.equal(quote.total, 25_000);
    assert.equal(comparable(quote, now), false, JSON.stringify({ base, fees }));
    assert.ok(quote.problems.some((p) => p.ask));
    assert.equal(findLeverage(other, [quote], now), undefined);
  }
  const withoutTax = heard([say("$250 out the door.")], {
    includes_tax: "yes, but fees extra",
  });
  assert.equal(comparable(withoutTax, now), false);
});

test("stored offers need actual evidence, confirmed inclusions and a valid, recent timestamp", () => {
  const original = heard([say("It's $250 all in.")]);
  assert.equal(comparable(original, now), true);
  const { proof: _, ...noProof } = original;
  for (const copy of [
    noProof,
    { ...original, proof: "It starts at $250." },
    { ...original, proof: "$245" },
    { ...original, includes: { labor: "no" as const } },
    { ...original, includes: {} },
    { ...original, base: 27_500 },
    { ...original, base: 21_000, fees: [{ label: "tax", cents: 1200 }] },
    { ...original, heardAt: "invalid" },
    { ...original, heardAt: "2027-01-01" },
    { ...original, heardAt: "2026-12-12" },
  ])
    assert.equal(comparable(copy, now), false, JSON.stringify(copy));
});

test("a refused discount keeps the original quote but a withdrawn or conditional offer stops matching", async () => {
  for (const [reply, stillValid] of [
    ["Sorry, no discount. Our original offer stands.", true],
    ["We can’t honor our earlier quote.", false],
    ["That’s just a rough estimate.", false],
    ["That price doesn't include tax.", false],
    ["Our previous price is no longer valid.", false],
    ["We need to inspect the car first before we can confirm a price.", false],
  ] as const) {
    const run = new Haggle(
      Haggle.create(job, [shop, rival]),
      {
        async call(plan, business) {
          if (plan.kind === "bargain")
            return {
              callId: plan.id,
              reached: true,
              findings: { answer: "no" },
              lines: [say(reply)],
            };
          const price = business.id === shop.id ? "$250" : "$315";
          return {
            callId: plan.id,
            reached: true,
            findings: { ...yes, total_price: price },
            lines: [say(price + " out the door.")],
          };
        },
      },
      { now: () => now },
    );
    await run.collect([...run.state.plans]);
    const deal = run.state.plans.find(
      (plan) => plan.kind === "bargain" && plan.businessId === shop.id,
    )!;
    const competing = () =>
      run.state.plans.find(
        (plan) => plan.kind === "bargain" && plan.businessId === rival.id,
      )?.leverage?.cents;
    assert.equal(competing(), 25_000);
    await run.approve(deal.id, deal);
    assert.equal(run.first(shop.id)?.total, 25_000);
    assert.equal(comparable(run.current()[0]!, now), stillValid, reply);
    assert.equal(competing(), stillValid ? 25_000 : undefined);
    if (!stillValid) assert.throws(() => run.choose(shop.id));
  }
});

test("a hangup or voicemail cannot produce a quote even when the notes and transcript agree", () => {
  for (const interrupted of [
    { reached: false },
    { interruption: "voicemail" as const },
    { unconfirmed: true },
  ]) {
    const quote = readQuote(
      job,
      shop,
      {
        callId: "stopped",
        reached: true,
        findings: { ...yes, total_price: "$250" },
        lines: [say("$250 total.")],
        ...interrupted,
      },
      now,
    );
    assert.equal(quote.total, undefined);
    assert.equal(comparable(quote, now), false);
  }
});

test("an optional price for another kind of work cannot count as the requested service", () => {
  const cleaning = {
    ...job,
    request: "move-out cleaning",
    scope: [{ key: "cleaning", label: "two bedrooms" }],
    extras: [{ key: "carpet", label: "carpet cleaning" }],
  };
  const result = heard(
    [say("Carpet cleaning is $250.")],
    { includes_cleaning: "yes" },
    cleaning,
  );
  assert.equal(result.total, undefined);
});

test("spoken cents and decimal prices do not silently round down", () => {
  assert.deepEqual(
    amountsIn("Two hundred and fifty dollars and seventy-five cents."),
    [25_075],
  );
  assert.deepEqual(
    amountsIn("It's 250 dollars and 8 cents, or $250.50 on a card."),
    [25_008, 25_050],
  );
  assert.deepEqual(
    amountsIn("It's one hundred dollars and ten dollars for tax."),
    [10_000, 1_000],
  );
  assert.equal(firmAmount("$250.5"), 25_050);
  assert.equal(firmAmount("$250.500"), undefined);
  assert.equal(firmAmount("$250–300"), undefined);
  assert.equal(firmAmount("Two hundred and fifty dollars or more"), undefined);
  assert.equal(
    heard([say("Two hundred fifty dollars and fifty cents.")]).total,
    undefined,
  );
  const quote = heard([say("Two hundred fifty dollars and fifty cents.")], {
    total_price: "$250.50",
  });
  assert.equal(comparable(quote, now), true);
});

test("a later breakdown exposing bundled rotors or a disposal fee prevents a match", () => {
  for (const [answer, reason] of [
    ["The base price covers rotors and rear pads.", "bundled"],
    ["The rotors are $110 and the pads are $70.", "bundled"],
    ["That includes both rear rotors.", "bundled"],
    ["There's also a shop disposal fee of nine dollars.", "outside_fee"],
  ] as const) {
    const q = heard([
      say("$250 out the door."),
      ask("Can you break down that total?"),
      say(answer),
    ]);
    assert.equal(q.problems[0]?.code, reason);
    assert.equal(q.detail, answer);
    assert.equal(comparable(q, now), false);
    assert.equal(findLeverage(other, [q], now), undefined);
  }
  const optional = heard([
    say("$250 out the door."),
    ask("How much to add the rotors?"),
    say("For both rotors add $110 including labor."),
  ]);
  assert.equal(comparable(optional, now), true);
});
