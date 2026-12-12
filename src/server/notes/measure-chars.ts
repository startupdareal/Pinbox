// One-time: measure the conversations of notes made before v2 (D70). Those notes have
// threadChars = 0 because Pinbox never stored email text to measure later (D35), so Stats
// counts them as no time saved. This reads each one's thread again from Gmail, read-only,
// cleans it the way process-thread does, and saves only the character count.
//
// No AI call, nothing else on the note changes, and no email text is stored or logged:
// bodies live in memory for one thread at a time. Safe to run more than once: it only
// touches notes still at 0. Failed analyses (the gray fallback note) stay at 0 on purpose
// (PRD 0002 req. 34): only notes whose thread's last analysis succeeded are measured.

import type { PrismaClient } from "@/generated/prisma/client";
import { GoogleReconnectRequired } from "../auth/google-tokens";
import { cleanMessage } from "../gmail/clean";
import { GmailApiError, type GmailClient } from "../gmail/client";
import { visibleMessages } from "../gmail/save-thread";

export type MeasureCharsDeps = {
  db: Pick<PrismaClient, "note" | "googleAccount">;
  gmail: (userId: string) => Pick<GmailClient, "getThread">;
};

export type MeasureCharsResult = {
  /** Notes that now have a conversation length. */
  measured: number;
  /** Threads with no visible text left (e.g. every message trashed): still 0. */
  empty: number;
  /** Threads Gmail no longer has. */
  gone: number;
  /** Notes skipped because their Google account needs to sign in again. */
  needsReconnect: number;
  /** Other Gmail errors; running again retries them. */
  failed: number;
};

/** The cleaned conversation's length, as process-thread computes threadChars. */
export function conversationChars(
  thread: Parameters<typeof visibleMessages>[0],
  userEmail: string,
): number {
  return visibleMessages(thread, userEmail)
    .map(cleanMessage)
    .reduce((sum, message) => sum + message.fullChars, 0);
}

export async function measureNoteChars(
  deps: MeasureCharsDeps,
  options: { userId?: string; concurrency?: number } = {},
): Promise<MeasureCharsResult> {
  const result: MeasureCharsResult = {
    measured: 0,
    empty: 0,
    gone: 0,
    needsReconnect: 0,
    failed: 0,
  };
  const notes = await deps.db.note.findMany({
    where: {
      threadChars: 0,
      thread: { analysisState: "DONE" },
      ...(options.userId ? { userId: options.userId } : {}),
    },
    select: { id: true, userId: true, thread: { select: { gmailThreadId: true } } },
    orderBy: { createdAt: "asc" },
  });

  const byUser = new Map<string, typeof notes>();
  for (const note of notes) byUser.set(note.userId, [...(byUser.get(note.userId) ?? []), note]);

  for (const [userId, userNotes] of byUser) {
    const account = await deps.db.googleAccount.findUnique({
      where: { userId },
      select: { email: true, status: true },
    });
    if (!account || account.status !== "ACTIVE") {
      result.needsReconnect += userNotes.length;
      continue;
    }
    const gmail = deps.gmail(userId);
    let reconnect = false;
    const queue = [...userNotes];

    async function worker() {
      while (!reconnect) {
        const note = queue.shift();
        if (!note) return;
        try {
          const full = await gmail.getThread(note.thread.gmailThreadId, { format: "full" });
          const chars = conversationChars(full, account!.email);
          if (chars <= 0) {
            result.empty += 1;
            continue;
          }
          const { count } = await deps.db.note.updateMany({
            where: { id: note.id, threadChars: 0 },
            data: { threadChars: chars },
          });
          result.measured += count;
        } catch (error) {
          if (error instanceof GmailApiError && error.kind === "NOT_FOUND") result.gone += 1;
          else if (error instanceof GoogleReconnectRequired) {
            reconnect = true;
            result.needsReconnect += 1;
          } else result.failed += 1;
        }
      }
    }
    await Promise.all(Array.from({ length: options.concurrency ?? 4 }, worker));
    // Left in the queue when the account stopped working mid-run.
    if (reconnect) result.needsReconnect += queue.length;
  }
  return result;
}
