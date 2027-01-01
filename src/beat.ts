import { dollars, type Cents } from "./money.ts";

/** A quick voice negotiation game: you run the shop, Holly calls for a price. */
export const MAX_OFFERS = 4;
export const MAX_REASONS = 3;
export const MAX_MESSAGES = 12;

export interface BeatScenario {
  id: string;
  service: string;
  /** Your opening quote. */
  ask: Cents;
  /** The least you would accept. */
  floor: Cents;
  /** The competing quote Holly opens with. */
  target: Cents;
  /** How much Holly moves per new reason you give her. */
  bonus: Cents;
}

export const BEAT_SCENARIOS: readonly BeatScenario[] = [
  {
    id: "brakes",
    service: "front and rear brake pads on a 2020 Subaru Forester",
    ask: 35_000,
    floor: 27_500,
    target: 29_500,
    bonus: 1_000,
  },
  {
    id: "belt",
    service: "a timing belt and water pump on a 2016 Honda Civic",
    ask: 84_000,
    floor: 66_000,
    target: 72_000,
    bonus: 2_500,
  },
  {
    id: "guitar",
    service: "a setup and fret level on an acoustic guitar",
    ask: 16_500,
    floor: 11_000,
    target: 12_500,
    bonus: 500,
  },
  {
    id: "detail",
    service: "a full interior and exterior detail on a 2021 Toyota Tacoma",
    ask: 32_000,
    floor: 24_000,
    target: 26_500,
    bonus: 1_000,
  },
  {
    id: "floor",
    service: "refinishing a 12-by-14 hardwood floor",
    ask: 190_000,
    floor: 150_000,
    target: 162_000,
    bonus: 5_000,
  },
];

export interface BeatReason {
  id: string;
  /** What the owner gave Holly, shown in the scorecard. */
  label: string;
  /** Clickable hint text in the game. */
  hint: string;
  /** Phrase added to the input when the hint is clicked. */
  phrase: string;
  pattern: RegExp;
}

export const BEAT_REASONS: readonly BeatReason[] = [
  {
    id: "warranty",
    label: "a warranty",
    hint: "Add a warranty",
    phrase: "with a two-year warranty",
    pattern: /\b(?:warrant(?:y|ies)|guarantee[sd]?|guaranteed)\b/i,
  },
  {
    id: "same-day",
    label: "quick turnaround",
    hint: "Promises same-day service",
    phrase: "with same-day service",
    pattern:
      /\b(?:same[- ]day|today|tonight|tomorrow|this (?:afternoon|morning|evening|week)|right away|by (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|quick(?:ly)?|fast|rush(?:ed)?|within [\w-]+ (?:hours?|days?))\b/i,
  },
  {
    id: "premium",
    label: "genuine parts or premium materials",
    hint: "Uses genuine or premium parts",
    phrase: "using genuine parts",
    pattern:
      /\b(?:genuine|oem|factory|original|premium|top[- ]of[- ]the[- ]line|brand[- ]new|licensed|certified|high[- ]quality)\b/i,
  },
  {
    id: "extras",
    label: "something extra at no charge",
    hint: "Throws in a free extra",
    phrase: "and a free loaner",
    pattern:
      /\b(?:free|complimentary|courtesy|loaner|pick[- ]?up|drop[- ]?off|no[- ]charge|at no (?:extra )?charge|throw(?:s|ing)? in|comes? with|includes? (?:a |an |the )?(?:free|loaner|inspection|materials|parts|fluid|filter|kit|cleanup|detail|delivery|warranty|road test|multi[- ]point)|included at no)\b/i,
  },
];

export interface BeatLine {
  speaker: "holly" | "you";
  text: string;
}

export interface BeatResult {
  winner: "you" | "holly";
  reason: "agreed" | "walked" | "ended";
  /** Final agreed all-in price, or null when no deal closed. */
  final: Cents | null;
  savings: Cents | null;
  belowFloor: boolean;
  /** Holly's standing offer when the call ended. */
  hollyOffer: Cents;
  /** The most Holly could ever offer if every reason landed. */
  hollyMax: Cents;
  reasons: { id: string; label: string }[];
  feesCaught: number;
  rounds: number;
  verdict: string;
}

export interface BeatState {
  scenario: BeatScenario;
  /** Holly's current standing all-in offer. */
  holly: Cents;
  offers: number;
  reasons: string[];
  feesCaught: number;
  messages: number;
  transcript: BeatLine[];
  done: boolean;
  result?: BeatResult;
  touched: number;
}

export interface BeatView {
  scenario: BeatScenario;
  hollyOffer: Cents;
  maxOffers: number;
  offers: number;
  maxReasons: number;
  reasons: { id: string; label: string }[];
  transcript: BeatLine[];
  done: boolean;
  result?: BeatResult;
}

/* ---------- parsing what the shop owner said ---------- */

const UNITS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};
const TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const isNumberWord = (word: string) =>
  Object.hasOwn(UNITS, word) ||
  Object.hasOwn(TENS, word) ||
  word === "hundred" ||
  word === "thousand" ||
  word === "and";

/** Same number-word rules as the shared amounts parser, applied to any spoken run. */
function spokenValue(words: string[]): number | undefined {
  let total = 0;
  let group = 0;
  let seen = false;
  for (const word of words) {
    const unit = UNITS[word];
    const ten = TENS[word];
    if (unit !== undefined || ten !== undefined) {
      const value = unit ?? ten ?? 0;
      const fits =
        group % 100 === 0 ||
        (group % 10 === 0 && group % 100 >= 20 && value < 10);
      group = fits ? group + value : group * 100 + value;
      seen = true;
    } else if (word === "hundred") {
      group = (group || 1) * 100;
      seen = true;
    } else if (word === "thousand") {
      total += (group || 1) * 1000;
      group = 0;
      seen = true;
    } else if (word !== "and") {
      return undefined;
    }
  }
  return seen ? total + group : undefined;
}

/** Every plausible dollar amount, typed as digits, marked with $, or spoken. */
export function beatAmounts(text: string): Cents[] {
  const found: { at: number; cents: Cents }[] = [];
  for (const match of text.matchAll(
    /(?:\$\s?)?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?(?:\s?(?:dollars?|bucks|usd)\b)?/gi,
  )) {
    const raw = match[0]!;
    const whole = Number((match[1] ?? "").replaceAll(",", ""));
    if (!Number.isFinite(whole)) continue;
    const marked =
      raw.includes("$") || /\b(?:dollars?|bucks|usd)\b/i.test(raw);
    const decimal = match[2];
    // A model year or other small count is not a price unless it has a dollar mark.
    if (!marked && !decimal) {
      if (whole >= 2000 && whole <= 2099) continue;
      if (whole < 5) continue;
    }
    const cents = whole * 100 + (decimal ? Number(decimal.padEnd(2, "0")) : 0);
    found.push({ at: match.index!, cents });
  }
  const words = [...text.toLowerCase().matchAll(/[a-z]+|\d+/g)].map(
    (match) => ({ word: match[0], at: match.index! }),
  );
  for (let i = 0; i < words.length; ) {
    if (!isNumberWord(words[i]!.word)) {
      i++;
      continue;
    }
    let j = i;
    while (j < words.length && isNumberWord(words[j]!.word)) j++;
    let start = i;
    let end = j;
    while (start < end && words[start]!.word === "and") start++;
    while (end > start && words[end - 1]!.word === "and") end--;
    if (start < end) {
      const value = spokenValue(words.slice(start, end).map((w) => w.word));
      if (value !== undefined && value >= 5) {
        found.push({ at: words[start]!.at, cents: value * 100 });
      }
    }
    i = j;
  }
  const seen = new Set<Cents>();
  const amounts: Cents[] = [];
  for (const item of found.sort((a, b) => a.at - b.at)) {
    if (seen.has(item.cents)) continue;
    seen.add(item.cents);
    amounts.push(item.cents);
  }
  return amounts;
}

const WORD = [...Object.keys(UNITS), ...Object.keys(TENS)].join("|");
const TEN = Object.keys(TENS).join("|");
const DIGIT = Object.keys(UNITS).slice(1, 10).join("|");
const COUNT = `(?<![\\w$.,]|\\$\\s)(?:\\d[\\d,]*(?:\\.\\d+)?k?|(?:(?:${WORD}|hundred)[ -])+thousand|(?:${TEN})[ -](?:${DIGIT})|(?:a|one) hundred|${WORD})`;
/** The low end of "24 to 48 hours" or "10-14 days". A dash needs digits, so "340 - 12 month" keeps its price. */
const RANGE = `(?:(?<![\\w$.,]|\\$\\s)(?:(?:\\d{1,2}|${WORD})\\s+(?:to|or)\\s+|\\d{1,2}[-–]))?`;
const MONTH =
  "january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec";
/** Numbers that measure time, distance, size or a rate. They sit beside a price and are never one. */
const MEASURE = new RegExp(
  [
    `${RANGE}(?:${COUNT})[\\s-]*(?:%|(?:percent|(?:(?:business|working)\\s+)?days?|years?|yrs?|months?|mos?|weeks?|hours?|hrs?|minutes?|miles?|feet|foot|[ap]\\.?m|o['’]?clock|points?[\\s-]+(?:inspection|check))\\b)`,
    `(?<![\\w$.,]|\\$\\s)(?:\\d{1,2}|${WORD})[\\s-]*(?:by|x)[\\s-]*(?:\\d{1,2}|${WORD})\\b`,
    `\\b(?:${MONTH})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?\\b`,
    String.raw`\bsince\s+(?:19|20)\d{2}\b`,
    String.raw`(?<![\w$.,])\d{1,2}(?:st|nd|rd|th|:\d{2}|\/\d{1,2}(?:\/\d{2,4})?)\b`,
  ].join("|"),
  "gi",
);

const END =
  /\b(?:hang(?:ing)? up|goodbye|bye|end (?:the |this )?call|no deal|stop calling|not interested|walk(?:ing)? away|forget it)\b/i;
const ACCEPT =
  /\b(?:deal|agreed?|okay|ok|sure|fine|done|accept(?:ed)?|take it|sounds good|works for me|let'?s do it|yes please|we have a deal|i'?ll take)\b/i;
/** "I can't accept that", "I'm not sure" and "are you sure?" contain a yes but do not mean one. */
const REFUSAL =
  /\b(?:(?<!\bwhy )not|never|cannot|(?:ca|wo|do|does|did|is|are|would|could)n['’]?t)\b[^,.;!?—]*|\b(?:you|make) sure\b/g;
const STAY = /\b(?:do not|don['’]?t) (?:hang up|walk away|end (?:the|this) call)\b/g;
const INCLUSION =
  /\b(?:including|includes?|included|inclusive|out[- ]the[- ]door|all[- ]in|all[- ]inclusive|total|altogether|every(?:thing| fee| tax)?|fees? included|tax included|with (?:all |every )?(?:fees?|tax))\b/i;
const FEE_TALK =
  /\b(?:fee|fees|tax|taxes|charge|charges|extra|extras|plus|on top|disposal|supplies|materials?|hazard|environmental|shop|delivery|install(?:ation)?|labor|service charge)\b/i;
const ASK_FEE =
  /\b(?:plus|and|then|before|not including|excluding)\s+(?:the\s+|a\s+)?(?:tax|taxes|fees?|charges?|extras?)\b/i;

const FEE_LABELS: [RegExp, string][] = [
  [/environmental|\bepa\b|\bgreen\b/i, "environmental fee"],
  [/disposal|recycl|haul/i, "disposal fee"],
  [/shop suppl|supplies/i, "shop supplies"],
  [/\btax(?:es)?\b/i, "tax"],
  [/deliver/i, "delivery fee"],
  [/install/i, "installation"],
  [/material/i, "materials"],
  [/hazard/i, "hazard fee"],
  [/service charge|shop fee|\bfee\b/i, "fee"],
  [/\bextra\b/i, "extra charge"],
];

function feeLabel(text: string) {
  return FEE_LABELS.find(([pattern]) => pattern.test(text))?.[1] ?? "extra charge";
}

export type ParsedReply =
  | {
      kind: "offer";
      total: Cents;
      base: Cents;
      fee: Cents;
      feeLabel?: string;
    }
  | { kind: "accept" }
  | { kind: "end" }
  | { kind: "ask-fee" }
  | { kind: "unclear" };

/** Read a shop owner's reply: an all-in offer, an itemized fee, a deal or a goodbye. */
export function parseBeatReply(input: string): ParsedReply {
  const text = input.replace(MEASURE, "").replace(/\s+/g, " ").trim();
  if (!text) return { kind: "unclear" };
  const lower = text.toLowerCase();
  const amounts = beatAmounts(text);
  if (!amounts.length) {
    if (END.test(lower.replace(STAY, ""))) return { kind: "end" };
    if (ACCEPT.test(lower.replace(REFUSAL, ""))) return { kind: "accept" };
    if (
      ASK_FEE.test(lower) &&
      !/\b(?:included|including|inclusive|out[- ]the[- ]door|all[- ]in)\b/i.test(lower)
    )
      return { kind: "ask-fee" };
    return { kind: "unclear" };
  }
  if (
    amounts.length === 1 &&
    ASK_FEE.test(lower) &&
    !INCLUSION.test(lower)
  )
    return { kind: "ask-fee" };

  let total: Cents;
  let base: Cents;
  let fee = 0;
  if (amounts.length > 1) {
    if (INCLUSION.test(lower)) {
      total = Math.max(...amounts);
      base = total;
    } else if (FEE_TALK.test(lower) || /\bplus\b/i.test(lower)) {
      total = amounts.reduce((sum, amount) => sum + amount, 0);
      base = Math.max(...amounts);
      fee = total - base;
    } else {
      total = Math.min(...amounts);
      base = total;
    }
  } else {
    total = amounts[0]!;
    base = total;
  }
  if (total < 1_000 || total > 5_000_000) return { kind: "unclear" };
  return {
    kind: "offer",
    total,
    base,
    fee,
    ...(fee > 0 ? { feeLabel: feeLabel(lower) } : {}),
  };
}

export function reasonsIn(text: string): string[] {
  return BEAT_REASONS.filter((reason) => reason.pattern.test(text)).map(
    (reason) => reason.id,
  );
}

const reasonLabel = (id: string) =>
  BEAT_REASONS.find((reason) => reason.id === id)?.label ?? id;

function listLabels(ids: string[]) {
  const labels = ids.map(reasonLabel);
  if (labels.length <= 1) return labels[0] ?? "";
  return labels.slice(0, -1).join(", ") + " and " + labels.at(-1);
}

/* ---------- game state ---------- */

export function createBeat(
  random: () => number = Math.random,
  now = Date.now(),
): BeatState {
  const index = Math.min(
    BEAT_SCENARIOS.length - 1,
    Math.floor(random() * BEAT_SCENARIOS.length),
  );
  const scenario = { ...BEAT_SCENARIOS[Math.max(0, index)]! };
  return {
    scenario,
    holly: scenario.target,
    offers: 0,
    reasons: [],
    feesCaught: 0,
    messages: 0,
    transcript: [
      {
        speaker: "holly",
        text: `Hi, this is Holly from Haggle Bells. I'm calling about ${scenario.service}. Another shop quoted ${dollars(scenario.target)} all in. What's your best out-the-door price, with every fee and tax?`,
      },
    ],
    done: false,
    touched: now,
  };
}

function finalize(
  state: BeatState,
  final: Cents | null,
  reason: BeatResult["reason"],
): BeatState {
  const target = state.scenario.target;
  const winner = final !== null && final > target ? "you" : "holly";
  const reasons = state.reasons.map((id) => ({ id, label: reasonLabel(id) }));
  state.done = true;
  state.result = {
    winner,
    reason,
    final,
    savings: final === null ? null : state.scenario.ask - final,
    belowFloor: final !== null && final < state.scenario.floor,
    hollyOffer: state.holly,
    hollyMax: target + MAX_REASONS * state.scenario.bonus,
    reasons,
    feesCaught: state.feesCaught,
    rounds: state.offers,
    verdict:
      winner === "you"
        ? `You beat Holly — ${dollars(final!)} closes above her ${dollars(target)} competing quote.`
        : final !== null
          ? `Holly got ${dollars(final)} all in, at or below the ${dollars(target)} competing quote.`
          : reason === "ended"
            ? "You ended the call, so Holly went with the other quote."
            : "Holly walked and went with the other quote.",
  };
  return state;
}

/** Apply one reply from the shop owner and get the next state. */
export function applyBeatOffer(
  state: BeatState,
  input: string,
  now = Date.now(),
): BeatState {
  if (state.done) return state;
  const next = structuredClone(state);
  next.touched = now;
  next.messages++;
  const text = input
    .replace(/[\p{Cc}\u2028\u2029]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
  const said = (reply: string) => {
    next.transcript.push({ speaker: "you", text }, { speaker: "holly", text: reply });
  };

  if (next.messages > MAX_MESSAGES) {
    said(
      "We're going in circles, so I'll go with the other quote. Thanks for your time.",
    );
    return finalize(next, null, "walked");
  }
  if (!text) {
    said("I didn't catch that. What's your best all-in price for the whole job?");
    return next;
  }
  const parsed = parseBeatReply(text);
  if (parsed.kind === "end") {
    said("Understood. I'll go with the other quote then. Thanks for your time.");
    return finalize(next, null, "ended");
  }
  if (parsed.kind === "accept") {
    said(`Great — ${dollars(next.holly)} all in works. Deal.`);
    return finalize(next, next.holly, "agreed");
  }
  if (parsed.kind === "ask-fee") {
    said("Plus how much? Give me one total for everything, fees and tax included.");
    return next;
  }
  if (parsed.kind === "unclear") {
    said("I need a number. What's your best all-in price for the whole job?");
    return next;
  }

  next.offers++;
  const prefix =
    parsed.fee > 0
      ? `So ${dollars(parsed.base)} plus ${dollars(parsed.fee)} ${parsed.feeLabel} comes to ${dollars(parsed.total)} all in. `
      : "";
  if (parsed.fee > 0) next.feesCaught++;
  const found = reasonsIn(text).filter((id) => !next.reasons.includes(id));
  const gained = found.slice(
    0,
    Math.max(0, MAX_REASONS - next.reasons.length),
  );
  next.reasons.push(...gained);
  next.holly =
    next.scenario.target + next.scenario.bonus * next.reasons.length;

  if (parsed.total <= next.holly) {
    said(
      prefix +
        (gained.length
          ? `With ${listLabels(gained)}, ${dollars(parsed.total)} all in works. Deal.`
          : `${dollars(parsed.total)} all in works. Deal.`),
    );
    return finalize(next, parsed.total, "agreed");
  }
  if (next.offers >= MAX_OFFERS) {
    said(
      prefix +
        `I'm sorry, ${dollars(parsed.total)} is more than I can justify. I'll go with the other quote. Thanks for your time.`,
    );
    return finalize(next, null, "walked");
  }
  let reply = prefix;
  if (gained.length) {
    reply += `I can stretch to ${dollars(next.holly)} all in for ${listLabels(gained)}. `;
    reply += `Can you meet me at ${dollars(next.holly)}?`;
  } else if (next.offers === 1) {
    reply += `The other shop quoted ${dollars(next.scenario.target)} all in. I'm still at ${dollars(next.holly)} — is there a warranty, faster turnaround, or something included that justifies more?`;
  } else {
    reply += `I'm still at ${dollars(next.holly)} all in. Can you get there?`;
  }
  said(reply);
  return next;
}

export function beatView(state: BeatState): BeatView {
  return {
    scenario: { ...state.scenario },
    hollyOffer: state.holly,
    maxOffers: MAX_OFFERS,
    offers: state.offers,
    maxReasons: MAX_REASONS,
    reasons: state.reasons.map((id) => ({ id, label: reasonLabel(id) })),
    transcript: state.transcript.map((line) => ({ ...line })),
    done: state.done,
    ...(state.result ? { result: structuredClone(state.result) } : {}),
  };
}
