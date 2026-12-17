import { defineConfig } from "vitest/config";

// Tests live next to the source. Never collect compiled copies from dist/ (they are CommonJS and
// would fail to import vitest). Logs are silenced unless LOG_LEVEL is set for a debugging run.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    env: { LOG_LEVEL: process.env.LOG_LEVEL ?? "silent" },
  },
});
