// `pnpm notes:measure-chars`: measure, once, the conversations of notes made before v2, so
// Stats counts their reading time (D70). Reads Gmail read-only, calls no AI, stores only
// character counts. Safe to run again. Prints only counts.

import { getEnv } from "@/env";
import { getDb } from "@/server/db";
import { createGmailClient } from "@/server/gmail/client";
import { measureNoteChars } from "@/server/notes/measure-chars";

async function main() {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // No .env.local: the environment may already be set.
  }
  getEnv();
  const db = getDb();
  const result = await measureNoteChars({ db, gmail: (userId) => createGmailClient(userId) });
  console.log(`${result.measured} notes measured`);
  console.log(`${result.empty} threads with no visible text left (still 0)`);
  console.log(`${result.gone} threads no longer in Gmail`);
  console.log(`${result.needsReconnect} notes skipped: the Google account must sign in again`);
  console.log(`${result.failed} notes failed (run again to retry)`);
  await db.$disconnect();
}

main().catch((error: unknown) => {
  // The kind of failure only: never a message body.
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : "failed");
  process.exit(1);
});
