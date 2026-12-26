import { defineTool } from "eve/tools";
import { z } from "zod";
import { dollars } from "../../src/money.ts";
import { desk } from "../lib/desk.ts";

export default defineTool({
  description: "Read the board: which calls are waiting, running or done, and what each shop quoted. Read only.",
  inputSchema: z.object({}),
  async execute() {
    const view = await (await desk()).view();

    return {
      job: view.title || "none yet",
      practice: !view.live,
      discussion: view.posts?.slice(-20).map(({ by, about, text }) => ({ by, about, text })),
      reviewing: view.reviewing,
      calls: view.plans.map((plan) => ({ shop: view.names[plan.businessId], kind: plan.kind, state: plan.state, ...(plan.note ? { note: plan.note } : {}) })),
      quotes: view.quotes.map((quote) => ({
        shop: quote.name,
        total: quote.total === undefined ? "none" : dollars(quote.total),
        ...(quote.first !== undefined && quote.total !== undefined && quote.first > quote.total ? { first_quote: dollars(quote.first) } : {}),
        complete: quote.usable,
        problems: quote.problems,
        other_prices: Object.fromEntries(quote.extras),
      })),
      ...(view.choice ? { owner_picked: view.names[view.choice] } : {}),
    };
  },
});
