import { defineAgent } from "eve";
import { model } from "./lib/external.ts";

export default defineAgent({
  model,
  modelContextWindowTokens: 64_000,
  // Two small tools are all it needs. It has no shell, files or web, and no tool that dials.
  defaultTools: false,
});
