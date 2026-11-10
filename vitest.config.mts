import path from "node:path";

import { defineConfig } from "vitest/config";

// The tests run against a separate SQLite file (see tests/global-setup.ts and
// tests/helpers.ts), never against prisma/dev.db.
export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(process.cwd()) },
  },
  test: {
    environment: "node",
    globalSetup: ["tests/global-setup.ts"],
    // One file at a time, because SQLite takes a write lock for the whole
    // database and parallel workers would trip over each other.
    fileParallelism: false,
    env: { DATABASE_URL: "file:./test.db" },
    testTimeout: 20_000,
  },
});
