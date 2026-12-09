import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getEnv } from "@/env";

// One client per process. In development, Next.js reloads modules on every change,
// so the client is kept on globalThis to avoid opening a new connection pool each time.
const globalForPrisma = globalThis as unknown as { pinboxPrisma?: PrismaClient };

export function getDb(): PrismaClient {
  if (!globalForPrisma.pinboxPrisma) {
    const adapter = new PrismaPg({ connectionString: getEnv().DATABASE_URL });
    globalForPrisma.pinboxPrisma = new PrismaClient({ adapter });
  }
  return globalForPrisma.pinboxPrisma;
}
