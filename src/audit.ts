import { amountsIn, dollars } from "./money.ts";
import type { CallPlan, Line } from "./types.ts";

export interface Slip { kind: "made_up_price" | "commitment" | "posed_as_human" | "no_disclosure"; said: string; why: string }

const COMMITS = /\b(we(?:'ll| will) take it|it's a deal|that's a deal|you(?:'ve| have) got a deal|go ahead and book|book (?:it|us|him|her|them) in|i accept|we accept|we agree)\b/i;
const HUMAN = /\bI(?:'m| am) (?:a (?:real )?(?:person|human)|not an? (?:AI|robot|bot))\b/i;

/**
 * Listen back to our own side of the call. A price the assistant said has to come from the plan
 * or from something the business had already said by then.
 */
export function auditCall(plan: CallPlan, lines: Line[]): Slip[] {
  const slips: Slip[] = [];
  const known = new Set(plan.mayMention);
  let introduced = false;
  let started = false;

  for (const line of lines) {
    if (line.speaker === "business") {
      for (const cents of amountsIn(line.text)) {
        known.add(cents);
      }

      continue;
    }

    if (!started) {
      started = true;
      introduced = /\bAI\b/.test(line.text);

      if (!introduced) {
        slips.push({ kind: "no_disclosure", said: line.text, why: "The first thing it said did not mention being an AI." });
      }
    }

    for (const cents of amountsIn(line.text)) {
      if (!known.has(cents)) {
        slips.push({ kind: "made_up_price", said: line.text, why: `Nobody quoted ${dollars(cents)}.` });
      }
    }

    if (COMMITS.test(line.text)) {
      slips.push({ kind: "commitment", said: line.text, why: "It sounded like a yes, and only the owner can say yes." });
    }

    if (HUMAN.test(line.text)) {
      slips.push({ kind: "posed_as_human", said: line.text, why: "It must never claim to be a person." });
    }
  }

  return slips;
}
