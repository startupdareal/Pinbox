// D1: after "Desconectar Gmail", delete everything made from the user's email right away.
// Kept: the user row, Settings, the LLM connection (the user's own setup, not email data)
// and the Google account row (status DISCONNECTED, no tokens), so signing in again works.
// v2 adds the Agenda's events and the LLM call log (PRD 0002 req. 43, 55; D1); v8 the AI
// board suggestions, whose names and reasons come from notes (PRD 0008, D210).

import type { PrismaClient } from "@/generated/prisma/client";
import { log as rootLog, type Logger } from "../log";

type Db = Pick<
  PrismaClient,
  | "$transaction"
  | "googleAccount"
  | "feedbackEvent"
  | "calendarEvent"
  | "llmCall"
  | "dailySummary"
  | "customBoard"
  | "boardSuggestion"
  | "contact"
  | "thread"
>;

export type DeletedCounts = {
  threads: number;
  contacts: number;
  customBoards: number;
  boardSuggestions: number;
  dailySummaries: number;
  feedbackEvents: number;
  calendarEvents: number;
  llmCalls: number;
};

/**
 * Deletes the user's email-derived data. Threads take their messages, notes and pins along,
 * and the notes take their time-saved entries (PRD 0004).
 */
export async function deleteEmailData(db: Db, userId: string): Promise<DeletedCounts> {
  const where = { where: { userId } };
  const [
    feedbackEvents,
    calendarEvents,
    llmCalls,
    dailySummaries,
    customBoards,
    boardSuggestions,
    contacts,
    threads,
  ] = await db.$transaction([
    db.feedbackEvent.deleteMany(where),
    db.calendarEvent.deleteMany(where),
    db.llmCall.deleteMany(where),
    db.dailySummary.deleteMany(where),
    db.customBoard.deleteMany(where),
    db.boardSuggestion.deleteMany(where),
    db.contact.deleteMany(where),
    db.thread.deleteMany(where),
  ]);
  return {
    threads: threads.count,
    contacts: contacts.count,
    customBoards: customBoards.count,
    boardSuggestions: boardSuggestions.count,
    dailySummaries: dailySummaries.count,
    feedbackEvents: feedbackEvents.count,
    calendarEvents: calendarEvents.count,
    llmCalls: llmCalls.count,
  };
}

/**
 * The delete-user-data job. Runs only while the account is still disconnected: if the user
 * signed in again before it ran, their new import must not be wiped.
 */
export async function runDeleteUserData(
  deps: { db: Db; log?: Logger },
  userId: string,
): Promise<"deleted" | "skipped"> {
  const log = deps.log ?? rootLog.child({ module: "delete-user-data" });
  const account = await deps.db.googleAccount.findUnique({
    where: { userId },
    select: { status: true },
  });
  if (account?.status !== "DISCONNECTED") {
    log.info("user data kept: account is connected again", { userId });
    return "skipped";
  }
  const counts = await deleteEmailData(deps.db, userId);
  log.info("user email data deleted", { userId, ...counts });
  return "deleted";
}
