// What the two "Aguardando resposta" settings do to existing data (PRD 0005 req. 13, 34).
//   - The wait (2, 3, 5 or 7 business days) or the time zone changed: every open cycle's
//     `dueAt` is computed again (D105), in one transaction.
//   - The switch turned off: nothing moves; the queries hide the post-its (D13 exception).
//   - The switch turned back on (D112): each thread inside the saved window whose last
//     real message is the user's, with no open cycle and no rejected note, is analyzed
//     again, so emails sent meanwhile become post-its. No AI call happens here.

import type { PrismaClient } from "@/generated/prisma/client";
import { DEFAULT_FOLLOW_UP_DAYS, dueAtFor, isFollowUpDays } from "@/lib/awaiting";
import { isReadWindowDays, readWindowStart, DEFAULT_READ_WINDOW_DAYS } from "@/lib/read-window";
import type { Address } from "../gmail/parse";
import { OPEN_CYCLE } from "./cycle";
import { awaitingCandidate } from "./prefilter";

type Db = Pick<PrismaClient, "settings" | "followUp" | "thread" | "$transaction">;

/** D105: `dueAt` of every open cycle from the saved wait and zone. Returns how many. */
export async function recomputeDueDates(db: Db, userId: string): Promise<number> {
  const settings = await db.settings.findUnique({
    where: { userId },
    select: { followUpAfterBusinessDays: true, timeZone: true },
  });
  const stored = settings?.followUpAfterBusinessDays ?? DEFAULT_FOLLOW_UP_DAYS;
  const days = isFollowUpDays(stored) ? stored : DEFAULT_FOLLOW_UP_DAYS;
  const timeZone = settings?.timeZone ?? "America/Sao_Paulo";
  return db.$transaction(async (tx) => {
    const cycles = await tx.followUp.findMany({
      where: { userId, ...OPEN_CYCLE },
      select: { id: true, sentAt: true, lastNudgeAt: true },
    });
    for (const cycle of cycles) {
      await tx.followUp.update({
        where: { id: cycle.id },
        data: { dueAt: dueAtFor(cycle, days, timeZone) },
      });
    }
    return cycles.length;
  });
}

const addresses = (json: unknown): Address[] =>
  Array.isArray(json)
    ? json.flatMap((a) =>
        a && typeof a === "object" && typeof (a as Address).email === "string"
          ? [{ name: (a as Address).name ?? null, email: (a as Address).email }]
          : [],
      )
    : [];

/**
 * D112: marks the threads that may be waiting for a reply as PENDING, for the caller to
 * queue (analyze-pending). Returns how many.
 */
export async function markAwaitingCandidates(
  db: Db,
  userId: string,
  userEmail: string,
  now: Date,
): Promise<number> {
  const settings = await db.settings.findUnique({
    where: { userId },
    select: { readWindowDays: true },
  });
  const readWindowDays =
    settings && isReadWindowDays(settings.readWindowDays)
      ? settings.readWindowDays
      : DEFAULT_READ_WINDOW_DAYS;
  const threads = await db.thread.findMany({
    where: {
      userId,
      lastMessageAt: { gte: readWindowStart(now, readWindowDays) },
      analysisState: { not: "PENDING" },
      followUps: { none: OPEN_CYCLE },
      OR: [{ note: null }, { note: { status: { not: "REJECTED" } } }],
    },
    select: {
      id: true,
      messages: {
        orderBy: { sentAt: "asc" },
        select: {
          sentAt: true,
          isFromUser: true,
          isAutoReply: true,
          isBounce: true,
          toAddresses: true,
          ccAddresses: true,
        },
      },
    },
  });
  const ids = threads
    .filter(
      (t) =>
        awaitingCandidate(
          t.messages.map((m) => ({
            ...m,
            to: addresses(m.toAddresses),
            cc: addresses(m.ccAddresses),
          })),
          { showAwaitingReply: true, readWindowDays },
          userEmail,
          now,
        ).candidate,
    )
    .map((t) => t.id);
  if (ids.length === 0) return 0;
  await db.thread.updateMany({
    where: { id: { in: ids }, userId },
    data: { analysisState: "PENDING", analysisAttempts: 0 },
  });
  return ids.length;
}
