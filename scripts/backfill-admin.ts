// `pnpm admin:backfill` (task 2.4 of tasks-0006): Google grants and one-time funnel events
// for accounts made before the admin area. Prints counts only.

import { getEnv } from "@/env";
import { getDb } from "@/server/db";
import { backfillFunnel } from "@/server/funnel/backfill";
import { grantKey } from "@/server/funnel/server-events";

async function main() {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // No .env.local: the environment may already be set.
  }
  const db = getDb();
  const { grants, events } = await backfillFunnel(db, grantKey(getEnv()));
  console.log(`${grants} Google grants and ${events} funnel events added.`);
  await db.$disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
