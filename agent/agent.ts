import { defineAgent } from "eve";
import { model } from "./lib/external.ts";

export default defineAgent({
  model,
  modelContextWindowTokens: 64_000,
  // Expose only the quote tools and the search connection. Calling requires an owner action on the desk.
  defaultTools: false,
  // The callers' board reads its viewer from its own folder, so it has to stay whole.
  build: { externalDependencies: ["@vercel/board"] },
});
