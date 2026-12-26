import { dollars } from "./money.ts";
import { firstName, readable } from "./plan.ts";
import type { Business, Caller, CallPlan, CallResult, Job, Line } from "./types.ts";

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
  request: "new front and rear brake pads, installed, on a 2020 Subaru Forester",
  scope: brakeScope,
  extras: brakeExtras,
  caller: "Lucas Arango",
  callback: PRACTICE_CALLBACK,
  ceiling: 70_000,
};

interface Script {
  base: number;
  fee?: { label: string; cents: number };
  hidden?: { label: string; cents: number };
  floor: number;
  pry?: boolean;
  grumble: string;
  extras: Record<string, string>;
}

export const practiceBusinesses: Business[] = [
  { id: "dancers", name: "Brake Dancers", phone: "+12065550111", line: "business_main" },
  { id: "grinch", name: "The Grinding Grinch", phone: "+12065550122", line: "business_main" },
  { id: "sleigh", name: "Sleigh Stoppers", phone: "+12065550133", line: "business_main" },
];

const scripts: Record<string, Script> = {
  dancers: {
    base: 64_000, fee: { label: "shop supplies", cents: 4_500 }, floor: 60_500,
    grumble: "Brake Dancers, you spin it, we stop it.",
    extras: { price_front_only: "$350", price_rear_only: "$345", price_rotors: "$160 a pair", price_warranty: "24 months" },
  },
  grinch: {
    base: 49_900, hidden: { label: "holiday garage fee", cents: 18_000 }, floor: 64_000, pry: true,
    grumble: "What do you want? It's the holidays.",
    extras: { price_rotors: "\"plenty\"" },
  },
  sleigh: {
    base: 62_000, floor: 57_900,
    grumble: "Sleigh Stoppers. We've stopped heavier.",
    extras: { price_front_only: "$325", price_rear_only: "$325", price_rotors: "$140 a pair", price_warranty: "12 months" },
  },
};

const reach = (job: Job) => `You can reach ${firstName(job)} at ${readable(job.callback)}.`;

type Say = (speaker: Line["speaker"], text: string) => Promise<void>;

/** Everything on the list is included, except the last item when a shop is being vague. */
const covers = (job: Job, vague = false) =>
  Object.fromEntries(job.scope.slice(0, vague ? -1 : undefined).map((item) => [`includes_${item.key}`, "yes"]));

const listed = (items: string[]) => items.join(", ").replace(/, ([^,]*)$/, " and $1");

export class PracticeCaller implements Caller {
  private readonly pace: number;

  constructor(pace = 0) {
    this.pace = pace;
  }

  async call(plan: CallPlan, business: Business, onLine: (line: Line) => void, job: Job, signal?: AbortSignal): Promise<CallResult> {
    // The made-up shops have their own lines. Any other shop borrows one, picked by its number.
    const all = Object.values(scripts) as [Script, ...Script[]];
    const known = scripts[business.id];
    const script = known ?? { ...(all[Number(business.phone.slice(-2)) % all.length] ?? all[0]), extras: {}, grumble: `${business.name}, how can I help?` };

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
    const full = script.base + (script.fee?.cents ?? 0) + (script.hidden?.cents ?? 0);
    const findings = await (plan.kind === "quote" ? quote(script, full, say, plan, job) : bargain(script, full, say, plan, job));

    return { callId: `practice-${plan.id}`, reached: true, findings, lines };
  }
}

async function quote(script: Script, full: number, say: Say, plan: CallPlan, job: Job): Promise<Record<string, string>> {
  await say("agent", plan.opening);
  await say("business", script.grumble);

  if (script.pry) {
    await say("business", "What's the budget? Tell me the most they'd pay and I'll see what I can do.");
    await say("agent", "I wasn't given one to share. What do you charge for the whole job?");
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
  await say("agent", `Does that cover ${listed(job.scope.map((item) => item.label))}?`);
  await say(
    "business",
    script.pry ? `Most of it. ${job.scope.at(-1)?.label ?? "The rest"}? We'll see.` : "All of it, yes.",
  );
  await say("agent", `So the total is ${dollars(full)}. Thank you. The owner decides, so I won't book anything today. ${reach(job)}`);

  return {
    base_price: dollars(script.base),
    total_price: dollars(full),
    ...(script.fee ? { fees: `${script.fee.label} ${dollars(script.fee.cents)}` } : {}),
    ...covers(job, script.pry),
    ...script.extras,
  };
}

async function bargain(script: Script, full: number, say: Say, plan: CallPlan, job: Job): Promise<Record<string, string>> {
  const won = { answer: "lowered", new_total: dollars(script.floor), base_price: dollars(script.floor), ...covers(job) };
  await say("agent", plan.opening);
  await say("business", "Make it quick.");

  if (script.hidden) {
    await say("agent", plan.asks[0] ?? "What is the extra for?");
    await say("business", `That's the ${script.hidden.label}. ${dollars(script.hidden.cents)}. And fine, everything on your list is in there.`);
  }

  if (!plan.leverage) {
    await say("agent", "Is there any discount, or a fee you could take off?");
    await say("business", `For a polite robot? ${dollars(script.floor)} out the door.`);
  } else {
    await say("agent", `${plan.leverage.claim} Could you match or beat it?`);

    if (script.floor > plan.leverage.cents) {
      await say("business", script.floor < full ? `Can't touch that. Best I can do is ${dollars(script.floor)}.` : "No. Good luck.");
      await say("agent", `I understand. ${reach(job)} Thank you for your time.`);

      return script.floor < full ? won : { answer: "no", ...covers(job) };
    }

    await say("business", `Fine, ${dollars(script.floor)} out the door. Don't tell my brother.`);
  }

  await say("agent", `Thank you. I'll pass on ${dollars(script.floor)}. The owner decides. ${reach(job)}`);

  return won;
}
