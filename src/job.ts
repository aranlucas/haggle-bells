import { randomUUID } from "node:crypto";
import { z } from "zod";
import { PlanError } from "./plan.ts";
import type { Business, Job, ScopeItem } from "./types.ts";

const line = (max: number) =>
  z
    .string()
    .trim()
    .min(2)
    .max(max)
    .regex(/^[^\r\n]*$/, "Use one line.");

/** What the agent may propose. Who is calling and the callback number are never its choice. */
export const haggleInput = z.object({
  title: line(60).describe(
    "Short name for the job, such as: Brake pads, 2020 Subaru Forester",
  ),
  request: line(200).describe(
    'What to ask a price for, as it would follow "Could I get a price for". No prices.',
  ),
  must_include: z
    .array(line(80))
    .min(1)
    .max(6)
    .describe(
      "What the total has to cover, such as parts, labor, and fees and tax.",
    ),
  also_ask: z
    .array(line(80))
    .max(4)
    .default([])
    .describe("Other prices worth hearing that are not part of the total."),
  most_i_would_pay: z
    .number()
    .positive()
    .max(100_000)
    .optional()
    .describe(
      "Only if the owner said it. Kept private and never used in a call.",
    ),
  shops: z
    .array(
      z.object({
        name: line(60),
        phone: z
          .string()
          .regex(/^\+1\d{10}$/, "Use +1 and ten digits.")
          .describe(
            "Exactly as find_shops returned it, or as the owner typed it.",
          ),
      }),
    )
    .min(1)
    .max(5)
    .describe("Two or three is best."),
});

export type HaggleInput = z.infer<typeof haggleInput>;

function items(labels: string[]): ScopeItem[] {
  const seen = new Set<string>();

  return labels.map((label, index) => {
    const slug =
      label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 40) || "item";
    const key = seen.has(slug) ? `${slug}_${index}` : slug;
    seen.add(key);

    return { key, label };
  });
}

/** Where a number came from, or nothing if nobody can say. */
export type Vouch = (
  phone: string,
) => { source: string; url?: string } | undefined;

export function jobFrom(
  input: HaggleInput,
  owner: Pick<Job, "caller" | "callback" | "line">,
  vouch: Vouch,
): { job: Job; businesses: Business[] } {
  return {
    job: {
      id: randomUUID().slice(0, 8),
      title: input.title,
      request: input.request,
      scope: items(input.must_include),
      extras: items(input.also_ask),
      ...owner,
      ...(input.most_i_would_pay === undefined
        ? {}
        : { ceiling: Math.round(input.most_i_would_pay * 100) }),
    },
    businesses: input.shops.map(({ name, phone }, index) => {
      const known = vouch(phone);

      // The model may not bring in a number of its own: it has to come from the search or the owner.
      if (!known) {
        throw new PlanError(
          `${name}: that number came from neither a search nor the owner. Use find_shops, or ask the owner for it.`,
        );
      }

      return {
        id: `shop${index + 1}`,
        name,
        phone,
        line: "business_main",
        ...known,
      };
    }),
  };
}
