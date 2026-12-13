// "Ativo" for the admin area (PRD 0006 req. 5, D126, D135): any signed-in page or action.
// At most one write per user per São Paulo day for the day row, and one every 10 minutes
// for User.lastSeenAt, remembered per process so most requests write nothing.

import type { PrismaClient } from "@/generated/prisma/client";
import { adminDay, dayAsDate } from "../admin/time";

type Db = Pick<PrismaClient, "userActivityDay" | "user">;

export const LAST_SEEN_EVERY_MS = 10 * 60_000;

type Seen = { day: string; lastSeenAt: number };
const seen = new Map<string, Seen>();

/** For tests: forget what this process already wrote. */
export function resetActivityMemory(): void {
  seen.clear();
}

export async function recordActivity(db: Db, userId: string, now = new Date()): Promise<void> {
  const day = adminDay(now);
  const before = seen.get(userId);
  const newDay = before?.day !== day;
  const refreshSeen = !before || now.getTime() - before.lastSeenAt >= LAST_SEEN_EVERY_MS;
  if (!newDay && !refreshSeen) return;
  // Remember first, so requests arriving together don't all write.
  seen.set(userId, { day, lastSeenAt: refreshSeen ? now.getTime() : before!.lastSeenAt });
  try {
    if (newDay) {
      await db.userActivityDay.createMany({
        data: [{ userId, day: dayAsDate(day) }],
        skipDuplicates: true,
      });
    }
    if (refreshSeen) {
      await db.user.updateMany({ where: { id: userId }, data: { lastSeenAt: now } });
    }
  } catch (error) {
    // Try again on the next request.
    if (before) seen.set(userId, before);
    else seen.delete(userId);
    throw error;
  }
}
