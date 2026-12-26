/** Money is whole cents everywhere. Phone transcripts mix "$240" with "two hundred forty dollars". */
export type Cents = number;

const UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const CURRENCY = new Set(["dollars", "dollar", "bucks"]);

const DIGITS = /\$\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{2}))?(?!\d)|\b(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{2}))?\s?(?:dollars|bucks)\b/gi;

function spoken(words: string[]): number | undefined {
  let total = 0;
  let group = 0;
  let seen = false;

  for (const word of words) {
    const unit = UNITS[word];
    const ten = TENS[word];

    if (unit !== undefined || ten !== undefined) {
      const value = unit ?? ten ?? 0;
      // "one eighty nine" means 189: a second number that does not fit under the first shifts it.
      const fits = group % 100 === 0 || (group % 10 === 0 && group % 100 >= 20 && value < 10);
      group = fits ? group + value : group * 100 + value;
      seen = true;
    } else if (word === "hundred") {
      group = (group || 1) * 100;
      seen = true;
    } else if (word === "thousand") {
      total += (group || 1) * 1000;
      group = 0;
      seen = true;
    } else if (word !== "and" && word !== "a") {
      return undefined;
    }
  }

  return seen ? total + group : undefined;
}

/** Every dollar amount in a piece of speech, in order, without duplicates. */
export function amountsIn(text: string): Cents[] {
  const found: { at: number; cents: Cents }[] = [];

  for (const match of text.matchAll(DIGITS)) {
    const whole = (match[1] ?? match[3] ?? "").replaceAll(",", "");
    found.push({ at: match.index, cents: Number(whole) * 100 + Number(match[2] ?? match[4] ?? 0) });
  }

  const words = [...text.toLowerCase().matchAll(/[a-z]+/g)].map((m) => ({ word: m[0], at: m.index }));

  for (let end = 0; end < words.length; end += 1) {
    if (!CURRENCY.has(words[end]?.word ?? "")) {
      continue;
    }

    let start = end;
    const isNumber = (word: string) =>
      word in UNITS || word in TENS || word === "hundred" || word === "thousand" || word === "and";

    while (start > 0 && isNumber(words[start - 1]?.word ?? "")) {
      start -= 1;
    }

    // "fees and two hundred dollars": a leading "and" belongs to the sentence.
    while (words[start]?.word === "and") {
      start += 1;
    }

    const value = spoken(words.slice(start, end).map((w) => w.word));

    if (value !== undefined) {
      found.push({ at: words[start]?.at ?? 0, cents: value * 100 });
    }
  }

  return [...new Set(found.sort((a, b) => a.at - b.at).map((f) => f.cents))];
}

const HEDGE =
  /\b(about|around|roughly|approximately|approx|starting|starts|from|depends|depending|estimate|estimated|ballpark|between|or so|up to|at least|minimum|maybe|probably)\b|\d\s?-\s?\$?\d/i;

/** One amount and no hedging words, or it is not a price anyone can hold the business to. */
export function firmAmount(text: string | undefined): Cents | undefined {
  if (!text || HEDGE.test(text)) {
    return undefined;
  }

  const amounts = amountsIn(text);

  return amounts.length === 1 ? amounts[0] : undefined;
}

export function dollars(cents: Cents): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100).toLocaleString("en-US");

  return `${sign}$${whole}${abs % 100 ? `.${String(abs % 100).padStart(2, "0")}` : ""}`;
}
