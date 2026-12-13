// `pnpm admin:grant <email> <ADMIN|SUPPORT>` / `pnpm admin:grant <email> --remove`
// (PRD 0006 req. 1, D160). Prints a short message, never other users' data.

import { getEnv } from "@/env";
import { getDb } from "@/server/db";
import { parseGrantArgs, runGrant } from "@/server/admin/grant";

async function main() {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // No .env.local: the environment may already be set.
  }
  const command = parseGrantArgs(process.argv.slice(2));
  if ("error" in command) {
    console.error(command.error);
    process.exit(1);
  }
  getEnv();
  const db = getDb();
  const result = await runGrant(db, command);
  (result.ok ? console.log : console.error)(result.message);
  await db.$disconnect();
  if (!result.ok) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
