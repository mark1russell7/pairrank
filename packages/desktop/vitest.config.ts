import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    coverage: {
      // Each source file counts, also a file that no test loads. The end-to-end scripts are tests, not source.
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.{test,spec}.{ts,tsx}", "src/e2e/**"],
      // One run on 2026-12-24 gave 76.63, 75.37, 72.35 and 78.36, with the unit tests of the views and the captures.
      // Each threshold is 1 to 3 points lower. A change that lowers a value adds tests.
      thresholds: { lines: 75, statements: 74, functions: 71, branches: 76 },
    },
  },
});
