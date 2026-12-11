// `pnpm notes:backfill-chars`: the one-time v2 backfill (task 1.7 of tasks-0002, D35).
// Recomputes cardChars for every note; threadChars stays 0 where it's unknown. Safe to run
// more than once. Prints only counts.

import { getEnv } from "@/env";
import { getDb } from "@/server/db";
import { backfillNoteChars } from "@/server/notes/backfill-chars";

async function main() {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // No .env.local: the environment may already be set.
  }
  getEnv();
  const db = getDb();
  const { cardCharsUpdated, threadCharsUnknown } = await backfillNoteChars(db);
  console.log(`cardChars updated on ${cardCharsUpdated} notes`);
  console.log(`${threadCharsUnknown} notes without a conversation length (count 0 minutes)`);
  await db.$disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
