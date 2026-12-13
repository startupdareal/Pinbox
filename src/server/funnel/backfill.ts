// `pnpm admin:backfill`: the funnel's one-time events and Google grants for accounts made
// before v6 (task 2.4), dated when they happened, so those users never count as new signups.
// Safe to run more than once.

import type { PrismaClient } from "@/generated/prisma/client";
import { hashGoogleSub } from "./server-events";

type Db = Pick<PrismaClient, "googleAccount" | "llmConnection" | "googleGrant" | "funnelEvent">;

export type BackfillCounts = { grants: number; events: number };

export async function backfillFunnel(db: Db, key: Buffer): Promise<BackfillCounts> {
  const accounts = await db.googleAccount.findMany({
    select: { userId: true, googleSub: true, createdAt: true, firstSyncCompletedAt: true },
  });
  const connections = await db.llmConnection.findMany({
    where: { status: "CONNECTED" },
    select: { userId: true, createdAt: true },
  });
  const grants = await db.googleGrant.createMany({
    data: accounts.map((a) => ({
      subHash: hashGoogleSub(key, a.googleSub),
      firstGrantedAt: a.createdAt,
    })),
    skipDuplicates: true,
  });
  const events = await db.funnelEvent.createMany({
    data: [
      ...accounts.map((a) => ({
        userId: a.userId,
        name: "CONSENT_GRANTED" as const,
        at: a.createdAt,
      })),
      ...accounts
        .filter((a) => a.firstSyncCompletedAt)
        .map((a) => ({
          userId: a.userId,
          name: "FIRST_BOARD_SEEN" as const,
          at: a.firstSyncCompletedAt!,
        })),
      ...connections.map((c) => ({
        userId: c.userId,
        name: "AI_CONNECTED" as const,
        at: c.createdAt,
      })),
    ],
    skipDuplicates: true,
  });
  return { grants: grants.count, events: events.count };
}
