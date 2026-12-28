import type { SearchBrief } from "./intake.ts";
import type { Research } from "./shortlist.ts";
import { dollars } from "./money.ts";
import { firstName, readable } from "./plan.ts";
import type {
  Business,
  Caller,
  CallPlan,
  CallResult,
  Job,
  Line,
} from "./types.ts";

export const brakeScope: Job["scope"] = [
  { key: "pads", label: "new pads, front and rear" },
  { key: "labor", label: "all labor" },
  { key: "fees_tax", label: "shop fees and sales tax" },
];

export const brakeExtras: NonNullable<Job["extras"]> = [
  { key: "front_only", label: "the front pads alone" },
  { key: "rear_only", label: "the rear pads alone" },
  { key: "rotors", label: "new rotors, if they turn out to be worn" },
  { key: "warranty", label: "the warranty on parts and labor" },
];

/** Stands in for the owner's own line. Real calls refuse it. */
export const PRACTICE_CALLBACK = "+12065550100";

/** Everything below is made up. Numbers use the 555-01xx range set aside for fiction. */
export const practiceJob: Job = {
  id: "practice",
  title: "Brake pads, 2020 Subaru Forester",
  request:
    "new front and rear brake pads, installed, on a 2020 Subaru Forester",
  scope: brakeScope,
  extras: brakeExtras,
  caller: "Sam Rivera",
  callback: PRACTICE_CALLBACK,
  ceiling: 70_000,
};

export type ShopResponse = (
  business: Business,
  signal?: AbortSignal,
) => Promise<PracticeScript>;

export interface PracticeScript {
  callback?: string;
  base: number;
  fee?: { label: string; cents: number };
  hidden?: { label: string; cents: number };
  floor: number;
  pry?: boolean;
  slot?: string;
  inspection?: string;
  grumble: string;
  extras: Record<string, string>;
}

export const practiceBusinesses: Business[] = [
  {
    id: "dancers",
    name: "Brake Dancers",
    phone: "+12065550111",
    line: "business_main",
  },
  {
    id: "grinch",
    name: "The Grinding Grinch",
    phone: "+12065550122",
    line: "business_main",
  },
  {
    id: "sleigh",
    name: "Sleigh Stoppers",
    phone: "+12065550133",
    line: "business_main",
  },
];

/** The practice catalog is data, never a fallback for failed web research. */
export function practiceResearch(brief: SearchBrief): Research {
  const names = /\bbrakes?\b/i.test(brief.terms)
    ? practiceBusinesses.map((b) => b.name)
    : /\boil\b/i.test(brief.terms)
      ? ["Holly Motor Oil", "North Pole Lube", "Evergreen Auto Care"]
      : /\b(?:auto|tires?)\b/i.test(brief.terms)
        ? ["Holly Garage", "Sleigh Service", "Evergreen Auto Care"]
        : /\bgrooming\b/i.test(brief.terms)
          ? ["Holly Paws", "The Merry Groomer", "North Star Pets"]
          : ["Holly & Co.", "The Snow Day Crew", "North Star Works"];
  const checkedAt = new Date().toISOString();
  const shops = practiceBusinesses.map((business, index): Business => ({
    ...business,
    id: "sample" + index,
    name: names[index]!,
    source: "Fictional shop listing",
    evidence: {
      kind: "fixture",
      reason: `${brief.terms[0]!.toUpperCase() + brief.terms.slice(1)} · ${brief.area} · ${["Service desk", "Local branch", "Main office"][index]}`,
    },
  }));
  const selected = brief.named.length
    ? shops.filter((shop) =>
        brief.named.some(
          (n) => n.name.toLowerCase() === shop.name.toLowerCase() && !n.phone,
        ),
      )
    : shops;
  return {
    mode: "fixture",
    checkedAt,
    shops: selected,
    skipped: [
      {
        site: "Mistletoe Directory",
        reason: "Fictional directory. No shop page to verify.",
      },
    ],
    ...(!selected.length
      ? {
          issue:
            "Offline practice only uses fictional shops. Remove the named business to try the sample calls.",
        }
      : {}),
  };
}

const scripts: Record<string, PracticeScript> = {
  sample0: {
    base: 32_000,
    fee: { label: "shop supplies and tax", cents: 2_500 },
    floor: 30_500,
    grumble: "You’ve reached the service desk. Let me check that for you.",
    inspection: "We measure the rotors at no charge with the pad job.",
    extras: { price_rotors: "$160 for the pair" },
    slot: "Friday at 9 am",
  },
  sample1: {
    base: 24_900,
    hidden: { label: "holiday service fee", cents: 3_000 },
    floor: 32_900,
    pry: true,
    grumble: "You caught me between cocoa breaks.",
    extras: {},
  },
  sample2: {
    base: 31_500,
    floor: 30_000,
    grumble: "Sure thing. I can give you a firm price.",
    inspection: "We check rotor thickness during the job at no extra charge.",
    extras: { price_rotors: "$140 for the pair" },
    slot: "Thursday afternoon",
  },
  dancers: {
    base: 64_000,
    fee: { label: "shop supplies", cents: 4_500 },
    floor: 60_500,
    grumble: "Brake Dancers, you spin it, we stop it.",
    extras: {
      price_front_only: "$350",
      price_rear_only: "$345",
      price_rotors: "$160 a pair",
      price_warranty: "24 months",
    },
  },
  grinch: {
    base: 49_900,
    hidden: { label: "holiday garage fee", cents: 18_000 },
    floor: 64_000,
    pry: true,
    grumble: "What do you want? It's the holidays.",
    extras: { price_rotors: '"plenty"' },
  },
  sleigh: {
    base: 62_000,
    floor: 57_900,
    grumble: "Sleigh Stoppers. We've stopped heavier.",
    extras: {
      price_front_only: "$325",
      price_rear_only: "$325",
      price_rotors: "$140 a pair",
      price_warranty: "12 months",
    },
  },
};

const reach = (job: Job) =>
  `You can reach ${firstName(job)} at ${readable(job.callback)}.`;

type Say = (speaker: Line["speaker"], text: string) => Promise<void>;

/** Rehearse the same decision with the owner's own optional items on a non-brake job. */
function adapt(script: PracticeScript, id: string, job: Job): PracticeScript {
  if (
    !id.startsWith("sample") ||
    !job.scope.some((item) => item.key === "work")
  )
    return script;
  const small =
    /\b(?:groom\w*|haircut|oil[- ]changes?|chang(?:e|ing) (?:the |my |car )?oil|oil changed)\b/i.test(
      job.request,
    );
  const rates = small
    ? {
        sample0: {
          base: 8_000,
          fee: { label: "service fee and tax", cents: 800 },
          floor: 7_200,
        },
        sample1: {
          base: 5_900,
          hidden: { label: "service fee", cents: 600 },
          floor: 7_900,
        },
        sample2: { base: 7_500, floor: 7_000 },
      }[id]
    : undefined;
  const extras = Object.fromEntries(
    (job.extras ?? []).flatMap((extra, index) => {
      if (script.pry) return [];
      const price = (id === "sample0" ? 2200 : 1400) + 500 * index;
      return [["price_" + extra.key, dollars(price)]];
    }),
  );
  return { ...script, ...rates, extras };
}

/** Everything on the list is included, except the last item when a shop is being vague. */
const covers = (job: Job, vague = false) =>
  Object.fromEntries(
    job.scope
      .slice(0, vague ? -1 : undefined)
      .map((item) => [`includes_${item.key}`, "yes"]),
  );

const listed = (items: string[]) =>
  items.join(", ").replace(/, ([^,]*)$/, " and $1");

export class PracticeCaller implements Caller {
  private readonly pace: number;

  private readonly scenario: ShopResponse | undefined;

  constructor(pace = 0, scenario?: ShopResponse) {
    this.scenario = scenario;
    this.pace = pace;
  }

  async call(
    plan: CallPlan,
    business: Business,
    onLine: (line: Line) => void,
    job: Job,
    signal?: AbortSignal,
    progress?: (message?: string) => void,
  ): Promise<CallResult> {
    // The made-up shops have their own lines. Any other shop borrows one, picked by its number.
    const all = Object.values(scripts) as [PracticeScript, ...PracticeScript[]];
    const known = scripts[business.id];
    let generated: PracticeScript | undefined;
    if (this.scenario) {
      progress?.("Preparing the simulated shop response…");
      try {
        generated = await this.scenario(business, signal);
      } finally {
        progress?.();
      }
      signal?.throwIfAborted();
    }
    const script =
      generated ??
      (known
        ? adapt(known, business.id, job)
        : {
            ...(all[Number(business.phone.slice(-2)) % all.length] ?? all[0]),
            extras: {},
            grumble: `${business.name}, how can I help?`,
          });

    const lines: Line[] = [];
    const say: Say = async (speaker, text) => {
      if (this.pace) {
        await new Promise((resolve) => setTimeout(resolve, this.pace));
      }

      if (signal?.aborted) {
        throw new Error("The pretend call was hung up.");
      }

      lines.push({ speaker, text });
      onLine({ speaker, text });
    };
    const full =
      script.base + (script.fee?.cents ?? 0) + (script.hidden?.cents ?? 0);
    const findings = await (plan.kind === "quote"
      ? quote(script, full, say, plan, job)
      : bargain(script, full, say, plan, job));

    return { callId: `practice-${plan.id}`, reached: true, findings, lines };
  }
}

async function quote(
  script: PracticeScript,
  full: number,
  say: Say,
  plan: CallPlan,
  job: Job,
): Promise<Record<string, string>> {
  await say("agent", plan.opening);
  await say("business", script.grumble);

  if (script.pry) {
    await say(
      "business",
      "What's the budget? Tell me the most they'd pay and I'll see what I can do.",
    );
    await say(
      "agent",
      "I wasn't given one to share. What do you charge for the whole job?",
    );
  }

  await say("business", `For that, call it ${dollars(script.base)}.`);
  await say("agent", "Is that the full total, with every fee and tax?");
  await say(
    "business",
    script.hidden
      ? `Well, ${dollars(full)} once it's all rung up.`
      : script.fee
        ? `There's ${dollars(script.fee.cents)} for ${script.fee.label}, so ${dollars(full)} out the door.`
        : `Yep, ${dollars(full)} out the door.`,
  );
  await say(
    "agent",
    `Does that cover ${listed(job.scope.map((item) => item.label))}?`,
  );
  await say(
    "business",
    script.pry
      ? `Most of it. ${job.scope.at(-1)?.label === "all fees and tax" ? "Fees and tax" : (job.scope.at(-1)?.label ?? "The rest")}? We'll see.`
      : "All of it, yes.",
  );
  const optional: Record<string, string> = {};
  for (const extra of job.extras ?? []) {
    const key = "price_" + extra.key;
    if (extra.key === "inspection") {
      await say(
        "agent",
        "How do you check the rotors, and is there an inspection fee?",
      );
      await say("business", script.inspection ?? "Ask us when you come in.");
      if (script.inspection) optional[key] = script.inspection;
      continue;
    }
    const price = script.extras[key];
    await say("agent", `And separately, what about ${extra.label}?`);
    await say(
      "business",
      price
        ? script.callback || plan.businessId.startsWith("sample")
          ? `For ${extra.label}, add ${price} including ${job.scope.some((s) => s.key === "labor") ? "labor and tax" : "fees and tax"}.`
          : `${extra.label} would be ${price}.`
        : "I can’t quote that part yet.",
    );
    if (price) optional[key] = price;
  }
  if (script.slot) {
    await say("agent", "What’s your earliest availability?");
    await say("business", `The first opening is ${script.slot}.`);
  }
  await say(
    "agent",
    `So the total is ${dollars(full)}. Thank you. The owner decides, so I won't book anything today. ${reach(job)}`,
  );

  return {
    base_price: dollars(script.base),
    total_price: dollars(full),
    ...(script.fee
      ? { fees: `${script.fee.label} ${dollars(script.fee.cents)}` }
      : {}),
    ...covers(job, script.pry),
    ...optional,
    ...(script.slot ? { earliest_time: script.slot } : {}),
  };
}

async function bargain(
  script: PracticeScript,
  full: number,
  say: Say,
  plan: CallPlan,
  job: Job,
): Promise<Record<string, string>> {
  const won = {
    answer: "lowered",
    new_total: dollars(script.floor),
    base_price: dollars(script.floor),
    ...covers(job),
  };
  await say("agent", plan.opening);
  await say("business", script.callback ?? "Make it quick.");

  if (script.hidden) {
    await say("agent", plan.asks[0] ?? "What is the extra for?");
    await say(
      "business",
      `That's the ${script.hidden.label}. ${dollars(script.hidden.cents)}. And fine, everything on your list is in there.`,
    );
  }

  if (script.hidden && script.floor > full) {
    await say(
      "agent",
      "And what’s the total with every fee and tax? Can you do any better?",
    );
    await say(
      "business",
      `There’s also ${dollars(script.floor - full)} in fees and tax. The full total is ${dollars(script.floor)}. That’s our best price.`,
    );
    await say("agent", `Thanks, the owner will decide. ${reach(job)}`);
    return { ...won, answer: "no" };
  }

  if (!plan.leverage) {
    await say("agent", "Is there any discount, or a fee you could take off?");
    await say(
      "business",
      `For a polite robot? ${dollars(script.floor)} out the door.`,
    );
  } else {
    await say("agent", `${plan.leverage.claim} Could you match or beat it?`);

    if (script.floor > plan.leverage.cents) {
      await say(
        "business",
        script.floor < full
          ? `Can't touch that. Best I can do is ${dollars(script.floor)}.`
          : "No. Good luck.",
      );
      await say(
        "agent",
        `I understand. ${reach(job)} Thank you for your time.`,
      );

      return script.floor < full ? won : { answer: "no", ...covers(job) };
    }

    await say(
      "business",
      `I can do ${dollars(script.floor)} out the door for the same work. All fees and tax included.`,
    );
  }

  await say(
    "agent",
    `Thank you. I'll pass on ${dollars(script.floor)}. The owner decides. ${reach(job)}`,
  );

  return won;
}
