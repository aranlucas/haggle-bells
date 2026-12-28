import { defineTool } from "eve/tools";
import { z } from "zod";
import { IntakeError, turn } from "../../src/intake.ts";
import { desk, DeskError } from "../lib/desk.ts";
import { requestStatus } from "../lib/radio.ts";

export default defineTool({
  description:
    "Start a quote request or answer a clarification. Reads the owner's latest message directly, saves the draft on the desk and checks shop pages once the request is complete. Calls nobody. Use once per owner turn.",
  inputSchema: z.strictObject({}),
  async execute(_input, ctx) {
    // An assistant paraphrase, a Board post or a search hit must never supply a new work order.
    const content = ctx.messages.findLast(
      (message) => message.role === "user",
    )?.content;
    const text =
      typeof content === "string"
        ? content
        : content
            ?.map((part) => (part.type === "text" ? part.text : ""))
            .join(" ");
    const parsed = turn.safeParse({ text });
    if (!parsed.success || !parsed.data.text)
      return { error: "Ask for a short description of the work to price." };

    const at = await desk();
    const current = await at.view();
    if (
      !current.revision ||
      current.jobId ||
      (current.work && current.work.phase !== "details")
    ) {
      return {
        ...requestStatus(current),
        unchanged:
          "This request is already on the desk. Use the edit or new request control to change it.",
      };
    }
    try {
      return requestStatus(
        await at.request(current.revision, parsed.data, true),
      );
    } catch (error) {
      if (error instanceof DeskError || error instanceof IntakeError)
        return { error: error.message };
      throw error;
    }
  },
});
