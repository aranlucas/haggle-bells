import assert from "node:assert/strict";
import { test } from "node:test";
import { checkNotes, clarify, incompletePrice } from "../src/check-notes.ts";
import type { Line } from "../src/types.ts";

const shop = (text: string): Line => ({ speaker: "business", text });
const caller = (text: string): Line => ({ speaker: "agent", text });

test("incomplete calls can show the shop’s pre-tax figure, fees, inspection and schedule verbatim", () => {
  const lines = [
    caller("I found a price of $280 elsewhere. Do you have time today?"),
    shop("Rear pads would be 289.95 plus tax."),
    shop("There’s also a $5 disposal fee."),
    shop("We have to inspect your rotors first. There's a $20 inspection fee."),
    shop("The earliest might be Friday. I can't guarantee it."),
  ];
  assert.deepEqual(
    checkNotes(lines),
    lines.slice(1).map((line) => line.text),
  );
});

test("a later figure replaces an earlier one, and one reply only appears once", () => {
  assert.deepEqual(
    checkNotes([
      shop("$389 before tax."),
      shop("Correction, it’s $359 plus tax."),
      shop("Check the rotors first."),
      shop("We take walk-ins today."),
      shop("Sorry, no walk-ins until tomorrow."),
    ]),
    [
      "Correction, it’s $359 plus tax.",
      "Check the rotors first.",
      "Sorry, no walk-ins until tomorrow.",
    ],
  );
  assert.deepEqual(
    checkNotes([shop("Three hundred dollars plus tax and disposal.")]),
    ["Three hundred dollars plus tax and disposal."],
  );
  assert.deepEqual(
    checkNotes([shop("$389 before tax."), shop("Correction, $359.")]),
    ["Correction, $359."],
  );
});

test("check notes omit the caller, questions, contact details and turns too long to quote in full", () => {
  assert.deepEqual(
    checkNotes([
      caller("Is that $399 with tax?"),
      shop("Did someone say $399?"),
      shop("A 2020 Forester."),
      shop("Call 206-555-0118 tomorrow."),
      shop("Email garage@example.org for availability."),
      shop(
        "That’s $330. " +
          "Long explanation. ".repeat(16) +
          "It doesn't include labor.",
      ),
    ]),
    [],
  );
});

test("an approximate total is shown with itemized extras, excluding phone menus and fragments", () => {
  const estimate = shop("For the rear work it’s about 419.83 after tax");
  const parts = shop(
    "So the base price, the rotors are $166.78 and pads are $128.",
  );
  const labor = shop("Labor is about $102 and the shop fee is about $11.");
  const excerpts = checkNotes([
    shop("Please press one for availability."),
    shop("available"),
    estimate,
    caller("What's in it?"),
    parts,
    labor,
  ]);
  assert.deepEqual(excerpts, [estimate.text, parts.text, labor.text]);
  assert.match(clarify(excerpts, true), /pads-only total/);
  assert.doesNotMatch(clarify(excerpts, false), /pads-only total/);
  assert.match(clarify(["$225 before tax"], true), /Tax is still open/);
});

test("known pre-tax charges and estimates are unranked text, with their original uncertainty", () => {
  const price = shop("312.98 plus tax");
  const disposal = shop("There's also a shop disposal fee of eight dollars.");
  const cost = incompletePrice([
    caller("$300 is my guess."),
    price,
    caller("Labor included?"),
    shop("Yes."),
    disposal,
  ]);
  assert.deepEqual(cost, {
    amount: "$320.98",
    label: "Known subtotal before tax",
    sum: "$312.98 + $8",
  });
  assert.deepEqual(
    incompletePrice([
      shop("For this vehicle it's about 427.15 after tax"),
      shop("The rotors are $146.20."),
    ]),
    { amount: "$427.15", label: "Estimate after tax" },
  );
  for (const extra of [
    "The inspection fee is $48 if you skip the work.",
    "There's a shop fee of about $9.",
    "There's also a shop disposal fee of eight dollars, waived if you book.",
    "There's also a shop disposal fee of $10 per wheel.",
  ])
    assert.equal(incompletePrice([price, shop(extra)])?.sum, undefined, extra);
  assert.equal(incompletePrice([price, shop("Sorry, my mistake.")]), undefined);
  assert.equal(incompletePrice([caller("320.98 plus tax")]), undefined);
  assert.equal(
    incompletePrice([shop("For rotors it's $100 before tax")]),
    undefined,
  );
  assert.equal(
    incompletePrice([shop("It’s $20 to $100 before tax")]),
    undefined,
  );
});
