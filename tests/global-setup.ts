import { execSync } from "node:child_process";

// The SQLite path is relative to prisma/schema.prisma, so this is prisma/test.db.
// *.db is ignored by git, and prisma/dev.db is a different file entirely.
export const TEST_DATABASE_URL = "file:./test.db";

// Runs once before the tests. db push --force-reset builds the schema from
// scratch, so a test run never inherits rows from the last one; the write is
// scoped to the test file because DATABASE_URL is overridden here.
export default function setup() {
  execSync("npx prisma db push --force-reset --skip-generate", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
  });
}
