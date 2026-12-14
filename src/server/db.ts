import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getEnv } from "@/env";

// One client per process. In development, Next.js reloads modules on every change,
// so the client is kept on globalThis to avoid opening a new connection pool each time.
const globalForPrisma = globalThis as unknown as {
  pinboxPrisma?: PrismaClient;
  /** The class it was made from: `instanceof` can't tell, the client is a wrapped object. */
  pinboxPrismaClass?: unknown;
};

export function getDb(): PrismaClient {
  const cached = globalForPrisma.pinboxPrisma;
  // After `prisma generate`, the reloaded module brings a new PrismaClient class. A client
  // kept from before it lacks the new models (`db.boardSuggestion` undefined), so replace it.
  if (cached && globalForPrisma.pinboxPrismaClass === PrismaClient) return cached;
  if (cached) void cached.$disconnect().catch(() => {});
  const adapter = new PrismaPg({ connectionString: getEnv().DATABASE_URL });
  globalForPrisma.pinboxPrisma = new PrismaClient({ adapter });
  globalForPrisma.pinboxPrismaClass = PrismaClient;
  return globalForPrisma.pinboxPrisma;
}
