import { defineConfig } from "vitest/config";

// Tests live next to the source. Never collect compiled copies from dist/ (they are CommonJS and
// would fail to import vitest).
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
  },
});
