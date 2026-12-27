import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // Many tests start a process, which can take seconds on a busy machine.
    testTimeout: 30_000,
    globalSetup: ["tests/setup/build.ts"],
  },
});
