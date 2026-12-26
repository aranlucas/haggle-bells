import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Business, Job, ScopeItem } from "./types.ts";

const line = (max: number) => z.string().trim().min(2).max(max).regex(/^[^\r\n]*$/, "Use one line.");

/** What the agent may propose. Who is calling and the callback number are never its choice. */
export const haggleInput = z.object({
  title: line(60).describe("Short name for the job, such as: Brake pads, 2020 Subaru Forester"),
  request: line(200).describe('What to ask a price for, as it would follow "Could I get a price for". No prices.'),
  must_include: z.array(line(80)).min(1).max(6).describe("What the total has to cover, such as parts, labor, and fees and tax."),
  also_ask: z.array(line(80)).max(4).default([]).describe("Other prices worth hearing that are not part of the total."),
  most_i_would_pay: z.number().positive().max(100_000).optional().describe("Only if the owner said it. Kept private and never used in a call."),
  shops: z.array(z.object({
    name: line(60),
    phone: z.string().regex(/^\+1\d{10}$/, "Use +1 and ten digits."),
    number_from: line(120).describe("Where the number came from: the owner, or the business's own page."),
    is_published_business_line: z.literal(true).describe("True only for a business's published main line. Never a cell phone or a private person."),
  })).min(1).max(5),
});

export type HaggleInput = z.infer<typeof haggleInput>;

function items(labels: string[]): ScopeItem[] {
  const seen = new Set<string>();

  return labels.map((label, index) => {
    const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "item";
    const key = seen.has(slug) ? `${slug}_${index}` : slug;
    seen.add(key);

    return { key, label };
  });
}

export function jobFrom(input: HaggleInput, owner: Pick<Job, "caller" | "callback" | "line">): { job: Job; businesses: Business[] } {
  return {
    job: {
      id: randomUUID().slice(0, 8),
      title: input.title,
      request: input.request,
      scope: items(input.must_include),
      extras: items(input.also_ask),
      ...owner,
      ...(input.most_i_would_pay === undefined ? {} : { ceiling: Math.round(input.most_i_would_pay * 100) }),
    },
    businesses: input.shops.map((shop, index) => ({
      id: `shop${index + 1}`,
      name: shop.name,
      phone: shop.phone,
      line: "business_main",
      source: shop.number_from,
    })),
  };
}
