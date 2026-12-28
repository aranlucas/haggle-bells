import { defineTool } from "eve/tools";
import { PlanError } from "../../src/plan.ts";
import { haggleInput } from "../../src/job.ts";
import { desk, DeskError } from "../lib/desk.ts";

/** Only the owner's own words count as a number they gave. */
function typedByOwner(
  messages: readonly { role: string; content: unknown }[],
): string {
  return messages
    .filter(({ role }) => role === "user")
    .map(({ content }) =>
      typeof content === "string" ? content : JSON.stringify(content),
    )
    .join("\n");
}

export default defineTool({
  description:
    "Put a job on the board: what to get priced and which shops to ask. It calls nobody. The owner approves each call with a button on the board. It cannot replace a job or draft. For edits, send the owner to the request form.",
  inputSchema: haggleInput,
  async execute(input, ctx) {
    try {
      const view = await (await desk()).plan(input, typedByOwner(ctx.messages));

      return {
        planned: view.plans.map((plan) => view.names[plan.businessId]),
        next: "The owner approves each call on the board.",
      };
    } catch (error) {
      if (error instanceof PlanError || error instanceof DeskError) {
        return { error: error.message };
      }

      throw error;
    }
  },
});
