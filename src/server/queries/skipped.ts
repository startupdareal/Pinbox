import "server-only";
import type { PrismaClient, SkipReason } from "@/generated/prisma/client";
import { requireUser } from "../auth/session";
import { getDb } from "../db";
import { loadSyncStatus } from "./sync-status";

// The skipped list, /quadro/ignorados (PRD req. 28, 31; D7; task 6.7): every open skipped
// note, newest first, with the thread's subject, the sender, the reason and the date.

export type SkippedItem = {
  noteId: string;
  threadId: string;
  subject: string;
  sender: { name: string | null; email: string };
  reason: SkipReason;
  /** ISO time of the thread's last message. */
  sortAt: string;
};

export async function loadSkipped(
  db: Pick<PrismaClient, "note">,
  userId: string,
): Promise<SkippedItem[]> {
  const notes = await db.note.findMany({
    where: { userId, status: "OPEN", category: "SKIPPED" },
    orderBy: [{ sortAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      threadId: true,
      skipReason: true,
      sortAt: true,
      thread: {
        select: {
          subject: true,
          messages: {
            where: { isFromUser: false },
            orderBy: { sentAt: "desc" },
            take: 1,
            select: { fromName: true, fromEmail: true },
          },
        },
      },
    },
  });
  return notes.map((note) => {
    const from = note.thread.messages[0];
    return {
      noteId: note.id,
      threadId: note.threadId,
      subject: note.thread.subject,
      sender: { name: from?.fromName ?? null, email: from?.fromEmail.toLowerCase() ?? "" },
      reason: note.skipReason ?? "OTHER",
      sortAt: note.sortAt.toISOString(),
    };
  });
}

export type SkippedData = { items: SkippedItem[]; timeZone: string; now: string };

/** The signed-in user's skipped list. Redirects to /entrar when there is none. */
export async function getSkippedData(): Promise<SkippedData> {
  const user = await requireUser();
  const db = getDb();
  const [items, sync] = await Promise.all([loadSkipped(db, user.id), loadSyncStatus(db, user.id)]);
  return { items, timeZone: sync.timeZone, now: new Date().toISOString() };
}
