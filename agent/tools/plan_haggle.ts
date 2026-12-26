import { defineTool } from "eve/tools";
import { PlanError } from "../../src/plan.ts";
import { haggleInput } from "../../src/job.ts";
import { desk, DeskError } from "../lib/desk.ts";

export default defineTool({
  description:
    "Put a job on the board: what to get priced and which shops to ask. It calls nobody. The owner approves each call with a button on the board. It replaces the job that is there now.",
  inputSchema: haggleInput,
  async execute(input) {
    try {
      const view = await (await desk()).plan(input);

      return { planned: view.plans.map((plan) => view.names[plan.businessId]), next: "The owner approves each call on the board." };
    } catch (error) {
      if (error instanceof PlanError || error instanceof DeskError) {
        return { error: error.message };
      }

      throw error;
    }
  },
});
