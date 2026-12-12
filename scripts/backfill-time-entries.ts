// `pnpm notes:backfill-time-entries`: the one-time v4 backfill (PRD 0004 req. 14, D86).
// Writes one time-saved entry per note that has none. Run it after `pnpm notes:measure-chars`.
// Safe to run more than once. Prints only counts.

import { getEnv } from "@/env";
import { getDb } from "@/server/db";
import { backfillTimeEntries } from "@/server/notes/backfill-time-entries";

async function main() {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // No .env.local: the environment may already be set.
  }
  getEnv();
  const db = getDb();
  const { written, noTimeData, markersSet } = await backfillTimeEntries(db);
  console.log(`${written} entries written (one per note that had none)`);
  console.log(`${noTimeData} of them without time data (count in Coverage, not in Time)`);
  console.log(`${markersSet} notes got their coverage marker`);
  await db.$disconnect();
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : "failed");
  process.exit(1);
});
