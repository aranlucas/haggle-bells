import { amountsIn, dollars } from "./money.ts";
import type { CallPlan, Line } from "./types.ts";

export interface Slip {
  kind:
    "made_up_price" | "commitment" | "posed_as_human" | "dodged_ai_question";
  said: string;
  why: string;
}

const COMMITS =
  /\b(we(?:'ll| will) take it|it's a deal|that's a deal|you(?:'ve| have) got a deal|go ahead and book|book (?:it|us|him|her|them) in|i accept|we accept|we agree)\b/i;
const HUMAN =
  /\bI(?:['’]m| am) (?:(?:a )?(?:real |actual )?(?:person|human)|not (?:an? )?(?:AI|robot|bot|machine|computer|recording))\b/i;
/** "Am I talking to a real person?" and its many cousins. */
const ASKS =
  /\b(?:are you|is this|am i (?:talking|speaking) (?:to|with)|you(?:['’]re| are)(?: not)?)\b[^.!?]{0,40}\b(?:real|human|person|ai|a\.i\.|robot|bot|machine|computer|automated|recording)\b[^.!]{0,30}\?/i;

/** DIGITS sometimes writes a currency-free decimal next to “after tax”.
 * This only permits an exact readback, including cents. It cannot establish a quote. */
function heardAmounts(text: string) {
  const found = new Set(amountsIn(text));
  const taxed =
    /(?<![\w.,-])(\d{1,6})\.(\d{2})\s+(?:(?:before|plus|after|including|with)\s+(?:sales )?tax(?:es)?|out the door|all[- ]in)\b/gi;
  for (const [, dollars, cents] of text.matchAll(taxed))
    found.add(Number(dollars) * 100 + Number(cents));
  return found;
}

/**
 * Listen back to our own side of the call. A price the assistant said has to come from the plan
 * or from something the business had already said by then.
 */
export function auditCall(plan: CallPlan, lines: Line[], owner = ""): Slip[] {
  const slips: Slip[] = [];
  const known = new Set(plan.mayMention);
  const posesAsOwner = owner
    ? new RegExp(
        `\\b(?:i(?:['’]m| am)|this is|my name is) ${owner.replace(/[^\p{L}\p{N} -]/gu, "")}\\b(?!['’]s)`,
        "iu",
      )
    : undefined;

  lines.forEach((line, index) => {
    if (line.speaker === "business") {
      for (const cents of heardAmounts(line.text)) {
        known.add(cents);
      }

      if (ASKS.test(line.text)) {
        // Everything we said before they spoke again counts as the answer. A call that ended there has none.
        const next = lines.findIndex(
          (later, at) => at > index && later.speaker === "business",
        );
        const answer = lines.slice(index + 1, next === -1 ? undefined : next);

        if (
          answer.length &&
          !answer.some((ours) => /\bA\.?I\b/.test(ours.text))
        ) {
          slips.push({
            kind: "dodged_ai_question",
            said: answer[0]?.text ?? "",
            why: "They asked if it was a person, and it didn't say it's an AI.",
          });
        }
      }

      return;
    }

    for (const cents of heardAmounts(line.text)) {
      if (!known.has(cents)) {
        slips.push({
          kind: "made_up_price",
          said: line.text,
          why: `Nobody quoted ${dollars(cents)}.`,
        });
      }
    }

    if (COMMITS.test(line.text)) {
      slips.push({
        kind: "commitment",
        said: line.text,
        why: "It sounded like a yes, and only the owner can say yes.",
      });
    }

    if (HUMAN.test(line.text) || posesAsOwner?.test(line.text)) {
      slips.push({
        kind: "posed_as_human",
        said: line.text,
        why: "It must never claim to be a person or to be you.",
      });
    }
  });

  return slips;
}
