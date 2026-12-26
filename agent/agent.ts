import { defineAgent } from "eve";
import { model } from "./lib/external.ts";

export default defineAgent({
  model,
  modelContextWindowTokens: 64_000,
  // Two small tools are all it needs. It has no shell, files or web, and no tool that dials.
  defaultTools: false,
  // The callers' board reads its viewer from its own folder, so it has to stay whole.
  build: { externalDependencies: ["@vercel/board"] },
});
