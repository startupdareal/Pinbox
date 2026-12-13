// The demo's made-up mailbox (task: public /demo). Built in the browser from the same seed
// as `pnpm db:seed` (prisma/seed-data.ts), shaped like the database rows prisma/seed.ts
// writes, so the demo's views can follow the real queries. Nothing here touches a server.
//
// Ids look like UUIDs (the screens and URL parsers expect them) and depend only on the
// seed's order, so what a visitor changed (state.ts) still applies on another day.

import type {
  ActionKind,
  AnalysisState,
  CalendarEventStatus,
  FeedbackKind,
  FollowUpOutcome,
  LlmCallPurpose,
  NoteCategory,
  NoteOverride,
  NoteStatus,
  RejectReason,
  SkipReason,
} from "@/generated/prisma/enums";
import { cardChars } from "@/server/notes/chars";
import {
  buildSeed,
  SEED_TIME_ZONE,
  SEED_USER_EMAIL,
  type SeedMessage,
  type SeedOutput,
} from "../../prisma/seed-data";
import { demoMoreData } from "./more-data";

export const DEMO_EMAIL = SEED_USER_EMAIL;
export const DEMO_TIME_ZONE = SEED_TIME_ZONE;

const HOUR = 3_600_000;
/** Same as prisma/seed.ts: automated senders don't become contacts. */
const NO_REPLY = /^(no-?reply|notifications?|calendar-noreply|mailer-daemon)@|noreply/i;

/** A stable UUID-shaped id: `kind` keeps threads, notes, events… apart. */
export function demoId(kind: number, n: number): string {
  return `d${kind}000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
}

export type DemoThread = {
  id: string;
  gmailThreadId: string;
  subject: string;
  /** Oldest first. */
  messages: SeedMessage[];
  firstMessageAt: Date;
  lastMessageAt: Date;
  analysisState: AnalysisState;
  noteId: string | null;
};

export type DemoNote = {
  id: string;
  threadId: string;
  /** What the AI said; where the note shows also depends on Settings and feedback. */
  llmCategory: NoteCategory;
  llmSkipReason: SkipReason | null;
  actionKind: ActionKind | null;
  title: string;
  summary: string;
  task: string | null;
  /** "YYYY-MM-DD". */
  dueDate: string | null;
  output: SeedOutput | null;
  /** As seeded; state.ts holds the visitor's changes. */
  status: NoteStatus;
  override: NoteOverride;
  threadChars: number;
  cardChars: number;
  sortAt: Date;
  createdAt: Date;
};

export type DemoEvent = {
  id: string;
  threadId: string;
  noteId: string;
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  location: string | null;
  participants: string[];
  status: CalendarEventStatus;
  reason: string;
};

export type DemoContact = {
  id: string;
  email: string;
  name: string;
  company: string | null;
  lastEmailAt: Date;
  emailsFromUser: number;
  threadIds: string[];
};

export type DemoFeedback = {
  id: string;
  threadId: string;
  kind: FeedbackKind;
  category: NoteCategory;
  reasons: RejectReason[];
  /** ISO time of the click. */
  at: string;
  calendarEventId?: string;
};

export type DemoLlmCall = {
  threadId: string | null;
  purpose: LlmCallPurpose;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
  at: Date;
};

export type DemoBoardSeed = { id: string; name: string; goal: string; pins: string[] };

/** One "Aguardando resposta" cycle (PRD 0005), shaped like a `FollowUp` row and its nudges. */
export type DemoCycle = {
  id: string;
  noteId: string;
  threadId: string;
  sentAt: Date;
  waitFor: string;
  recipient: { name: string; email: string; company: string | null };
  /** As seeded; the visitor's "Já cobrei por outro canal" clicks are in state.ts. */
  nudges: { id: string; at: Date; offChannel: boolean }[];
  /** The demo's fixed "Cobrar" text (req. 41). */
  nudgeText: string;
  autoReplyAt: Date | null;
  /** ANSWERED with `answeredAt`, else OPEN; the visitor's ✓ and 👎 close it (views.ts). */
  outcome: Extract<FollowUpOutcome, "OPEN" | "ANSWERED">;
  answeredAt: Date | null;
};

export type DemoWorld = {
  /** When the demo was opened: the seed's dates are relative to it. */
  builtAt: Date;
  threads: DemoThread[];
  notes: DemoNote[];
  events: DemoEvent[];
  contacts: DemoContact[];
  /** Feedback already in the seed (resolved and rejected notes). */
  feedback: DemoFeedback[];
  llmCalls: DemoLlmCall[];
  cycles: DemoCycle[];
  dailySummary: { text: string; periodStart: Date };
  board: DemoBoardSeed;
  firstSyncAt: Date;
};

export function buildWorld(now: Date): DemoWorld {
  const data = buildSeed(now, demoMoreData);
  const threads: DemoThread[] = [];
  const notes: DemoNote[] = [];
  const events: DemoEvent[] = [];
  const feedback: DemoFeedback[] = [];
  const llmCalls: DemoLlmCall[] = [];
  const contacts = new Map<string, DemoContact>();
  const threadIds = new Map<string, string>();

  const touch = (
    person: { name: string; email: string },
    at: Date,
    fromUser: boolean,
    id: string,
  ) => {
    if (person.email === SEED_USER_EMAIL || NO_REPLY.test(person.email)) return;
    const contact = contacts.get(person.email) ?? {
      id: demoId(4, contacts.size + 1),
      email: person.email,
      name: person.name,
      company: data.companies[person.email] ?? null,
      lastEmailAt: at,
      emailsFromUser: 0,
      threadIds: [],
    };
    if (at > contact.lastEmailAt) contact.lastEmailAt = at;
    if (fromUser) contact.emailsFromUser += 1;
    if (!contact.threadIds.includes(id)) contact.threadIds.push(id);
    contacts.set(person.email, contact);
  };

  data.threads.forEach((seed, index) => {
    const id = demoId(1, index + 1);
    threadIds.set(seed.gmailThreadId, id);
    const messages = [...seed.messages].sort((a, b) => +a.sentAt - +b.sentAt);
    const last = messages.at(-1)!;
    const note = seed.note;
    const noteId = note ? demoId(2, index + 1) : null;
    threads.push({
      id,
      gmailThreadId: seed.gmailThreadId,
      subject: seed.subject,
      messages,
      firstMessageAt: messages[0].sentAt,
      lastMessageAt: last.sentAt,
      analysisState: seed.analysisState,
      noteId,
    });
    for (const m of messages) {
      for (const person of [m.from, ...m.to, ...m.cc]) touch(person, m.sentAt, m.isFromUser, id);
    }
    if (!note || !noteId) return;

    const analyzedAt = new Date(last.sentAt.getTime() + 2 * 60_000);
    const actedAt = new Date(last.sentAt.getTime() + HOUR);
    const card = cardChars(note);
    notes.push({
      id: noteId,
      threadId: id,
      llmCategory: note.llmCategory,
      llmSkipReason: note.llmCategory === "SKIPPED" ? note.skipReason : null,
      actionKind: note.actionKind,
      title: note.title,
      summary: note.summary,
      task: note.task,
      dueDate: note.dueDate?.toISOString().slice(0, 10) ?? null,
      output: note.output,
      status: note.status,
      override: note.override,
      threadChars: note.threadChars,
      cardChars: card,
      sortAt: last.sentAt,
      createdAt: analyzedAt,
    });

    const addFeedback = (kind: FeedbackKind, category: NoteCategory, reasons: RejectReason[]) =>
      feedback.push({
        id: demoId(6, feedback.length + 1),
        threadId: id,
        kind,
        category,
        reasons,
        at: actedAt.toISOString(),
      });
    // An answered cycle resolves its note by itself: no click to record.
    if (note.status === "DONE" && note.category !== "AWAITING_REPLY") {
      addFeedback("DONE", note.category, []);
    }
    if (note.status === "REJECTED") addFeedback("REJECTED", note.category, note.rejectReasons);
    if (note.override === "NOT_IMPORTANT") addFeedback("NOT_IMPORTANT", note.llmCategory, []);

    const seedEvents: Omit<DemoEvent, "id" | "threadId" | "noteId">[] = [...note.events];
    if (note.dueDate) {
      seedEvents.push({
        title: note.title.slice(0, 60),
        start: note.dueDate,
        end: note.dueDate,
        allDay: true,
        location: null,
        participants: [],
        status: "DEADLINE",
        reason: "O e-mail tem uma data limite.",
      });
    }
    for (const event of seedEvents) {
      events.push({ ...event, id: demoId(3, events.length + 1), threadId: id, noteId });
    }

    // Token counts like prisma/seed.ts: Stats › Visão geral has something to show.
    const failed = seed.analysisState === "FAILED";
    for (let attempt = 0; attempt < (failed ? 2 : 1); attempt += 1) {
      llmCalls.push({
        threadId: id,
        purpose: "CLASSIFY",
        tokensIn: Math.ceil(note.threadChars / 3) + 900,
        tokensOut: failed ? 400 : Math.ceil(card / 3) + 150,
        latencyMs: 1800 + (note.threadChars % 2400),
        at: analyzedAt,
      });
    }
  });

  for (const [purpose, tokensIn, tokensOut, latencyMs] of [
    ["DAILY_SUMMARY", 2400, 220, 6100],
    ["BOARD_NAME", 300, 20, 1200],
    ["BOARD_RELEVANCE", 3800, 420, 7400],
  ] as const) {
    llmCalls.push({
      threadId: null,
      purpose,
      tokensIn,
      tokensOut,
      latencyMs,
      at: new Date(now.getTime() - HOUR),
    });
  }

  for (const extra of data.extraContacts) {
    contacts.set(extra.person.email, {
      id: demoId(4, contacts.size + 1),
      email: extra.person.email,
      name: extra.person.name,
      company: extra.person.company ?? null,
      lastEmailAt: extra.lastEmailAt,
      emailsFromUser: extra.emailsFromUser,
      threadIds: [],
    });
  }

  const cycles = data.followUps.flatMap((seed, i): DemoCycle[] => {
    const threadId = threadIds.get(seed.gmailThreadId);
    const thread = threads.find((t) => t.id === threadId);
    if (!thread?.noteId) return [];
    return [
      {
        id: demoId(7, i + 1),
        noteId: thread.noteId,
        threadId: thread.id,
        sentAt: seed.sentAt,
        waitFor: seed.waitFor,
        recipient: {
          name: seed.recipient.name,
          email: seed.recipient.email,
          company: seed.recipient.company ?? null,
        },
        nudges: seed.nudges.map((n, j) => ({ ...n, id: demoId(8, (i + 1) * 100 + j) })),
        nudgeText: seed.nudgeText,
        autoReplyAt: seed.autoReplyAt ?? null,
        outcome: seed.answeredAt ? "ANSWERED" : "OPEN",
        answeredAt: seed.answeredAt ?? null,
      },
    ];
  });

  return {
    builtAt: now,
    threads,
    cycles,
    notes,
    events,
    contacts: [...contacts.values()],
    feedback,
    llmCalls,
    dailySummary: data.dailySummary,
    board: {
      id: demoId(5, 1),
      name: data.customBoard.name,
      goal: data.customBoard.goal,
      pins: data.customBoard.pins.flatMap((pin) => threadIds.get(pin.gmailThreadId) ?? []),
    },
    // "Desde o início" in Stats starts with the oldest note, so the chart has weeks to show.
    firstSyncAt: notes.reduce((first, n) => (n.createdAt < first ? n.createdAt : first), now),
  };
}
