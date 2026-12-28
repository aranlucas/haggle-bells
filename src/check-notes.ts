import { amountsIn, dollars, firmAmount, uncertain } from "./money.ts";
import type { Line } from "./types.ts";

const AMOUNT =
  /\$\s*\d|\b(?:dollars?|bucks|USD)\b|\b\d{1,5}\.\d{2}\b|\b\d{2,4} (?:plus|before|with) tax\b/i;
const FEES =
  /\b(?:tax(?:es)?|fees?|disposal|supplies|surcharge|shop charge|hazmat|environmental|recycling)\b/i;
const INSPECTION =
  /\b(?:inspect\w*|measure\w*|thickness|diagnos\w*|look at|see (?:it|the car|the vehicle)|check (?:the |your )?(?:brakes|rotors))\b/i;
const SCHEDULE =
  /\b(?:availability|available|appointment|walk[- ]?ins?|first come|opening|earliest|booked|today|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day|next week)\b/i;
const CONTACT =
  /@|https?:|(?:\d[().\s-]*){10}|\b(?:VIN|license plate|phone number|street address)\b/i;

/**
 * Short, verbatim excerpts for the owner to check against an inconclusive call.
 * A pre-tax decimal is useful here even when it cannot back a quote. Keep this
 * display path independent of both price extraction and the caller's script.
 */
export function checkNotes(lines: readonly Line[]): string[] {
  const selected = new Map<string, number>();
  for (const [index, line] of lines.entries()) {
    if (line.speaker !== "business") continue;
    const text = line.text.trim();
    // Keep the entire turn, including any hedge or condition. The full transcript remains available.
    if (
      text.length > 240 ||
      text.endsWith("?") ||
      CONTACT.test(text) ||
      /^(?:available|unavailable|inspection|fees?|tax|today|tomorrow|appointment)[.!\s]*$/i.test(
        text,
      ) ||
      /\b(?:your call is important|please (?:hold|press|stay on)|thank you for calling|you have reached)\b/i.test(
        text,
      )
    )
      continue;
    const inspect = INSPECTION.test(text);
    const fees = FEES.test(text);
    const priced = AMOUNT.test(text);
    const separate =
      /\b(?:inspection|disposal|supplies|surcharge|rotors?|fee|tax is)\b/i.test(
        text,
      ) &&
      !/\b(?:pads?|all[- ]in|out the door|total|plus tax|before tax)\b/i.test(
        text,
      );
    // Give each turn one slot. A correction should replace the earlier figure,
    // and an inspection fee must not displace an unrelated disposal charge.
    // A quote followed by a breakdown is useful even if the two scopes don't match.
    // Neither a labor line nor an itemized parts line can replace the shop's headline.
    const breakdown =
      priced &&
      /\b(?:base price|labor|parts?|rotors?)\b/i.test(text) &&
      !/\b(?:after tax|before tax|all[- ]in|out the door|total)\b/i.test(text);
    if (priced && !separate && !breakdown) selected.set("price", index);
    else if (breakdown && !fees && !inspect) selected.set("items", index);
    else if (inspect) selected.set("inspection", index);
    else if (fees || priced) selected.set("charges", index);
    else if (SCHEDULE.test(text)) selected.set("availability", index);
  }
  const inOrder = [...selected.values()].sort((a, b) => a - b);
  return [...new Set(inOrder.map((index) => lines[index]!.text.trim()))];
}

/** Only guide the next question. Do not infer a price, a diagnosis or permission to call. */
export function clarify(
  notes: readonly string[],
  separateRotors: boolean,
): string {
  const words = notes.join(" ");
  if (separateRotors && /\brotors?\b/i.test(words)) {
    return "Rotors came up in this answer. What’s the installed pads-only total with fees and tax, and how much would both rotors add if needed?";
  }
  if (/\b(?:before|plus|excluding) (?:sales )?tax\b/i.test(words)) {
    return "Tax is still open. What’s the final total with every fee and tax included?";
  }
  if (INSPECTION.test(words))
    return "What does the inspection cost, and is that charge credited toward the work?";
  return "What’s the full price for the same work with fees and tax?";
}

/** Display-only labels for a single clear before-tax price or an explicit after-tax estimate.
 * Keep these as strings outside Quote. Never reverse an estimate to guess a cheaper scope. */
export function incompletePrice(lines: readonly Line[]) {
  const turns = lines
    .filter((l) => l.speaker === "business")
    .map((l) => l.text.trim());
  const dismiss =
    /\b(?:correction|scratch that|mistake|misquoted|depends|instead|won’t|won't|cannot|not|can['’]?t honor|change|invalid|each|per (?:side|item|unit|hour|wheel))\b/i;
  const evidence = checkNotes(lines);
  const figures = turns.flatMap((text, at) => {
    if (!evidence.includes(text) || dismiss.test(text)) return [];
    const match = text.match(
      /(?:^|(?:it['’]s|that['’]s|it is|that is|total is|total comes to)\s+)(?:(about|around|approximately|roughly)\s+)?\$?\s*(\d{1,5}\.\d\d|\d{1,5})\s+(before|plus|after|including|with) (?:sales )?tax(?:es)?[.! ]*$/i,
    );
    if (
      !match ||
      /\b(?:rotors?|inspection|deposit|parts only|starting|just|labor only|from|or more|to)\b/i.test(
        text
          .slice(0, match.index)
          .replace(/\b(?:wanting|want|need) to\b/gi, ""),
      )
    )
      return [];
    const cents = firmAmount(match[2]);
    return cents && (match[1] || !uncertain(text))
      ? [
          {
            at,
            cents,
            estimate: !!match[1],
            before: /^(?:before|plus)$/i.test(match[3]!),
          },
        ]
      : [];
  });
  const figure = figures[0];
  if (figures.length !== 1 || !figure) return;
  const after = turns.slice(figure.at + 1);
  if (
    after.some((s) =>
      /\b(?:correction|scratch that|misquoted|mistake|instead|actually|can['’]?t honor|withdraw|not valid|no longer)\b/i.test(
        s,
      ),
    )
  )
    return;
  if (!figure.before)
    return {
      amount: dollars(figure.cents),
      label: figure.estimate
        ? "Estimate after tax"
        : "After tax · Scope unclear",
    };
  const fees = after.flatMap((s) => {
    if (
      !evidence.includes(s) ||
      uncertain(s) ||
      !/^(?:(?:there['’]s|there is|we charge|we have|we add|plus) )?(?:also )?(?:an? )?(?:shop |disposal |service |recycling |environmental |processing |supplies ){1,3}fee (?:of|is) /i.test(
        s,
      )
    )
      return [];
    const [fee, other] = amountsIn(s);
    return fee &&
      !other &&
      !/\b(?:or|included|waiv\w*|credit\w*|unless|if|might|could|per)\b/i.test(
        s,
      )
      ? [fee]
      : [];
  });
  if (
    !figure.estimate &&
    fees.length === 1 &&
    after.filter((s) => AMOUNT.test(s)).length === 1
  ) {
    return {
      amount: dollars(figure.cents + fees[0]!),
      label: "Known subtotal before tax",
      sum: dollars(figure.cents) + " + " + dollars(fees[0]!),
    };
  }
  return {
    amount: dollars(figure.cents),
    label: figure.estimate ? "Estimate before tax" : "Before tax · Check fees",
  };
}
