import path from "node:path";
import type { Config } from "vitest/config";

export default {
  resolve: {
    alias: {
      "@": path.resolve(process.cwd()),
    },
  },
  test: {
    include: ["**/*.test.ts"],
    exclude: ["node_modules/**", ".next/**", ".data/**"],
    environment: "node",
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
};
