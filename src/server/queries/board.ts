import "server-only";
import type {
  LlmConnectionStatus,
  LlmErrorKind,
  PrismaClient,
  SkipReason,
} from "@/generated/prisma/client";
import type { BoardNote } from "@/lib/board";
import type { SyncStatusData } from "@/lib/sync-status";
import { requireUser } from "../auth/session";
import { getDb } from "../db";
import { analysisCutoff } from "../analysis/window";
import { loadSyncStatus } from "./sync-status";

// The board's notes (task 6.1): every open note that isn't skipped, newest first, with
// what a note shows (PRD req. 25) and the people search looks at (req. 27). Filters and
// search run on this list in the page (lib/board.ts). The list is bounded by the 30-day
// import window (D4) and the lifecycle (req. 29), so it is loaded whole.

export async function loadBoardNotes(
  db: Pick<PrismaClient, "note">,
  userId: string,
  /** Only the notes pinned to this custom board (9.3). */
  customBoardId?: string,
): Promise<BoardNote[]> {
  const notes = await db.note.findMany({
    where: {
      userId,
      status: "OPEN",
      category: { not: "SKIPPED" },
      ...(customBoardId ? { thread: { pins: { some: { boardId: customBoardId } } } } : {}),
    },
    orderBy: [{ sortAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      threadId: true,
      category: true,
      actionKind: true,
      title: true,
      summary: true,
      task: true,
      dueDate: true,
      sortAt: true,
      thread: {
        select: {
          messageCount: true,
          analysisState: true,
          // The sender: the newest message not from the user.
          messages: {
            where: { isFromUser: false },
            orderBy: { sentAt: "desc" },
            take: 1,
            select: { fromName: true, fromEmail: true },
          },
          contacts: { select: { contact: { select: { email: true, name: true, company: true } } } },
        },
      },
    },
  });

  return notes.map((note): BoardNote => {
    const { thread } = note;
    const from = thread.messages[0];
    const contacts = thread.contacts.map(({ contact }) => contact);
    // Every thread with a note has an inbound message (D10); the first contact is a guard.
    const email = from?.fromEmail.toLowerCase() ?? contacts[0]?.email ?? "";
    const contact = contacts.find((c) => c.email === email);
    return {
      id: note.id,
      threadId: note.threadId,
      category: note.category as BoardNote["category"],
      actionKind: note.actionKind,
      title: note.title,
      summary: note.summary,
      task: note.task,
      dueDate: note.dueDate?.toISOString().slice(0, 10) ?? null,
      sortAt: note.sortAt.toISOString(),
      messageCount: thread.messageCount,
      sender: {
        name: from?.fromName ?? contact?.name ?? null,
        email,
        company: contact?.company ?? null,
      },
      people: contacts.flatMap((c) => (c.name ? [c.name, c.email] : [c.email])),
      failed: thread.analysisState === "FAILED",
    };
  });
}

/** Open skipped notes by reason; every reason present, zero when none. */
export async function countSkipped(
  db: Pick<PrismaClient, "note">,
  userId: string,
): Promise<Record<SkipReason, number>> {
  const groups = await db.note.groupBy({
    by: ["skipReason"],
    where: { userId, status: "OPEN", category: "SKIPPED" },
    _count: { _all: true },
  });
  const counts: Record<SkipReason, number> = {
    NEWSLETTER: 0,
    NOTIFICATION: 0,
    RECEIPT: 0,
    PROMOTION: 0,
    OTHER: 0,
  };
  // A skipped note without a reason (shouldn't happen) counts as Other.
  for (const group of groups) counts[group.skipReason ?? "OTHER"] += group._count._all;
  return counts;
}

export type BoardData = {
  notes: BoardNote[];
  sync: SyncStatusData;
  timeZone: string;
  /** Settings → "Inclinar post-its" (D14). */
  tilt: boolean;
  /** ISO time the page was made: relative times and the date heading use it. */
  now: string;
  /** The latest daily summary (PRD req. 22), or null before the first one. */
  summary: { text: string; periodStart: string } | null;
  /** Settings → daily summary time, "HH:MM" (req. 23). */
  summaryTime: string;
  /** Open skipped notes now, by reason: the card's "Ignorados" (D24) and the strip (6.7). */
  skippedByReason: Record<SkipReason, number>;
  /** The AI connection's state, for the no-AI and error states (D2, D8). */
  llm: { status: LlmConnectionStatus; lastError: LlmErrorKind | null };
  /** Threads waiting for analysis (PENDING). */
  waiting: number;
};

/** Everything the board page shows (6.3). */
export async function loadBoard(
  db: Pick<
    PrismaClient,
    "note" | "googleAccount" | "settings" | "dailySummary" | "llmConnection" | "thread"
  >,
  userId: string,
  now: Date,
): Promise<BoardData> {
  const [notes, sync, settings, summary, skippedByReason, llm, waiting] = await Promise.all([
    loadBoardNotes(db, userId),
    loadSyncStatus(db, userId),
    db.settings.findUnique({
      where: { userId },
      select: { tiltNotes: true, dailySummaryTime: true },
    }),
    db.dailySummary.findFirst({
      where: { userId },
      orderBy: { periodEnd: "desc" },
      select: { text: true, periodStart: true },
    }),
    countSkipped(db, userId),
    db.llmConnection.findUnique({ where: { userId }, select: { status: true, lastError: true } }),
    // Only threads that will be analysed (D25), so the notice clears when they're done.
    db.thread.count({
      where: { userId, analysisState: "PENDING", lastMessageAt: { gte: analysisCutoff(now) } },
    }),
  ]);
  return {
    notes,
    sync,
    timeZone: sync.timeZone,
    tilt: settings?.tiltNotes ?? true,
    now: now.toISOString(),
    summary: summary && { text: summary.text, periodStart: summary.periodStart.toISOString() },
    summaryTime: settings?.dailySummaryTime ?? "08:00",
    skippedByReason,
    llm: llm ?? { status: "NOT_CONFIGURED", lastError: null },
    waiting,
  };
}

/** The signed-in user's board. Redirects to /entrar when there is none. */
export async function getBoardData(): Promise<BoardData> {
  const user = await requireUser();
  return loadBoard(getDb(), user.id, new Date());
}
