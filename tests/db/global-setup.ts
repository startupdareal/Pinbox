import { execFileSync } from "node:child_process";
import path from "node:path";
import { createTestDb, TEST_DATABASE_URL } from "./test-db";

// Runs once before the database tests: checks pinbox_test is reachable, then applies migrations.
export default async function setup() {
  const db = createTestDb();
  try {
    await db.$queryRaw`SELECT 1`;
  } catch (error) {
    throw new Error(
      "Can't reach the test database (pinbox_test). Start Postgres with `pnpm db:up`.\n" +
        `Cause: ${(error as Error).message}`,
    );
  } finally {
    await db.$disconnect();
  }

  const prismaCli = path.resolve(import.meta.dirname, "../../node_modules/prisma/build/index.js");
  execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], {
    // An env var already set wins over .env.local (see prisma.config.ts), so this targets the test DB.
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    stdio: "inherit",
  });
}
