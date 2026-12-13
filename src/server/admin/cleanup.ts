// The admin area's daily clean-up (PRD 0006; D136, D146, D163): access-log rows after
// 2 years, funnel events without a user after 13 months, Gmail call counts after 7 days.

import type { PrismaClient } from "@/generated/prisma/client";

export const ACCESS_LOG_KEEP_MONTHS = 24;
export const ANONYMOUS_FUNNEL_KEEP_MONTHS = 13;
export const GMAIL_USAGE_KEEP_DAYS = 7;

function monthsBefore(now: Date, months: number): Date {
  const at = new Date(now);
  at.setUTCMonth(at.getUTCMonth() - months);
  return at;
}

export type CleanupCounts = { accessLog: number; funnelEvents: number; gmailMinutes: number };

export async function runAdminCleanup(
  db: Pick<PrismaClient, "adminAccessLog" | "funnelEvent" | "gmailApiMinute">,
  now = new Date(),
): Promise<CleanupCounts> {
  const accessLog = await db.adminAccessLog.deleteMany({
    where: { at: { lt: monthsBefore(now, ACCESS_LOG_KEEP_MONTHS) } },
  });
  const funnelEvents = await db.funnelEvent.deleteMany({
    where: { userId: null, at: { lt: monthsBefore(now, ANONYMOUS_FUNNEL_KEEP_MONTHS) } },
  });
  const gmailMinutes = await db.gmailApiMinute.deleteMany({
    where: { minute: { lt: new Date(now.getTime() - GMAIL_USAGE_KEEP_DAYS * 86_400_000) } },
  });
  return {
    accessLog: accessLog.count,
    funnelEvents: funnelEvents.count,
    gmailMinutes: gmailMinutes.count,
  };
}
