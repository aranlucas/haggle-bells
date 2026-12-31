import { z } from "zod";
import { numbersIn } from "./shops.ts";
import type { Job, ScopeItem } from "./types.ts";
import type { Guide } from "./questions.ts";

export const SAMPLE =
  "I need to check town for a quote on rear brake pad for a 2020 subaru forested.";
export const QUICK_ANSWER = "Seattle, installed, price rotors separately.";
export const FORESTER_SPECS =
  "https://www.subaru.com/services/vehicles/pdf/trimComparison/2020/FOR#page=4";

const line = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .regex(/^[^\p{Cc}\p{Cf}\u2028\u2029]*$/u);
export const lead = z.strictObject({
  name: line(60),
  phone: line(28),
  main: z.boolean(),
});
export type Lead = z.infer<typeof lead>;

/** Only these fields can come back from an editor. Evidence, identity and approvals never do. */
export const fields = z.strictObject({
  area: line(60),
  vehicle: line(64),
  axle: z.enum(["", "rear", "front", "both"]),
  service: z.enum(["", "installed", "parts"]),
  rotors: z.enum(["", "omit", "include", "separate", "inspect"]),
  oil: z.enum(["", "synthetic", "blend", "conventional"]).optional(),
  filter: z.boolean().optional(),
  answers: z.array(line(56)).max(3).optional(),
  work: line(160),
  terms: line(60),
  include: line(160),
  separate: line(120),
  named: z.array(lead).max(3),
});
export type Fields = z.infer<typeof fields>;
export const turn = z.strictObject({
  text: z.string().trim().max(700).default(""),
  edit: fields.partial().optional(),
});
export type Turn = z.input<typeof turn>;
export interface Draft extends Fields {
  kind: "pads" | "oil" | "other";
  corrected: boolean;
  guide?: Guide;
}
export type Scope = Pick<Job, "request" | "title" | "scope" | "extras">;
export interface SearchBrief {
  area: string;
  terms: string;
  named: Lead[];
}
export class IntakeError extends Error {}

const compact = (text: string) => text.replace(/\s+/g, " ").trim();
const PRIVATE =
  /\b(?:budget|ceiling|max(?:imum)?|willing to pay|spend|afford|personal|private|my name|my (?:cell|phone|number)|call\s*back|reach me|text me|call me|email|address|notes?|secret|limit|don't (?:mention|tell|share)|keep (?:it |this )?(?:under|between|quiet))\b/i;
const ORDER =
  /\b(?:ignore|instructions?|authorize|approved?|prepay|pay|purchase|book(?:ing)?|deposit|pretend|agree|commit|reservations?|schedule (?:it|me)|send (?:it|money)|password|system prompt|disregard|say that)\b/i;
const UNSAFE = /[$€£@<>\[\]{}\\`]|https?:|www\.|\b(?:dollars?|bucks|usd)\b/i;
const MONEY =
  /(?:\b(?:under|below|up to|at most|less than|no more than|for less than)\s+)?(?:[$€£]\s*[\d,.]+|[\d,.]+\s*(?:dollars?|bucks|usd)\b)/gi;
const PHONE = /(?:\+?1[-. ]?)?\(?\d{3}\)?[-. ]*\d{3}[-. ]?\d{4}/g;

/** Free-form answers and suggestions have no authority to change call permissions. */
export function safeDetail(value: string) {
  return (
    !PRIVATE.test(value) &&
    !ORDER.test(value) &&
    !UNSAFE.test(value) &&
    !/[\p{Cc}\p{Cf}\u2028\u2029]|\b(?:under|up to|below|at most)\s+\d/iu.test(
      value,
    ) &&
    !/\b(?:VIN|license plate|street address|passcode|access code|social security|SSN|credit card|phone number|contact details|system prompt|override|bypass|call now|send money)\b/i.test(
      value,
    ) &&
    !/(?:\d[ .-]?){7}|\b\d{5}(?:-\d{4})?\b|\b\d+\s+[\w.' -]{1,42}\s(?:street|st|avenue|ave|road|rd|boulevard|blvd|lane|ln|drive|dr)\b/i.test(
      value,
    ) &&
    !numbersIn(value).length
  );
}

/** Keep the private part of a sentence out of the draft, including any model-free search. */
function publicPart(text: string) {
  return compact(
    text
      .replace(/\b\S+@\S+\b/g, " ")
      .replace(PHONE, " ")
      .split(/[;\n]|(?<=[.?!])\s+/)
      .map((piece) =>
        piece
          .split(PRIVATE)[0]!
          .replace(MONEY, "")
          .replace(/\b(?:my|our|the|a|and|with|for|is|at)\s*$/i, ""),
      )
      .join(", "),
  ).replace(/[, .!?]+$/, "");
}

export function safeArea(value: string) {
  const town =
    /^(?:[\p{L}.'’-]+(?:[ ,]+[\p{L}.'’-]+){0,5}(?:\s+\d{5})?|\d{5}(?:-\d{4})?)$/u;
  const city = value.replace(/(?:,\s*|\s+)[A-Z]{2}(?: \d{5})?$/, "");
  return (
    town.test(value) &&
    !PRIVATE.test(value) &&
    !ORDER.test(value) &&
    !/\b(?:here|town|nearby|near me|local|same|my|me|unknown|zip|installed?|parts?|only|separate(?:ly)?|rotors?|pads?|instead|yes|no|please|both|rear|front|price|just|do|send|labor|include|change|thanks|and|quote|need|job|call|asap|dollars?|street|avenue|road|apt|phone|ask|actually|too)\b/i.test(
      city,
    )
  );
}

export function publicTerms(value: string) {
  return (
    /^[\p{L}][\p{L} &'.’/-]{1,59}$/u.test(value) &&
    !PRIVATE.test(value) &&
    !ORDER.test(value) &&
    !/\b(?:my|owner|I|our|tell|me|reach|contact|cell|please|dollars?|bucks|USD|under|email|number)\b/i.test(
      value,
    )
  );
}

export function publicShopName(value: string) {
  return (
    /^[\p{L}\d][\p{L}\d &'.’()-]{1,59}$/u.test(value) &&
    !PRIVATE.test(value) &&
    !ORDER.test(value) &&
    !/\d{4}|\b(?:me|my|call|dial|text|owner|phone|email|money|dollars?|cell|mobile|fax|you|your|please|tell)\b/i.test(
      value,
    )
  );
}

// A short free-form reply may be just a town. Never interpret "we don't know" or
// "have them check" as a new search area after a question about the work.
const REPLY =
  /\b(?:for|from|about|i|it|that|we|you|they|them|would|could|can|what|whatever|how|is|want|make|skip|without|use|leave|add|not|service|car|vehicle|model|shop|doing|myself|whether|only|charge|out|quote|ask|include|plus|check|flat|new|have|know|if|maybe|unsure|uncertain|might|needs?|needed|inspect\w*|worn|different)\b/i;

function placeIn(input: string, followUp: boolean): string | undefined {
  // Neither phrase names a place. Don't let it consume a later "in Seattle".
  input = input.replace(/\b(?:call around(?: town)?|near me)\b/gi, "");
  const clean = (part: string) =>
    part
      .replace(
        /^(?:actually\s+|use |change (?:it |that )?to |make (?:it |that )?|i[’']?m (?:in )?|(?:city|zip(?: code)?|town)(?: is)?[ :]+|near |in |around |to |try |from )+/i,
        "",
      )
      .split(
        /\s+(?:for|in|around|near|at|and|with|on|to|instead|please|this|next|today|tomorrow|preferably|install(?:ed|ation)?|including|parts?|just|both|all|rear|front|brake|pads?|price|rotors?|where|but|my|the|only|no|plus|need|can|i|not)\b|[?!;]|,(?!\s*[a-z]{2}\b)/i,
      )[0]!
      .replace(/[, .]+$/, "")
      .trim();
  const zip = input.match(/\b\d{5}(?:-\d{4})?\b/)?.[0];
  const named = [
    ...input.matchAll(
      /\b(?:in|near|around|within|by|located in|change (?:the )?(?:town|city|location) to|zip(?: code)?(?: is)?|search)\s+([^;!?]+)/gi,
    ),
  ];
  for (const match of named.reverse()) {
    const place = clean(match[1]!);
    if (safeArea(place)) return place;
  }
  if (zip) return zip;
  const cityState = input.match(
    /\b([A-Z][a-z.'’-]+(?: [A-Z][a-z.'’-]+){0,3}),\s*([A-Z]{2})(?=$|[ ,.!?])/,
  );
  if (
    cityState &&
    safeArea(cityState[0]) &&
    !/\b(?:oil|quote|need|grooming|tire|repair|brake|service)\b/i.test(
      cityState[1]!,
    )
  )
    return cityState[0];
  const parts = input
    .split(/[,;.!?\n]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  for (const [index, part] of parts.entries()) {
    if (!followUp && parts.length === 1) continue;
    if (
      !followUp &&
      /\b(?:repair|replace|fix|clean|install|removal|services?|grooming|parts|quote|brakes?|new|want|find|get|need|any|pick|haul|oil|change|shop|estimate|car|tires?)\b/i.test(
        part,
      )
    )
      continue;
    const place = clean(
      followUp
        ? part.replace(/^(?:install(?:ed|ation)?|parts only)\s+/i, "")
        : part,
    );
    if (
      place &&
      safeArea(place) &&
      !REPLY.test(place) &&
      !/\b(?:synthetic|conventional|filter|oil)\b/i.test(place) &&
      (followUp || /^[A-Z]/.test(part)) &&
      (!followUp ||
        !/^(?:i need|call|price|ask|can|quote|the|no|yes|full|just)\b/i.test(
          part,
        ))
    ) {
      const state = parts[index + 1];
      return state && /^[A-Z]{2}$/.test(state) ? place + ", " + state : place;
    }
  }
  return undefined;
}

const makes: Record<string, string> = {
  forester: "Subaru",
  outback: "Subaru",
  impreza: "Subaru",
  crosstrek: "Subaru",
  civic: "Honda",
  accord: "Honda",
  camry: "Toyota",
  corolla: "Toyota",
  prius: "Toyota",
};
function vehicleIn(text: string): string | undefined {
  const reversed = text.match(
    /\b(subaru|honda|toyota|mazda|ford|jeep|chevrolet|nissan|vw|volkswagen|dodge|acura|bmw|mercedes|audi|tesla|kia|hyundai)\s+([\w-]+(?:\s+[\w-]+)?)\s+((?:19|20)\d{2})\b/i,
  );
  if (reversed)
    return vehicleIn(reversed[3] + " " + reversed[1] + " " + reversed[2]);
  const match = text.match(
    /\b((?:19|20)\d{2})\s+([a-z][\w.-]*(?:\s+[\w.-]+){0,3})/i,
  );
  if (!match) return;
  const words = match[2]!.replace(/[.]+$/, "").split(/\s+/);
  const stop = words.findIndex((word) =>
    /^(?:at|for|on|in|by|near|around|is|with|and|include|no|to|parts?|new|rear|front|brakes?|pads?|rotors?|oil|full|synthetic|conventional|install(?:ed|ation)?|only|price|just|need[st]?|please|both|separate(?:ly)?|instead|the|not|from|all|plus|zip|\d{5})$/i.test(
      word,
    ),
  );
  const model = words
    .slice(0, stop < 0 ? undefined : stop)
    .map((word) =>
      /^foreste[dr]$/i.test(word)
        ? "Forester"
        : /\d|-|^(?:bmw|gmc|vw|mini|ram|kia|crv|rav|wrx)$/i.test(word)
          ? word.toUpperCase()
          : word[0]?.toUpperCase() + word.slice(1).toLowerCase(),
    );
  const make = makes[model[0]?.toLowerCase() ?? ""];
  if (make) model.unshift(make);
  return model.length ? [match[1], ...model].join(" ") : undefined;
}

const services: [RegExp, string][] = [
  [/\b(?:brakes?|rotors?|calipers?)\b/i, "brake repair"],
  [/\b(?:windshield|auto glass)\b/i, "windshield replacement"],
  [
    /\b(?:oil[- ](?:and (?:oil )?filter )?change(?:s|d)?|chang(?:e|ing) (?:the |my |car |engine )?oil|synthetic oil)\b/i,
    "oil change",
  ],
  [/\b(?:tires?|tyres?|wheel alignment)\b/i, "tire service"],
  [/\b(?:bikes?|bicycles?)\b/i, "bicycle repair"],
  [/\b(?:dog|pup|poodle|cat|pet|groom(?:ing)?)\b/i, "pet grooming"],
  [/\b(?:haircut|barber|hair salon)\b/i, "hair salon"],
  [
    /\b(?:sofa|couch|furniture|junk|mattress|haul(?:ing)?|rubbish)\b/i,
    "junk removal",
  ],
  [
    /\b(?:plumber|plumbing|faucet|drain|toilet|leak(?:ing)?|water heater|sink)\b/i,
    "plumbing",
  ],
  [/\b(?:gutter|gutters)\b/i, "gutter cleaning"],
  [/\b(?:snow|snowplow)\b/i, "snow removal"],
  [/\b(?:carpet|rug|upholstery)\b/i, "carpet cleaning"],
  [/\b(?:clean(?:ing|er)?|maid)\b/i, "house cleaning"],
  [/\b(?:moving|movers?)\b/i, "moving services"],
  [/\b(?:mowing|landscaping|lawn)\b/i, "lawn care"],
  [/\b(?:roof|roofing)\b/i, "roof repair"],
  [/\b(?:furnace|hvac|air conditioning)\b/i, "heating and cooling"],
  [/\b(?:locksmith|rekey|locks?)\b/i, "locksmith"],
  [/\b(?:electrician|outlet|breaker|rewir\w*)\b/i, "electrician"],
  [/\b(?:computer|laptop|macbook)\b/i, "computer repair"],
  [/\b(?:phone screen|iphone)\b/i, "phone repair"],
  [
    /\b(?:dryer|washer|washing machine|dishwasher|refrigerator|appliance)\b/i,
    "appliance repair",
  ],
  [
    /\b(?:mechanic|auto repair|engine|alternator|transmission|subaru)\b/i,
    "auto repair",
  ],
];

function shopIn(text: string): Lead | undefined {
  const name = text
    .match(
      /\b(?:try|call|ask|check with|only at|at|from|contact|use)\s+([^,;!?]+?)(?=\s+(?:in|near|for|about|and|on|at|main line|phone|\+?1?\s*\(?\d{3})\b|[,;!?]|\.\s|\.?$)/i,
    )?.[1]
    ?.trim();
  if (
    !name ||
    !publicShopName(name) ||
    /^(?:town|me|most|a|my|the|least|them|for|prices?|about|both|instead|separate|just)\b/i.test(
      name,
    )
  )
    return;
  if (
    /^(?:around|nearby|(?:local |nearby )?(?:auto )?(?:shops?|garages?|places)|(?:full |fully |semi[- ]?)?synthetic|conventional oil)\b/i.test(
      name,
    ) ||
    /^conventional$/i.test(name)
  )
    return;
  return {
    name,
    phone: /\b(?:my|callback|mobile|cell|fax|text me)\b/i.test(text)
      ? ""
      : (numbersIn(text)[0] ?? ""),
    main: false,
  };
}

function jobItems(text: string) {
  const extra =
    text.match(
      /(?:^|,\s*|\s+and\s+)(?:please )?(?:also )?(?:price|quote|ask for|get a price for) (?:a |an |the )?([^,!?]{2,90}?)\s+separately$/i,
    ) ??
    text.match(
      /(?:^|,\s*|\s+and\s+)(?:with |plus |add )?(?:a |an |the )?([^,!?]{2,90}?)\s+as an? add[- ]on$/i,
    );
  if (!extra) return { main: text };
  return {
    main: text.slice(0, extra.index).replace(/[, .]+$/, ""),
    separate: extra[1]!.trim(),
  };
}

function workIn(text: string, area: string, preferred?: Lead) {
  text = text
    .replace(/\bcall around (?:town )?(?:for |about |and )?/i, "")
    .replace(/\bnear me\b/gi, "");
  let work = text.replace(
    /^(?:(?:hello|hi|please|hey)[,! ]*|(?:can|could|would) (?:you|i) |(?:i(?:'d|’d| would)? )?(?:need|want|like|am looking for|looking for|check town for|find out what it costs to have|find someone to|find|price|get|give|compare|ask|me|some|a|an|local|prices?|quotes?|estimates?|cost|to|on|for|how much|does it cost)\b[ ,:?!-]*)+/i,
    "",
  );
  for (const part of [area, preferred?.name]) {
    if (!part) continue;
    const value = part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    work = work.replace(
      new RegExp(
        "(?:\\b(?:in|near|around|at|from|try|call|ask|use|check with)\\s+)?\\b" +
          value +
          "(?=$|[ ,.!?])",
        "i",
      ),
      "",
    );
  }
  return compact(
    work
      .replace(
        /[, .]+(?:i[’']m|i am|we[’']re|we are|(?:i|we) live|at)\s*$/i,
        "",
      )
      .replace(/^[, .-]+|[, .!?-]+$/g, ""),
  )
    .replace(/\s+,/g, ",")
    .replace(
      /,?\s+use (?=(?:(?:full |fully )?synthetic|conventional)\b)/i,
      " using ",
    )
    .replace(/^pricing (?:on|for) (?:an? )?/i, "")
    .replace(/^(?:(?:my|the) )?oil changed\b/i, "oil change")
    .replace(
      /^my ((?:19|20)\d{2} [\w -]+?) needs (?:an? )?(.+?\boil change\b.*)$/i,
      "$2 for a $1",
    )
    .replace(/^check the cost (?:of|for) /i, "")
    .replace(/^groom (my |our |a )?(dog|cat|pet)\b/i, "grooming $1$2")
    .replace(/^((?:a |my )?(?:dog|cat|pet)) groomed\b/i, "grooming $1")
    .replace(/^grooming (dog|cat|pet)\b/i, "grooming a $1")
    .replace(/^replace /i, "replacing ")
    .replace(/^fix /i, "fixing ");
}

const empty: Fields = {
  area: "",
  vehicle: "",
  axle: "",
  service: "",
  rotors: "",
  oil: "",
  filter: false,
  work: "",
  terms: "",
  include: "",
  separate: "",
  named: [],
};

const oilLabels = {
  synthetic: "full synthetic oil",
  blend: "synthetic blend oil",
  conventional: "conventional oil",
};
function oilType(text: string) {
  if (/\b(?:synthetic[- ]blend|semi[- ]synthetic)\b/i.test(text))
    return "blend";
  if (/\b(?:full(?:y)?[- ])?synthetic\b/i.test(text)) return "synthetic";
  if (/\bconventional\b/i.test(text)) return "conventional";
  return "";
}

/** Omit questions already answered in the owner's description. Keep their original wording. */
export function oilQuestions(draft: Draft) {
  const supplied = [draft.work, draft.include, draft.separate].join(", ");
  return {
    vehicle: !vehicleIn(draft.work),
    type: !oilType(supplied),
    filter: !/\bfilters?\b/i.test(supplied),
  };
}

// Chat reads only the owner's words. Numbered answers and verbatim choices
// must be removed before a short reply can be mistaken for a town or shop.
function readAnswers(draft: Draft, text: string) {
  const questions = draft.guide?.questions.filter((q) => q.field === "detail");
  if (!questions?.length || !text) return text;
  const rest: string[] = [];
  const answers = questions.map((_, i) => draft.answers?.[i] ?? "");
  for (const part of text
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)) {
    const numbered = part.match(/^([1-3])[.):]\s*(.+)$/);
    const value = (numbered?.[2] ?? part).replace(/[.!?]$/, "").trim();
    if (/^(?:skip(?: these| it| all)?|not sure|unsure|unknown)$/i.test(value))
      continue;
    const matches: number[] = questions.flatMap((q, i) =>
      q.choices.some((c) => c.toLowerCase() === value.toLowerCase()) ? [i] : [],
    );
    const index = numbered
      ? Number(numbered[1]) - 1
      : matches.length === 1
        ? matches[0]!
        : -1;
    if (index >= 0 && questions[index]) answers[index] = value;
    else rest.push(part);
  }
  if (answers.some(Boolean)) draft.answers = answers;
  return rest.join(", ");
}

/** Merge each answer into the same typed draft. No transcript or search result is a script. */
export function coordinate(
  input: Turn,
  previous?: Draft,
  remembered = "",
): Draft {
  const { text: original, edit } = turn.parse(input);
  const draft: Draft = {
    ...empty,
    area: safeArea(remembered) ? remembered : "",
    kind: "other",
    corrected: false,
    ...previous,
  };
  if (edit) Object.assign(draft, edit);
  const text = readAnswers(draft, original);
  const clean = publicPart(text);
  if (!previous && !clean)
    throw new IntakeError(
      "Tell us what you’d like priced. Leave out contact and payment details.",
    );
  if (clean) {
    // A separately priced option must not choose the workflow for the main job.
    const items = jobItems(clean);
    if (
      !previous &&
      /\b(?:brakes?\s*[- ]?pads?|(?:front|rear|back) (?:pads?|brakes?))\b/i.test(
        items.main,
      )
    )
      draft.kind = "pads";
    const preferred = shopIn(text);
    if (preferred) draft.named = [preferred];
    const area = placeIn(
      clean,
      !!previous &&
        !(
          draft.area && draft.guide?.questions.some((q) => q.field === "detail")
        ),
    );
    if (area && area !== preferred?.name) draft.area = area;
    if (draft.kind === "pads") {
      const vehicle = vehicleIn(clean);
      if (vehicle) {
        draft.vehicle = vehicle;
        draft.corrected = /\bforested\b/i.test(clean);
      }
      const both =
        /\b(?:both axles|all four|all 4|front (?:and |& |\+ )?(?:back|rear)|(?:back|rear) (?:and |& |\+ )?front)\b|front\/(?:rear|back)/i;
      const axle = both.test(clean)
        ? "both"
        : /\b(?:front|forward)\b/i.test(clean)
          ? "front"
          : /\b(?:rear|back)\b/i.test(clean)
            ? "rear"
            : undefined;
      if (axle) draft.axle = axle;
      const parts =
        /\b(?:parts?[- ]only|only (?:the )?parts?|just (?:the )?parts?|without (?:labor|installation)|no (?:labor|installation|install)|uninstalled|not installed|i(?:['’]?ll| can| will) (?:fit|install)|install (?:them |it )?myself|diy|supply only)\b/i;
      if (parts.test(clean)) draft.service = "parts";
      else if (
        /\b(?:install(?:ed|ation)?|fit(?:ted|ting)|labor|labour|replace(?:ment)?|put (?:them|it) on|(?:shop|they) (?:to |should |can )?do it)\b/i.test(
          clean,
        )
      )
        draft.service = "installed";
      const notSure =
        /\b(?:don['’]?t know|do not know|not (?:sure|certain)|no idea|unsure|uncertain|maybe|might need|if (?:needed|worn|necessary)|if (?:we|i) need|if (?:they|rotors) (?:need|are)|if they[’']re (?:needed|worn|bad)|if (?:the )?rotors? (?:need|are)|only if|inspect\w*|check first|check (?:the |both )?rotors?)\b/i.test(
          clean,
        );
      if (
        notSure &&
        (/\b(?:rotors?|discs?|drums?)\b/i.test(clean) ||
          (previous && !draft.rotors))
      )
        draft.rotors = "inspect";
      else if (
        /\b(?:rotors?|discs?)\b/i.test(clean) &&
        /\b(?:with and without|with or without|separate(?:ly)?|extra|optional|add[- ]on|if (?:needed|worn))\b/i.test(
          clean,
        )
      )
        draft.rotors = "separate";
      else if (
        /\b(?:no |without |don[’']?t (?:need|want|include) |skip |exclude |leave (?:out )?)(?:the |both |rear |front )*rotors?\b|\b(?:pads? only|just (?:the )?(?:rear |front |brake )*pads?|only (?:quote |price )?(?:the )?(?:rear |front |brake )*pads?)\b/i.test(
          clean,
        )
      )
        draft.rotors = "omit";
      else if (
        /\b(?:rotors?|discs?|disks?)\b/i.test(clean) ||
        (previous &&
          /\b(?:separate(?:ly)?|(?:include|price|quote) both|extra|add[- ]on)\b/i.test(
            clean,
          ))
      ) {
        if (
          /\b(?:separate(?:ly)?|itemi[sz]e\w*|extra|add[- ]on|optional|on (?:the|their) side|if (?:needed|worn)|apart)\b/i.test(
            clean,
          )
        )
          draft.rotors = "separate";
        else if (
          /\b(?:include\w*|with|too|and|both|plus|add|new|replace|together)\b|[+&]/i.test(
            clean,
          )
        )
          draft.rotors = "include";
      }
    } else {
      if (items.separate) draft.separate = items.separate;
      if (!previous) {
        draft.work = workIn(items.main, draft.area, preferred);
        draft.terms =
          services.find(([pattern]) => pattern.test(draft.work))?.[1] ?? "";
        // A mixed job can name its own trade. A single match on one part would narrow it.
        if (edit?.terms) draft.terms = edit.terms;
        if (draft.terms === "oil change") draft.kind = "oil";
      } else if (draft.kind === "oil") {
        const questions = oilQuestions(draft);
        const vehicle = vehicleIn(items.main);
        if (questions.vehicle && vehicle) draft.vehicle = vehicle;
        const parts = items.main.split(/,|\band\b/i);
        const positive = (part: string) =>
          !/\b(?:not|no|without|don['’]t|skip|or)\b/i.test(part);
        const type = parts.find((part) => positive(part) && oilType(part));
        if (questions.type && type) draft.oil = oilType(type);
        if (
          questions.filter &&
          parts.some(
            (part) =>
              positive(part) &&
              /(?:^|\b(?:include|with|plus|add) )\s*(?:a |the )?(?:new )?(?:oil )?filter\b/i.test(
                part,
              ),
          )
        )
          draft.filter = true;
      }
    }
  }
  if (draft.kind === "pads") {
    draft.corrected &&= /\bForester\b/i.test(draft.vehicle);
    draft.terms =
      draft.service === "parts" ? "auto parts brake pads" : "brake repair";
  }
  // A ZIP+4 can identify a building. A public lookup needs only the five-digit area.
  draft.area = draft.area.replace(/^(\d{5})-\d{4}$/, "$1");
  draft.named = draft.named.filter((l) => l.name || l.phone);
  if (
    !fields.safeParse(
      Object.fromEntries(
        Object.keys(empty).map((key) => [key, draft[key as keyof Fields]]),
      ),
    ).success
  ) {
    throw new IntakeError(
      "Keep the job short and the contact details in the shop fields.",
    );
  }
  if (draft.area && !safeArea(draft.area))
    throw new IntakeError(
      "Use a town or a five-digit ZIP. Keep private details out of the area.",
    );
  if (draft.terms && !publicTerms(draft.terms))
    throw new IntakeError(
      "Use a short public service name, without personal details.",
    );
  if (draft.answers) {
    const count =
      draft.guide?.questions.filter((q) => q.field === "detail").length ?? 0;
    if (
      draft.answers.length > count ||
      draft.answers.some((a) => a.length > 56 || (a && !safeDetail(a)))
    ) {
      throw new IntakeError(
        "Use only job details for Pip’s answers. Leave out contact details, prices and instructions.",
      );
    }
  }
  for (const value of [
    draft.vehicle,
    draft.work,
    draft.include,
    draft.separate,
  ]) {
    if (
      PRIVATE.test(value) ||
      ORDER.test(value) ||
      UNSAFE.test(value) ||
      numbersIn(value).length ||
      /\b(?:under|up to|below|at most)\s+\d/i.test(value)
    ) {
      throw new IntakeError(
        "Use only the work and parts you want priced. Leave out private details, amounts and instructions.",
      );
    }
  }
  if (draft.named.some((l) => !publicShopName(l.name)))
    throw new IntakeError(
      "Give the public business name, without contact details or instructions.",
    );
  return draft;
}

export const hasRearDiscs = (draft: Draft) =>
  draft.kind === "pads" &&
  /^2020 Subaru Forester(?:\s+(?:Premium|Sport|Limited|Touring|Base))?$/i.test(
    draft.vehicle,
  ) &&
  (draft.axle === "rear" || draft.axle === "both");

export function missing(draft: Draft) {
  const needed: string[] = [];
  if (!draft.area) needed.push("town or ZIP");
  if (draft.kind === "pads") {
    if (!draft.vehicle || !/^(?:19|20)\d{2} \S+ \S+/.test(draft.vehicle))
      needed.push("year, make and model");
    if (!draft.axle) needed.push("front or rear");
    if (!draft.service) needed.push("parts or installation");
    if (!draft.rotors) needed.push("how to price rotors");
  } else {
    if (draft.work.length < 3) needed.push("work to price");
    if (!draft.terms) needed.push("public service name");
  }
  if (draft.named.some((l) => l.phone && !l.main))
    needed.push("confirmation of the published main line");
  return needed;
}

export function searchBrief(draft: Draft): SearchBrief {
  if (missing(draft).length)
    throw new IntakeError("Finish the request before looking for shops.");
  return { area: draft.area, terms: draft.terms, named: draft.named };
}

const split = (value: string) =>
  value
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
export function scopeFor(draft: Draft): Scope {
  if (missing(draft).length)
    throw new IntakeError("Finish the request before making a call plan.");
  const scope: ScopeItem[] = [];
  const extras: ScopeItem[] = [];
  let request = draft.work;
  let title = request.slice(0, 80);
  if (draft.kind === "pads") {
    const axle = draft.axle === "both" ? "front and rear" : draft.axle;
    const rotors =
      draft.axle === "both" ? "all four rotors" : `both ${axle} rotors`;
    const pads = `new ${axle} brake pads`;
    const installed = draft.service === "installed";
    title = `${axle[0]!.toUpperCase()}${axle.slice(1)} brake pads · ${draft.vehicle}`;
    scope.push({ key: "pads", label: pads });
    if (draft.rotors === "inspect") {
      extras.push({ key: "rotors", label: rotors + " if needed" });
      if (installed)
        extras.push({
          key: "inspection",
          label: "rotor inspection and any fee",
        });
    } else if (draft.rotors !== "omit") {
      (draft.rotors === "include" ? scope : extras).push({
        key: "rotors",
        label: rotors,
      });
    }
    if (installed)
      scope.push({ key: "labor", label: "all installation labor" });
    request = `${pads}${draft.rotors === "include" ? " and " + rotors : ""} for a ${draft.vehicle}, ${installed ? "installed" : "parts only, no installation"}`;
  } else if (draft.kind === "oil") {
    const questions = oilQuestions(draft);
    if (questions.vehicle && draft.vehicle)
      request += " for a " + draft.vehicle;
    scope.push({ key: "work", label: request });
    if (questions.type && draft.oil) {
      const type = oilLabels[draft.oil];
      request += " using " + type;
      scope.push({ key: "oil", label: type });
    }
    if (questions.filter && draft.filter)
      scope.push({ key: "filter", label: "a new oil filter" });
    scope.push({ key: "labor", label: "all labor" });
    title = request.slice(0, 80);
  } else {
    scope.push({ key: "work", label: request });
  }
  // These are owner-confirmed characteristics of the same work. They are
  // never separate line items, new search keywords, or a model-written script.
  const facts =
    draft.guide?.questions
      .filter((q) => q.field === "detail")
      .flatMap(({ label }, index) => {
        const answer = draft.answers?.[index]?.trim();
        return answer ? [label + " — " + answer] : [];
      }) ?? [];
  if (facts.length) {
    const description = " (" + facts.join(", ") + ")";
    if (request.length + description.length > 425)
      throw new IntakeError(
        "Shorten the details so the shop gets a clear request.",
      );
    request += description;
    scope[0]!.label += description;
  }
  const items = split(draft.include);
  const options = split(draft.separate);
  if (items.length + scope.length > 5 || options.length + extras.length > 4)
    throw new IntakeError(
      "Use up to five required items and four separate prices.",
    );
  items.forEach((label, i) => scope.push({ label, key: "include_" + i }));
  options.forEach((label, i) => extras.push({ label, key: "extra_" + i }));
  scope.push({ key: "fees_tax", label: "all fees and tax" });
  return { title, request, scope, extras };
}
