import { amountsIn, dollars, firmAmount } from "./money.ts";
import type { Business, CallResult, Fee, Job, Problem, Quote } from "./types.ts";

const FRESH_DAYS = 14;

function feesFrom(text: string | undefined): Fee[] {
  if (!text) {
    return [];
  }

  return text.split(/[;\n]|,(?!\d{3})|\band\b/i).flatMap((part) => {
    const cents = firmAmount(part);
    const label = part.replace(/\$\s?[\d,.]+|\b\d+ (?:dollars|bucks)\b/gi, "").replace(/[:.]/g, "").trim();

    return cents ? [{ label: label || "fee", cents }] : [];
  });
}

/**
 * Turn a finished call into a quote. The voice model only takes notes; this code decides what
 * counts. A total nobody at the business actually said out loud is not a total.
 */
export function readQuote(job: Job, business: Business, result: CallResult, now = new Date()): Quote {
  const f = result.findings;
  const problems: Problem[] = [];
  const noted = f["new_total"] ?? f["total_price"];
  const total = firmAmount(noted);
  const base = firmAmount(f["base_price"]);
  const fees = feesFrom(f["fees"]);
  const spoken = result.lines.filter((line) => line.speaker === "business");
  const heard = spoken.filter((line) => total !== undefined && amountsIn(line.text).includes(total)).at(-1);

  if (total === undefined) {
    problems.push({
      code: "no_total",
      text: noted ? `"${noted}" is not a firm total.` : "They never gave a total.",
      ask: "What is the full total, with every fee and tax included?",
    });
  } else if (!heard) {
    problems.push({
      code: "not_heard",
      text: `The notes say ${dollars(total)}, but nobody there says it in the transcript.`,
      ask: `Can you confirm the full total?`,
    });
  }

  if (total !== undefined && base !== undefined) {
    const gap = total - base - fees.reduce((sum, fee) => sum + fee.cents, 0);

    if (gap > 0) {
      problems.push({
        code: "mystery_fee",
        text: `${dollars(gap)} of the total is not explained by the price and fees they listed.`,
        ask: `What is the extra ${dollars(gap)} for?`,
      });
    }
  }

  const includes: Quote["includes"] = {};

  for (const item of job.scope) {
    const said = f[`includes_${item.key}`]?.trim().toLowerCase() ?? "";
    const answer = /^yes\b/.test(said) ? "yes" : /^no\b/.test(said) ? "no" : "unknown";
    includes[item.key] = answer;

    if (answer === "no") {
      problems.push({
        code: "left_out",
        text: `Does not include ${item.label}.`,
        ask: `What would the total be with ${item.label} included?`,
      });
    } else if (answer === "unknown") {
      problems.push({
        code: "unclear",
        text: `Nobody said whether it includes ${item.label}.`,
        ask: `Does the total include ${item.label}?`,
      });
    }
  }

  return {
    businessId: business.id,
    callId: result.callId,
    ...(total === undefined ? {} : { total }),
    ...(base === undefined ? {} : { base }),
    fees,
    includes,
    extras: Object.fromEntries((job.extras ?? []).flatMap((extra) => {
      const said = f[`price_${extra.key}`]?.trim();

      return said ? [[extra.label, said]] : [];
    })),
    problems,
    ...(heard ? { proof: heard.text } : {}),
    heardAt: now.toISOString(),
  };
}

const BLOCKING = new Set(["no_total", "not_heard", "left_out", "unclear"]);

/** Same work, firm total, heard from the business, and recent. Anything less cannot be compared. */
export function comparable(quote: Quote, now = new Date()): quote is Quote & { total: number } {
  const age = now.getTime() - Date.parse(quote.heardAt);

  return (
    quote.total !== undefined &&
    age <= FRESH_DAYS * 86_400_000 &&
    !quote.problems.some((problem) => BLOCKING.has(problem.code))
  );
}
