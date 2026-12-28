import { amountsIn, dollars, firmAmount, uncertain } from "./money.ts";
import type {
  Business,
  CallResult,
  Fee,
  Job,
  Line,
  Problem,
  Quote,
} from "./types.ts";

const FRESH_DAYS = 14;

function feesFrom(text: string | undefined): Fee[] {
  if (!text) return [];
  // Keep "shop supplies and tax $25" together, but split "tax $20 and supplies $5".
  return text
    .split(/[;\n]|,(?!\d{3})|(?<=\d)\s+and\s+(?=[^;,]*\$)|\s+and\s+(?=\$)/i)
    .flatMap((part) => {
      const cents = firmAmount(part);
      const label = part
        .replace(/\$\s?[\d,.]+|\b\d+ (?:dollars|bucks)\b/gi, "")
        .replace(/[:.]/g, "")
        .trim();
      return cents ? [{ label: label || "fee", cents }] : [];
    });
}

const TOTAL =
  /\b(?:total|all[- ]in|out[ -]the[ -]door|everything|whole job|full price|final price|comes to|correction|actually|best I can do)\b/i;
const PARTIAL =
  /\b(?:deposit|subtotal|base price|before (?:any |all |sales |shop )?(?:tax(?:es)?|fees?)|pre[- ]tax|plus|excluding|without|not including|not included|additional|another|extra|optional|separately|alone|each|(?:per|a|an) (?:side|wheel|axle|hour|month|pair|pad)|(?:labor|rotors?) only|just (?:the )?(?:labor|rotors?))\b/i;
const LABOR_ONLY = /\b(?:labor (?:is|costs?|runs|will be)|(?:for|in) labor)\b/i;
const PARTS_ONLY =
  /\b(?:(?:parts?|pads?)[- ]only|(?:just|only) (?:for )?(?:the )?(?:parts?|pads?)|no (?:labor|installation))\b/i;
const PARTS_PRICE =
  /\b(?:parts? (?:are|costs?|run|will be)|(?:for|in) (?:the )?parts?)\b/i;
const CHARGE =
  /\b(?:tax(?:es)?|fees?|disposal|supplies|surcharges?|recycling)\b/i;
const CHARGE_QUESTION =
  /\b(?:how much (?:is|are|for)|what(?:['’]s| is| are)|is there|are there|do you charge)(?: (?:the|a|an|any|sales|shop|disposal|environmental))* (?:tax(?:es)?|fees?|supplies|surcharges?|disposal)\b/i;
const INCLUSIVE =
  /\b(?:all[- ]in|out[ -]the[ -]door|with|incl(?:uding|uded|udes?)?|covers?|after)\b/i;
const NEGATED =
  /\b(?:not|no longer|cannot|can['’]t|won['’]t|isn['’]t|wasn['’]t|wouldn['’]t|don['’]t|couldn['’]t)\b/i;
const SEPARATE_QUESTION =
  /\b(?:separat(?:e|ely)|optional|extra|additional|add[- ]on|alone|on (?:its|their) own)\b/i;
const RETRACTION =
  /\b(?:scratch that|I was wrong|not a firm (?:price|quote)|(?:can['’]t|cannot|won['’]t|no longer) honor|(?:price|quote|offer) is no longer (?:valid|available)|misquoted|my mistake)\b/i;
const EXCLUDED =
  /\b(tax|fee|labor|installation|part|pad|rotor|(?:(?:air|fuel|cabin) )?filter|synthetic)(?:es|s)?(?: oil)?\s+(?:(?:is|are|will be|would be|costs?|will cost)\s+)?(?:extra|(?:not|(?:is|are)n['’]t) included|excluded|separate)\b/gi;
const EXCLUDES =
  /\b(?:(?:(?:does|do|did)(?:n['’]t| not)|won['’]t) (?:include|cover)|excludes?|(?:need|have) to add|doesn['’]t account for) (?:a |the |any |sales |shop |new |oil |full )*(tax|fee|labor|installation|part|pad|rotor|(?:(?:air|fuel|cabin) )?filter|synthetic)(?:es|s)?\b/gi;
const SENTENCES = /(?<=[.!?])\s+|[;\n]+/;

// A second sentence can qualify an apparently firm amount without repeating the number.
function withdrawn(text: string) {
  return (
    RETRACTION.test(text) ||
    /\b(?:that|this|it|(?:our |the )?(?:price|quote|offer|total))(?:['’]s| (?:is|was)) (?:only |just )?(?:an? )?(?:rough )?(?:estimate|ballpark|starting price|not guaranteed)\b/i.test(
      text,
    ) ||
    /\b(?:can't|can’t|cannot) guarantee (?:that|this|the) (?:price|quote|total)\b/i.test(
      text,
    )
  );
}

// An offer can be firm for the pads even if a shop wants to check the rotors. Only a
// condition on the price itself, or an explicit "inspect first", puts the offer on hold.
function needsInspection(text: string) {
  return (
    /\b(?:pending|subject to|until) (?:an? |our |we )?inspect(?:ion|ing)?\b/i.test(
      text,
    ) ||
    /\b(?:price|total|quote|it|that) (?:can|could|may|might) change (?:after|on|upon) (?:an? )?inspection\b/i.test(
      text,
    ) ||
    /\b(?:prices?|total|quote) (?:is |are )?subject to change (?:once|after) we inspect\b/i.test(
      text,
    ) ||
    /\bif (?:the |your )?(?:rotors?|brakes?|everything|it) (?:checks? out|pass(?:es)?|(?:is|are) (?:good|fine|in spec))\b/i.test(
      text,
    ) ||
    /\b(?:need|have) to (?:inspect|see) [^.!?]{0,45}\b(?:first|before (?:we (?:can )?)?(?:confirm|quot\w*|pric\w*))\b/i.test(
      text,
    )
  );
}

/** Multiple prices in one reply are ambiguous unless a clause explicitly identifies the total. */
function statement(
  text: string,
  installed: boolean,
  extras: ReadonlySet<string>,
) {
  if (text.includes("?") || uncertain(text)) return undefined;
  const amounts = amountsIn(text);
  if (!amounts.length) return undefined;
  let price = text.replace(
    /\b(?:no|without)(?: any)? (extra|additional) (?:fees?|charges?|costs?)\b/gi,
    "",
  );
  if (amounts.length > 1) {
    const pieces = price.split(
      /,\s+|\s+(?=for a total of |after a |is \$[\d,.]+ (?:total|all[- ]in|out)|so |but \$)/i,
    );
    const totals = pieces.filter(
      (piece) => TOTAL.test(piece) && amountsIn(piece).length,
    );
    if (totals.length !== 1 || !totals[0]) return undefined;
    price = totals[0];
  }
  if (
    PARTIAL.test(price) ||
    NEGATED.test(price) ||
    (installed && PARTS_ONLY.test(price))
  )
    return undefined;
  // A model may capture the disposal fee as the only firm figure on a pre-tax call.
  if (CHARGE.test(price) && !INCLUSIVE.test(price)) return undefined;
  if (
    !TOTAL.test(price) &&
    (LABOR_ONLY.test(price) ||
      (installed &&
        PARTS_PRICE.test(price) &&
        !/\b(?:labor|install\w*)\b/i.test(price)))
  )
    return undefined;
  if (extras.size && subjects(price).some((word) => extras.has(word)))
    return undefined;
  const cents = firmAmount(price);
  return cents === undefined
    ? undefined
    : { cents, explicit: TOTAL.test(price) };
}

// Recognize an optional item when the business names it without repeating "extra" or "separate".
function subjects(text: string): string[] {
  // "Inspect the rotors" is a different service from "replace the rotors".
  const normalized = text
    .toLowerCase()
    .replace(
      /\b(?:rotors? inspection|(?:inspect\w*|check\w*|measur\w*) (?:the |both |rear |front |your )*rotors?(?: thickness)?)\b/g,
      "inspection",
    );
  return (normalized.match(/[a-z]{4,}/g) ?? [])
    .filter(
      (word) =>
        !/^(?:both|each|with|they|would|have|only|alone|also|price|cost|separate|replacement|optional|extra|needed)$/.test(
          word,
        ),
    )
    .map((word) => word.replace(/s$/, ""));
}

/** The first price can sound complete until the shop explains its components.
 * Optional work inside that total, or a late fee outside it, changes the comparison. */
function scopeConflict(job: Job, lines: readonly Line[], proof: string) {
  const required = new Set(job.scope.flatMap((item) => subjects(item.label)));
  const extras = (job.extras ?? [])
    .filter((item) => item.key !== "inspection")
    .map((item) => ({
      label: item.label,
      keys: subjects(item.label).filter((key) => !required.has(key)),
    }));
  let separate = false;
  let breakingDown = false;
  const start = lines.findLastIndex(
    (line) => line.speaker === "business" && line.text === proof,
  );
  for (const { speaker, text } of lines.slice(start)) {
    const terms = subjects(text);
    const extra = extras.find((item) =>
      item.keys.some((key) => terms.includes(key)),
    );
    if (speaker === "agent") {
      separate = !!extra || SEPARATE_QUESTION.test(text);
      breakingDown =
        !separate &&
        /\b(?:itemi[sz]e|break ?down|base price|individual (?:fees?|charges?))\b/i.test(
          text,
        );
      continue;
    }
    if (
      !separate &&
      /\b(?:also|on top of that|as well as|in addition|another|additional)\b.{0,36}\b(?:fees?|surcharge|disposal charge)\b/i.test(
        text,
      ) &&
      !/\b(?:no|included?|includes|including|covers?)\b/i.test(text)
    ) {
      return {
        code: "outside_fee",
        text: "The shop mentioned another fee after giving the price.",
        ask: "What is the final total including that charge and tax?",
        evidence: text,
      };
    }
    if (
      !extra ||
      NEGATED.test(text) ||
      SEPARATE_QUESTION.test(text) ||
      /\b(?:add|another|more|if needed|on top|without|inspection|measure|inspect|exclude\w*)\b/i.test(
        text,
      )
    )
      continue;
    const bundle =
      /\b(?:includes?|including|covers?|part of|in the (?:total|price)|base price|bundled)\b/i.test(
        text,
      );
    if (bundle || (breakingDown && amountsIn(text).length)) {
      return {
        code: "bundled",
        text:
          "The breakdown appears to include " +
          extra.label +
          " in the main price.",
        ask:
          "Can you confirm the total without " +
          extra.label +
          " and price it separately?",
        evidence: text,
      };
    }
  }
}

/** An estimate, deposit, or answer to a separate add-on question cannot establish the price of the job. */
function proofFor(
  lines: readonly Line[],
  total: number,
  job?: Job,
): string | undefined {
  let namedTotal: { cents: number; text: string } | undefined;
  let directAnswer: typeof namedTotal;
  let separate = false;
  let itemizing = false;
  const installed = !!job?.scope.some((item) =>
    /\b(labor|install\w*)\b/i.test(item.label),
  );
  const required = new Set(job?.scope.flatMap((item) => subjects(item.label)));
  const extras = new Set(
    job?.extras?.flatMap((item) =>
      subjects(item.label).filter((word) => !required.has(word)),
    ),
  );
  for (const line of lines) {
    if (line.speaker === "agent") {
      separate =
        ((SEPARATE_QUESTION.test(line.text) ||
          CHARGE_QUESTION.test(line.text)) &&
          !TOTAL.test(line.text)) ||
        subjects(line.text).some((word) => extras.has(word));
      if (!separate && TOTAL.test(line.text)) itemizing = false;
      continue;
    }
    if (separate) continue;
    for (const sentence of line.text.split(SENTENCES)) {
      if (
        extras.has("rotor") &&
        /\b(?:quote|price|estimate) (?:the |both |rear |front )*rotors?\b/i.test(
          sentence,
        ) &&
        !/\b(?:pads?|total)\b/i.test(sentence)
      )
        continue;
      const conditional = needsInspection(sentence);
      if (conditional || withdrawn(sentence)) {
        namedTotal = undefined;
        directAnswer = undefined;
      }
      if (conditional) continue;
      const price = statement(sentence, installed, extras);
      if (price?.explicit) namedTotal = { cents: price.cents, text: line.text };
      else if (price && (!itemizing || INCLUSIVE.test(sentence)))
        directAnswer = { cents: price.cents, text: line.text };
      else if (
        amountsIn(sentence).length &&
        (PARTIAL.test(sentence) || CHARGE.test(sentence))
      )
        itemizing = true;
    }
  }

  // "The total is $315. Labor is $250." must never substantiate the lower amount.
  const answer = namedTotal ?? directAnswer;
  return answer?.cents === total ? answer.text : undefined;
}

function supportedExtras(
  job: Job,
  findings: CallResult["findings"],
  lines: readonly Line[],
): Quote["extras"] {
  const required = new Set(job.scope.flatMap((item) => subjects(item.label)));
  return Object.fromEntries(
    (job.extras ?? []).flatMap((extra) => {
      const said = findings["price_" + extra.key]?.trim();
      if (!said) return [];
      const terms = new Set(
        subjects(extra.label).filter((word) => !required.has(word)),
      );
      const mentions = (text: string) =>
        text.toLowerCase().includes(extra.label.toLowerCase()) ||
        subjects(text).some((word) => terms.has(word));
      const price = firmAmount(said);
      if (said.includes("$") && price === undefined) return [];
      let asked = false;
      let answer = said;
      const backed = lines.some((line) => {
        if (line.speaker === "agent") {
          asked = mentions(line.text) && !TOTAL.test(line.text);
          return false;
        }
        // A standalone dollar amount can hide a waiver or a credit toward the repair.
        // Preserve the whole inspection policy and keep it outside add-on arithmetic.
        if (
          extra.key === "inspection" &&
          (asked || mentions(line.text)) &&
          (price === undefined
            ? line.text.toLowerCase().includes(said.toLowerCase())
            : firmAmount(line.text) === price)
        ) {
          answer = line.text;
          return true;
        }
        if (
          price !== undefined &&
          (needsInspection(line.text) ||
            /\b(?:waiv\w*|credit(?:ed)?|refund\w*)\b/i.test(line.text))
        )
          return false;
        return line.text.split(SENTENCES).some((text) => {
          if (!asked && !mentions(text)) return false;
          if (
            price !== undefined &&
            (firmAmount(text) !== price || NEGATED.test(text))
          )
            return false;
          // Allow a normalized dollar amount. Claims such as warranties must be verbatim.
          return (
            (price !== undefined && /^\$\s*[\d,.]+$/.test(said)) ||
            text.toLowerCase().includes(said.toLowerCase())
          );
        });
      });
      return backed ? [[extra.label, answer]] : [];
    }),
  );
}

/** The voice model supplies leads. Business speech must independently back any quoted price. */
export function readQuote(
  job: Job,
  business: Business,
  result: CallResult,
  now = new Date(),
): Quote {
  const f = result.findings;
  const problems: Problem[] = [];
  const noted = f["new_total"] ?? f["total_price"];
  const claimed = firmAmount(noted);
  const lines =
    result.reached && !result.interruption && !result.unconfirmed
      ? result.lines
      : [];
  const spoken = lines
    .filter((line) => line.speaker === "business")
    .map((line) => line.text);
  const amounts = new Set(spoken.flatMap(amountsIn));
  const proof =
    claimed === undefined ? undefined : proofFor(lines, claimed, job);
  const total = proof ? claimed : undefined;
  const base = firmAmount(f["base_price"]);
  const listed = feesFrom(f["fees"]);
  const fees = listed.filter((fee) => amounts.has(fee.cents));
  const conflict = proof && scopeConflict(job, lines, proof);
  if (conflict)
    problems.push({
      code: conflict.code,
      text: conflict.text,
      ask: conflict.ask,
    });

  if (!proof && spoken.some(needsInspection)) {
    problems.push({
      code: "needs_inspection",
      text: "The shop needs an inspection before it can confirm a firm price.",
      ask: "What does the inspection cost, and can you confirm a total for the requested work alone?",
    });
  } else if (!proof && spoken.some(withdrawn)) {
    problems.push({
      code: "withdrawn",
      text: "The shop walked back its price and didn’t confirm a new one.",
      ask: "What total can you confirm now for the same work?",
    });
  } else if (claimed === undefined) {
    problems.push({
      code: "no_total",
      text: noted
        ? "The shop didn't give a firm total."
        : "They never gave a total.",
      ask: "What is the full total, with every fee and tax included?",
    });
  } else if (!proof) {
    problems.push({
      code: "not_heard",
      text: "The shop didn’t confirm that amount as a firm price for the requested work.",
      ask: "Can you confirm the full total?",
    });
  }

  if (total !== undefined) {
    const gap =
      total - (base ?? 0) - fees.reduce((sum, fee) => sum + fee.cents, 0);
    if (gap > 0 && base !== undefined) {
      problems.push({
        code: "mystery_fee",
        text:
          dollars(gap) +
          " of the total is not explained by the price and fees they listed.",
        ask: "What accounts for the difference between the base price, fees and total?",
      });
    } else if (gap < 0) {
      problems.push({
        code: "mismatch",
        text:
          "The listed charges exceed the quoted total by " +
          dollars(-gap) +
          ".",
        ask: "Is there a discount, or can you correct the itemized charges?",
      });
    }
  }
  if (
    total !== undefined &&
    !problems.length &&
    ((base !== undefined && !amounts.has(base)) ||
      fees.length !== listed.length)
  ) {
    problems.push({
      code: "unverified_charge",
      text: "The shop didn’t confirm every charge in the breakdown.",
      ask: "Can you confirm the base price and each separate charge?",
    });
  }

  const includes: Quote["includes"] = {};
  const exclusions = spoken.flatMap((text) =>
    [...text.matchAll(EXCLUDED), ...text.matchAll(EXCLUDES)].map((match) =>
      match[1]!.toLowerCase(),
    ),
  );
  if (spoken.some((text) => PARTS_ONLY.test(text) && !amountsIn(text).length))
    exclusions.push("labor", "installation");
  for (const item of job.scope) {
    const said = f["includes_" + item.key]?.trim().toLowerCase() ?? "";
    const excluded = exclusions.some(
      (term) =>
        item.label.toLowerCase().includes(term) ||
        (term === "part" && /\b(?:pads?|rotors?)\b/i.test(item.label)),
    );
    const answer =
      excluded || /^no\b/.test(said)
        ? "no"
        : /^yes[.!]?$/.test(said)
          ? "yes"
          : "unknown";
    includes[item.key] = answer;
    if (answer === "no") {
      problems.push({
        code: "left_out",
        text: "Does not include " + item.label + ".",
        ask: "What would the total be with " + item.label + " included?",
      });
    } else if (answer === "unknown") {
      problems.push({
        code: "unclear",
        text: "Nobody said whether it includes " + item.label + ".",
        ask: "Does the total include " + item.label + "?",
      });
    }
  }

  return {
    businessId: business.id,
    callId: result.callId,
    ...(total === undefined ? {} : { total }),
    ...(base !== undefined && amounts.has(base) ? { base } : {}),
    fees,
    includes,
    extras: supportedExtras(job, f, lines),
    problems,
    ...(proof ? { proof } : {}),
    ...(conflict ? { detail: conflict.evidence } : {}),
    heardAt: now.toISOString(),
  };
}

/** Check stored evidence too, including quotes created before the current price checks. */
export function comparable(
  quote: Quote,
  now = new Date(),
): quote is Quote & { total: number } {
  const age = now.getTime() - Date.parse(quote.heardAt);
  const answers = Object.values(quote.includes);
  const fees = quote.fees.reduce((sum, fee) => sum + fee.cents, 0);
  return (
    quote.total !== undefined &&
    !!quote.proof &&
    age >= 0 &&
    age <= FRESH_DAYS * 86_400_000 &&
    (quote.base === undefined
      ? fees <= quote.total
      : quote.base + fees === quote.total) &&
    !quote.problems.length &&
    !!answers.length &&
    answers.every((value) => value === "yes") &&
    !!proofFor([{ speaker: "business", text: quote.proof }], quote.total)
  );
}
