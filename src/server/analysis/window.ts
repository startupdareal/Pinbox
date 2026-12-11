// Which conversations go to the AI (PRD 0002 req. 9, replacing D25): those whose last
// message falls inside the user's saved reading window, Settings.readWindowDays (7 by
// default, D28). Gmail still imports 30 days (D4) for contacts and search; older threads
// stay PENDING, without a Gmail fetch or an AI call, until a new message or a wider window
// brings them in. Every job checks the window when it runs, so narrowing it also stops
// queued work (D39).

import type { PrismaClient } from "@/generated/prisma/client";
import {
  DEFAULT_READ_WINDOW_DAYS,
  isReadWindowDays,
  readWindowStart,
  type ReadWindowDays,
} from "@/lib/read-window";

/** The user's saved window, or the default for an account without Settings. */
export async function savedReadWindowDays(
  db: Pick<PrismaClient, "settings">,
  userId: string,
): Promise<ReadWindowDays> {
  const row = await db.settings.findUnique({ where: { userId }, select: { readWindowDays: true } });
  return row && isReadWindowDays(row.readWindowDays)
    ? row.readWindowDays
    : DEFAULT_READ_WINDOW_DAYS;
}

/** Threads whose last message is before this aren't analysed. */
export function analysisCutoff(now: Date, days: ReadWindowDays): Date {
  return readWindowStart(now, days);
}
