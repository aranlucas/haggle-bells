import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/*.test.ts"],
    // The offline agent fixture builds and starts a server in a temporary tree.
    hookTimeout: 90_000,
    testTimeout: 60_000,
    restoreMocks: true,
    unstubGlobals: true,
  },
});
