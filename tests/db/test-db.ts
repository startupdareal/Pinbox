import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

// Database tests run against pinbox_test (created by docker-compose), never the dev database.
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://pinbox:pinbox@localhost:5432/pinbox_test";

export function createTestDb(): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: TEST_DATABASE_URL }) });
}

/** Empties every table. Cascades from users reach everything else. */
export async function resetTestDb(db: PrismaClient): Promise<void> {
  await db.$executeRawUnsafe('TRUNCATE TABLE "users" CASCADE');
}
