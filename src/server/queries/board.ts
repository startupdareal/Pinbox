import "server-only";
import type {
  LlmConnectionStatus,
  LlmErrorKind,
  Prisma,
  PrismaClient,
  SkipReason,
} from "@/generated/prisma/client";
import { awaitingState, waitingSince } from "@/lib/awaiting";
import type { BoardAwaiting, BoardNote } from "@/lib/board";
import type { BoardNoteCategory } from "@/lib/copy";
import { gmailThreadUrl } from "@/lib/gmail-link";
import { readWindowStart, type ReadWindowDays } from "@/lib/read-window";
import type { SyncStatusData } from "@/lib/sync-status";
import { requireUser } from "../auth/session";
import { getDb } from "../db";
import { switchedOffCategories, switchesFrom } from "../analysis/board-category";
import { analysisCutoff, savedReadWindowDays } from "../analysis/window";
import { loadSyncStatus } from "./sync-status";
import { noteTime } from "@/lib/time-saved";

// The board's notes (task 6.1): every open note that isn't skipped, newest first, with
// what a note shows (PRD req. 25) and the people search looks at (req. 27). Filters and
// search run on this list in the page (lib/board.ts). The list is bounded by the 30-day
// import window (D4) and the lifecycle (req. 29), so it is loaded whole. v2: only threads
// whose last message is inside the reading window (PRD 0002 req. 8), when one is given.
// v5 (PRD 0005 req. 12, D103): an open Aguardando resposta post-it ignores the window; a
// resolved one counts it from when its cycle closed or got its reply. With the switch
// off they're all hidden, and nothing else moves (req. 34).

/** The `where` for the reading window, with the Aguardando exemption. Exported for tests. */
export function windowFilter(
  windowStart: Date | undefined,
  showAwaiting: boolean,
): Prisma.NoteWhereInput {
  if (!showAwaiting) {
    return {
      category: { notIn: ["SKIPPED", "AWAITING_REPLY"] },
      ...(windowStart ? { thread: { lastMessageAt: { gte: windowStart } } } : {}),
    };
  }
  if (!windowStart) return { category: { not: "SKIPPED" } };
  return {
    OR: [
      {
        category: { notIn: ["SKIPPED", "AWAITING_REPLY"] },
        thread: { lastMessageAt: { gte: windowStart } },
      },
      { category: "AWAITING_REPLY", status: "OPEN" },
      {
        category: "AWAITING_REPLY",
        status: "DONE",
        followUps: {
          some: {
            OR: [{ closedAt: { gte: windowStart } }, { answeredAt: { gte: windowStart } }],
          },
        },
      },
    ],
  };
}

export async function loadBoardNotes(
  db: Pick<PrismaClient, "note">,
  userId: string,
  /** Only the notes pinned to this custom board (9.3). */
  customBoardId?: string,
  /** Only threads whose last message is at or after this (the reading window). */
  windowStart?: Date,
  /** Also the notes marked done, for "Resolvidos" (PRD 0002 req. 13): the main board. */
  withResolved = false,
  /** Settings › "Aguardando resposta" (PRD 0005 req. 34). */
  showAwaiting = true,
  /** For the Aguardando post-its: the clock for their state, the account for Gmail links. */
  { now = new Date(), accountEmail = null }: { now?: Date; accountEmail?: string | null } = {},
): Promise<BoardNote[]> {
  const notes = await db.note.findMany({
    where: {
      userId,
      status: withResolved ? { in: ["OPEN", "DONE"] } : "OPEN",
      ...(customBoardId ? { thread: { pins: { some: { boardId: customBoardId } } } } : {}),
      ...windowFilter(windowStart, showAwaiting),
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
      status: true,
      cardChars: true,
      timeEntries: { select: { newChars: true, cardChars: true, noTimeData: true } },
      // PRD 0005: the newest cycle, for an Aguardando post-it.
      followUps: LATEST_CYCLE,
      thread: {
        select: {
          gmailThreadId: true,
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
    const awaiting =
      note.category === "AWAITING_REPLY" && note.followUps[0]
        ? boardAwaiting(note.followUps[0], note.status === "OPEN", now, {
            gmailUrl: gmailThreadUrl(thread.gmailThreadId, accountEmail),
          })
        : null;
    return {
      id: note.id,
      threadId: note.threadId,
      category: note.category as BoardNote["category"],
      awaiting,
      resolved: note.status === "DONE",
      time: noteTime(note.timeEntries, note.cardChars),
      actionKind: note.actionKind,
      title: note.title,
      summary: note.summary,
      task: note.task,
      dueDate: note.dueDate?.toISOString().slice(0, 10) ?? null,
      sortAt: (awaiting ? awaitingSortAt(awaiting) : note.sortAt).toISOString(),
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

/** The newest cycle of a note, as `boardAwaiting` reads it (board and conversation page). */
export const LATEST_CYCLE = {
  orderBy: { sentAt: "desc" },
  take: 1,
  select: {
    outcome: true,
    sentAt: true,
    lastNudgeAt: true,
    dueAt: true,
    bouncedAt: true,
    autoReplyAt: true,
    waitFor: true,
    recipientName: true,
    recipientCompany: true,
    recipientEmail: true,
    nudgesInThread: true,
    nudgesOffChannel: true,
  },
} as const;

type CycleRow = {
  outcome: BoardAwaiting["outcome"];
  sentAt: Date;
  lastNudgeAt: Date | null;
  dueAt: Date;
  bouncedAt: Date | null;
  autoReplyAt: Date | null;
  waitFor: string;
  recipientName: string | null;
  recipientCompany: string | null;
  recipientEmail: string;
  nudgesInThread: number;
  nudgesOffChannel: number;
};

/** The post-it's cycle as the page gets it; the state only while it's open (req. 11). */
export function boardAwaiting(
  cycle: CycleRow,
  open: boolean,
  now: Date,
  { gmailUrl }: { gmailUrl: string },
): BoardAwaiting {
  const iso = (d: Date | null) => d?.toISOString() ?? null;
  return {
    state: open ? awaitingState(cycle, now) : null,
    outcome: cycle.outcome,
    sentAt: cycle.sentAt.toISOString(),
    lastNudgeAt: iso(cycle.lastNudgeAt),
    dueAt: cycle.dueAt.toISOString(),
    bouncedAt: iso(cycle.bouncedAt),
    autoReplyAt: iso(cycle.autoReplyAt),
    waitFor: cycle.waitFor,
    recipient: {
      name: cycle.recipientName,
      email: cycle.recipientEmail,
      company: cycle.recipientCompany,
    },
    nudgesInThread: cycle.nudgesInThread,
    nudgesOffChannel: cycle.nudgesOffChannel,
    gmailUrl,
  };
}

/**
 * Where the post-it sorts (req. 26): Hora de cobrar by `dueAt`, Não foi entregue by the
 * bounce, a waiting one by the last send. Every key is in the past, so "newest first"
 * puts the ones that just became due at the top.
 */
function awaitingSortAt(awaiting: BoardAwaiting): Date {
  if (awaiting.state === "UNDELIVERED" && awaiting.bouncedAt) return new Date(awaiting.bouncedAt);
  if (awaiting.state === "DUE") return new Date(awaiting.dueAt);
  return waitingSince({
    sentAt: new Date(awaiting.sentAt),
    lastNudgeAt: awaiting.lastNudgeAt ? new Date(awaiting.lastNudgeAt) : null,
  });
}

/** Open skipped notes by reason; every reason present, zero when none. */
export async function countSkipped(
  db: Pick<PrismaClient, "note">,
  userId: string,
  windowStart?: Date,
): Promise<Record<SkipReason, number>> {
  const groups = await db.note.groupBy({
    by: ["skipReason"],
    where: {
      userId,
      status: "OPEN",
      category: "SKIPPED",
      ...(windowStart ? { thread: { lastMessageAt: { gte: windowStart } } } : {}),
    },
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
  /** The window the board shows (`?dias=`, else the saved one) and the saved one (D37). */
  readWindow: { active: ReadWindowDays; saved: ReadWindowDays };
  /** Categories switched off in Settings › "O que vira post-it": no filter button. */
  hiddenCategories: BoardNoteCategory[];
};

/** Everything the board page shows (6.3). */
export async function loadBoard(
  db: Pick<
    PrismaClient,
    "note" | "googleAccount" | "settings" | "dailySummary" | "llmConnection" | "thread"
  >,
  userId: string,
  now: Date,
  /** `?dias=` (D37); null shows the saved window. */
  requestedDays: ReadWindowDays | null = null,
): Promise<BoardData> {
  const saved = await savedReadWindowDays(db, userId);
  const active = requestedDays ?? saved;
  const windowStart = readWindowStart(now, active);
  const [awaitingSetting, account] = await Promise.all([
    db.settings.findUnique({ where: { userId }, select: { showAwaitingReply: true } }),
    db.googleAccount.findUnique({ where: { userId }, select: { email: true } }),
  ]);
  const showAwaiting = awaitingSetting?.showAwaitingReply ?? true;
  const [notes, sync, settings, summary, skippedByReason, llm, waiting] = await Promise.all([
    loadBoardNotes(db, userId, undefined, windowStart, true, showAwaiting, {
      now,
      accountEmail: account?.email ?? null,
    }),
    loadSyncStatus(db, userId),
    db.settings.findUnique({
      where: { userId },
      select: {
        tiltNotes: true,
        dailySummaryTime: true,
        showNeedsReply: true,
        showNeedsAction: true,
        showDeadlines: true,
        showGoodToKnow: true,
        showNewsletters: true,
      },
    }),
    db.dailySummary.findFirst({
      where: { userId },
      orderBy: { periodEnd: "desc" },
      select: { text: true, periodStart: true },
    }),
    countSkipped(db, userId, windowStart),
    db.llmConnection.findUnique({ where: { userId }, select: { status: true, lastError: true } }),
    // Only threads that will be analysed (the saved window, even when the board shows
    // another), so the notice clears when they're done.
    db.thread.count({
      where: {
        userId,
        analysisState: "PENDING",
        lastMessageAt: { gte: analysisCutoff(now, saved) },
      },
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
    readWindow: { active, saved },
    hiddenCategories: [
      ...switchedOffCategories(switchesFrom(settings)),
      ...(showAwaiting ? [] : (["AWAITING_REPLY"] as const)),
    ],
  };
}

/** The signed-in user's board. Redirects to /entrar when there is none. */
export async function getBoardData(
  requestedDays: ReadWindowDays | null = null,
): Promise<BoardData> {
  const user = await requireUser();
  return loadBoard(getDb(), user.id, new Date(), requestedDays);
}
