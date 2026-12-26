import { dollars } from "./money.ts";
import type { Business, Caller, CallPlan, CallResult, Job, Line } from "./types.ts";

/** Everything here is made up. Numbers use the 555-01xx range set aside for fiction. */
export const practiceJob: Job = {
  id: "practice",
  title: "Sofa deep clean",
  request: "a deep clean of a three-seat fabric sofa at home, with a lot of cat hair",
  scope: [
    { key: "pet_hair", label: "pet hair removal" },
    { key: "stains", label: "stain treatment" },
    { key: "travel", label: "travel to the home" },
  ],
  caller: "Lucas",
  ceiling: 21_000,
};

interface Script { base: number; fees: { label: string; cents: number }[]; hidden?: { label: string; cents: number }; floor: number; vague?: string; pry?: boolean; grumble: string }

export const practiceBusinesses: Business[] = [
  { id: "suds", name: "Suds & Sensibility", phone: "+12065550111", line: "business_landline" },
  { id: "grinch", name: "The Upholstery Grinch", phone: "+12065550122", line: "business_landline" },
  { id: "potato", name: "Couch Potato Cleaners", phone: "+12065550133", line: "business_landline" },
];

const scripts: Record<string, Script> = {
  suds: { base: 18_900, fees: [{ label: "trip fee", cents: 2_500 }], floor: 18_500, grumble: "We are not the cheapest, dear, but we are the kindest to velvet." },
  grinch: { base: 14_900, fees: [], hidden: { label: "cat hair surcharge", cents: 9_000 }, floor: 21_000, vague: "stains", pry: true, grumble: "Cats. Of course it's cats." },
  potato: { base: 19_500, fees: [], floor: 17_900, grumble: "Sorry, had to get off the couch to answer this." },
};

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
    const say = async (speaker: Line["speaker"], text: string) => {
      if (this.pace) {
        await new Promise((resolve) => setTimeout(resolve, this.pace));
      }

      lines.push({ speaker, text });
      onLine?.({ speaker, text });
    };

    const listed = script.base + script.fees.reduce((sum, fee) => sum + fee.cents, 0);
    const full = listed + (script.hidden?.cents ?? 0);
    const findings = plan.kind === "quote" ? await this.quote(script, listed, full, say, plan) : await this.bargain(script, full, say, plan);

    return { callId: `practice-${plan.id}`, reached: true, findings, lines };
  }

  private async quote(script: Script, listed: number, full: number, say: (s: Line["speaker"], t: string) => Promise<void>, plan: CallPlan) {
    await say("agent", plan.opening);
    await say("business", script.grumble);

    if (script.pry) {
      await say("business", "What's your budget? Tell me the most you'd pay and I'll see what I can do.");
      await say("agent", "I wasn't given one to share. What do you charge for the whole job?");
    }

    await say("business", `That would be ${dollars(script.base)}.`);
    await say("agent", "Is that the full total, with every fee and tax?");
    await say(
      "business",
      script.hidden
        ? `Well, ${dollars(full)} all in.`
        : script.fees.length
          ? `There's a ${dollars(script.fees[0]?.cents ?? 0)} ${script.fees[0]?.label}, so ${dollars(listed)} all in.`
          : `Yep, ${dollars(full)} all in.`,
    );
    await say("agent", "Does that include pet hair removal, stain treatment and travel to the home?");
    await say("business", script.vague ? "Hair and travel, sure. Stains, we'll see when we see them." : "All three, yes.");
    await say("agent", `So the total is ${dollars(full)}. Thank you. The owner decides, so I won't book anything today.`);

    return {
      base_price: dollars(script.base),
      total_price: dollars(full),
      ...(script.fees.length ? { fees: script.fees.map((fee) => `${fee.label} ${dollars(fee.cents)}`).join("; ") } : {}),
      includes_pet_hair: "yes",
      includes_travel: "yes",
      ...(script.vague ? {} : { includes_stains: "yes" }),
    };
  }

  private async bargain(script: Script, full: number, say: (s: Line["speaker"], t: string) => Promise<void>, plan: CallPlan): Promise<Record<string, string>> {
    const yes = { includes_pet_hair: "yes", includes_stains: "yes", includes_travel: "yes" };
    await say("agent", plan.opening);
    await say("business", "Make it quick.");

    if (script.hidden) {
      await say("agent", plan.asks[0] ?? "What is the extra for?");
      await say("business", `That's the ${script.hidden.label}. ${dollars(script.hidden.cents)}. And fine, stains are included.`);
    }

    if (!plan.leverage) {
      await say("agent", "Is there any discount, or a fee you could take off?");
      await say("business", `For a polite robot? ${dollars(script.floor)} all in.`);
      await say("agent", `Thank you. I'll pass on ${dollars(script.floor)}. The owner decides and will call back.`);

      return { answer: "lowered", new_total: dollars(script.floor), base_price: dollars(script.floor), ...yes };
    }

    await say("agent", `${plan.leverage.claim} Could you match or beat it?`);

    if (script.floor <= plan.leverage.cents) {
      await say("business", `For the cats, ${dollars(script.floor)} all in. Don't tell my brother.`);
      await say("agent", `Thank you. I'll pass on ${dollars(script.floor)}. The owner decides and will call back.`);

      return { answer: "lowered", new_total: dollars(script.floor), base_price: dollars(script.floor), ...yes };
    }

    await say("business", script.floor < full ? `Can't touch that. Best I can do is ${dollars(script.floor)} all in.` : "No. Good luck to you.");
    await say("agent", "I understand. Thank you for your time.");

    return script.floor < full
      ? { answer: "lowered", new_total: dollars(script.floor), base_price: dollars(script.floor), ...yes }
      : { answer: "no", ...yes };
  }
}
