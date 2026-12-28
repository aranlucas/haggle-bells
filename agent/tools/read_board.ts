import { defineTool } from "eve/tools";
import { z } from "zod";
import { dollars } from "../../src/money.ts";
import { desk } from "../lib/desk.ts";
import { estimates, requestStatus } from "../lib/radio.ts";

export default defineTool({
  description:
    "Read the board: which calls are waiting, running or done, and what each shop quoted. Read only.",
  inputSchema: z.object({}),
  async execute() {
    const view = await (await desk()).view();

    return {
      ...requestStatus(view),
      job: view.title || view.work?.scopeTask?.summary || "none yet",
      practice: view.simulated,
      discussion: view.posts
        ?.slice(-20)
        .map(({ by, about, text }) => ({ by, about, text })),
      reviewing: view.reviewing,
      calls: view.plans.map((plan) => ({
        shop: view.names[plan.businessId],
        kind: plan.kind,
        state: plan.state,
        ...(plan.note ? { note: plan.note } : {}),
      })),
      quotes: view.quotes.map((quote) => ({
        shop: quote.name,
        total: quote.total === undefined ? "none" : dollars(quote.total),
        ...(quote.first !== undefined &&
        quote.total !== undefined &&
        quote.first > quote.total
          ? { first_quote: dollars(quote.first) }
          : {}),
        complete: quote.usable,
        ...(quote.proof ? { evidence: quote.proof } : {}),
        ...(quote.availability ? { availability: quote.availability } : {}),
        problems: quote.problems,
        follow_up: quote.asks,
        other_prices: Object.fromEntries(quote.extras),
      })),
      ...(view.comparison ? { comparison: view.comparison.summary } : {}),
      ...(view.comparison?.scenarios.length
        ? { what_if_estimates: estimates(view) }
        : {}),
      ...(view.choice ? { owner_picked: view.names[view.choice] } : {}),
    };
  },
});
