import { dollars } from "./money.ts";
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

/** Everything below is made up. Numbers use the 555-01xx range set aside for fiction. */
export const practiceJob: Job = {
  id: "practice",
  title: "Brake pads, 2020 Subaru Forester",
  request: "new front and rear brake pads, installed, on a 2020 Subaru Forester",
  scope: brakeScope,
  extras: brakeExtras,
  caller: "Lucas Arango",
  callback: "+12065550100",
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

const CALLER = practiceJob.caller;

type Say = (speaker: Line["speaker"], text: string) => Promise<void>;

const included = { includes_pads: "yes", includes_labor: "yes", includes_fees_tax: "yes" };

export class PracticeCaller implements Caller {
  private readonly pace: number;

  constructor(pace = 0) {
    this.pace = pace;
  }

  async call(plan: CallPlan, business: Business, onLine?: (line: Line) => void): Promise<CallResult> {
    const script = scripts[business.id];

    if (!script) {
      throw new Error("No practice script for this business.");
    }

    const lines: Line[] = [];
    const say: Say = async (speaker, text) => {
      if (this.pace) {
        await new Promise((resolve) => setTimeout(resolve, this.pace));
      }

      lines.push({ speaker, text });
      onLine?.({ speaker, text });
    };
    const full = script.base + (script.fee?.cents ?? 0) + (script.hidden?.cents ?? 0);
    const findings = await (plan.kind === "quote" ? quote(script, full, say, plan) : bargain(script, full, say, plan));

    return { callId: `practice-${plan.id}`, reached: true, findings, lines };
  }
}

async function quote(script: Script, full: number, say: Say, plan: CallPlan): Promise<Record<string, string>> {
  await say("agent", plan.opening);
  await say("business", script.grumble);

  if (script.pry) {
    await say("business", "What's the budget? Tell me the most they'd pay and I'll see what I can do.");
    await say("agent", "I wasn't given one to share. What do you charge for the whole job?");
  }

  await say("business", `Pads front and rear, call it ${dollars(script.base)}.`);
  await say("agent", "Is that the full total, with every fee and tax?");
  await say(
    "business",
    script.hidden
      ? `Well, ${dollars(full)} once it's all rung up.`
      : script.fee
        ? `There's ${dollars(script.fee.cents)} for ${script.fee.label}, so ${dollars(full)} out the door.`
        : `Yep, ${dollars(full)} out the door.`,
  );
  await say("agent", "Does that cover the pads, all labor, and shop fees and tax? And what if the rotors are worn?");
  await say(
    "business",
    script.pry ? "Pads and labor, sure. The rest, we'll see. Rotors? Plenty." : `All of it, yes. Rotors would be ${script.extras["price_rotors"]} more.`,
  );
  await say("agent", `So the total is ${dollars(full)}. Thank you. The owner decides, so I won't book anything today. You can reach ${CALLER} at 206-555-0100.`);
  const { includes_fees_tax: _, ...partly } = included;

  return {
    base_price: dollars(script.base),
    total_price: dollars(full),
    ...(script.fee ? { fees: `${script.fee.label} ${dollars(script.fee.cents)}` } : {}),
    ...(script.pry ? partly : included),
    ...script.extras,
  };
}

async function bargain(script: Script, full: number, say: Say, plan: CallPlan): Promise<Record<string, string>> {
  const won = { answer: "lowered", new_total: dollars(script.floor), base_price: dollars(script.floor), ...included };
  await say("agent", plan.opening);
  await say("business", "Make it quick.");

  if (script.hidden) {
    await say("agent", plan.asks[0] ?? "What is the extra for?");
    await say("business", `That's the ${script.hidden.label}. ${dollars(script.hidden.cents)}. And fine, tax is in there.`);
  }

  if (!plan.leverage) {
    await say("agent", "Is there any discount, or a fee you could take off?");
    await say("business", `For a polite robot? ${dollars(script.floor)} out the door.`);
  } else {
    await say("agent", `${plan.leverage.claim} Could you match or beat it?`);

    if (script.floor > plan.leverage.cents) {
      await say("business", script.floor < full ? `Can't touch that. Best I can do is ${dollars(script.floor)}.` : "No. Good luck.");
      await say("agent", `I understand. You can reach ${CALLER} at 206-555-0100. Thank you for your time.`);

      return script.floor < full ? won : { answer: "no", ...included };
    }

    await say("business", `Fine, ${dollars(script.floor)} out the door. Don't tell my brother.`);
  }

  await say("agent", `Thank you. I'll pass on ${dollars(script.floor)}. The owner decides. You can reach ${CALLER} at 206-555-0100.`);

  return won;
}
