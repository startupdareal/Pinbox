// The time zone defaults to the browser's (PRD req. 54; task 10.5). On the first visit
// after sign-in the browser sends its zone; it's saved only while the user has never set
// one (timeZoneSetAt is null), so it never overrides a choice made in Settings.

import type { PrismaClient } from "@/generated/prisma/client";
import { isTimeZone } from "@/lib/settings";

export async function adoptBrowserTimeZone(
  db: Pick<PrismaClient, "settings">,
  userId: string,
  timeZone: unknown,
  now: Date = new Date(),
): Promise<"adopted" | "already_set" | "invalid"> {
  if (typeof timeZone !== "string" || !isTimeZone(timeZone)) return "invalid";
  const { count } = await db.settings.updateMany({
    where: { userId, timeZoneSetAt: null },
    data: { timeZone, timeZoneSetAt: now },
  });
  return count > 0 ? "adopted" : "already_set";
}
