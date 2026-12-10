// `pnpm contacts:backfill`: builds contacts for threads synced before task 8.1.
// Safe to run more than once. Prints only counts: no names or addresses.

import { getEnv } from "@/env";
import { backfillContacts } from "@/server/contacts/backfill";
import { getDb } from "@/server/db";

async function main() {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // No .env.local: the environment may already be set.
  }
  getEnv();
  const db = getDb();
  const users = await db.googleAccount.findMany({ select: { userId: true } });
  for (const [index, { userId }] of users.entries()) {
    const { threads } = await backfillContacts(db, userId);
    const contacts = await db.contact.count({ where: { userId } });
    console.log(`user ${index + 1}: ${threads} threads, ${contacts} contacts`);
  }
  await db.$disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
