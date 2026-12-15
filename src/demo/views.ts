// What each demo screen shows: the real queries (src/server/queries) redone over the demo's
// mailbox and the visitor's changes. Pure: (world, state, now) in, screen props out.

import type { NoteCategory, NoteOverride, NoteStatus, SkipReason } from "@/generated/prisma/enums";
import {
  eventDay,
  eventOnDay,
  LIST_DAYS,
  weekDays,
  type AgendaEvent,
  type AgendaParams,
} from "@/lib/agenda";
import {
  awaitingSortAt,
  boardAwaiting,
  DEFAULT_FOLLOW_UP_DAYS,
  dueAtFor,
  isFollowUpDays,
  type CycleRow,
} from "@/lib/awaiting";
import { awaitingReasons } from "@/lib/awaiting-copy";
import {
  countSuggestions,
  IN_USE_DAYS,
  suggestionAnswer,
  suggestionReason,
  summarizeSuggestions,
  type StatsSuggestions,
} from "@/lib/board-suggestions";
import type { BoardAwaiting, BoardNote } from "@/lib/board";
import type { ContactRow } from "@/lib/contacts";
import {
  agendaCategory,
  contactStatusLabel,
  llmProviderLabel,
  type BoardCategory,
} from "@/lib/copy";
import { formatDayRelative } from "@/lib/format";
import { addDays, localDay } from "@/lib/local-day";
import { readWindowStart, type ReadWindowDays } from "@/lib/read-window";
import {
  createdByCategory,
  REJECTION_CATEGORIES,
  statsRange,
  summarizeCoverage,
  awaitingTotals,
  summarizeClosedConversations,
  summarizeRejections,
  summarizeTrust,
  type PeriodNoteCount,
  type RejectionEvent,
  type StatsPeriod,
} from "@/lib/stats";
import type { SyncStatusData } from "@/lib/sync-status";
import { groupLedger, noteTime, summarizeLedger, type LedgerEntry } from "@/lib/time-saved";
import {
  boardCategory,
  switchedOffCategories,
  switchesFrom,
} from "@/server/analysis/board-category";
import { contactStatus } from "@/server/contacts/status";
import type { AgendaData } from "@/server/queries/agenda";
import type { BoardData } from "@/server/queries/board";
import type { BoardNoteCategory } from "@/lib/copy";
import type { ConversationData } from "@/server/queries/conversation";
import type { SkippedItem } from "@/server/queries/skipped";
import type { StatsData } from "@/server/queries/stats";
import type { DemoBoard, DemoState } from "./store";
import {
  DEMO_EMAIL,
  type DemoCycle,
  type DemoEvent,
  type DemoNote,
  type DemoThread,
  type DemoWorld,
} from "./world";

/** A note as it stands now: the seed, the visitor's clicks and the Settings switches. */
export type LiveNote = DemoNote & {
  status: NoteStatus;
  override: NoteOverride;
  category: NoteCategory;
  skipReason: SkipReason | null;
};

export function liveNote(note: DemoNote, state: DemoState): LiveNote {
  const changed = state.notes[note.id];
  const status = changed?.status ?? note.status;
  const override = changed?.override ?? note.override;
  const placement = boardCategory(
    { category: note.llmCategory, skipReason: note.llmSkipReason },
    switchesFrom(state.settings),
    override,
  );
  return { ...note, status, override, ...placement };
}

export function liveNotes(world: DemoWorld, state: DemoState): LiveNote[] {
  return world.notes.map((note) => liveNote(note, state));
}

const threadById = (world: DemoWorld) => new Map(world.threads.map((t) => [t.id, t]));

// ─── "Aguardando resposta" (PRD 0005 req. 41) ───────────────────────────────

/** "Avisar para cobrar depois de", as saved. */
const followUpDays = (state: DemoState) => {
  const days = state.settings.followUpAfterBusinessDays;
  return isFollowUpDays(days) ? days : DEFAULT_FOLLOW_UP_DAYS;
};

/** A cycle as it stands now: the seed, the visitor's follow-ups, and the note's ✓ or 👎. */
export type LiveCycle = CycleRow & {
  id: string;
  noteId: string;
  threadId: string;
  nudges: { at: Date; offChannel: boolean }[];
  answeredAt: Date | null;
  closedAt: Date | null;
  nudgeText: string;
};

export function liveCycle(cycle: DemoCycle, note: LiveNote, state: DemoState): LiveCycle {
  const nudges = [
    ...cycle.nudges,
    ...state.nudges
      .filter((n) => n.noteId === cycle.noteId)
      .map((n) => ({ at: new Date(n.at), offChannel: true })),
  ].sort((a, b) => +a.at - +b.at);
  const lastNudgeAt = nudges.at(-1)?.at ?? null;
  // The ✓ closes the cycle (CLOSED_BY_USER) and 👎 rejects it, as feedback.ts does.
  const closedClick =
    cycle.outcome === "OPEN" && note.status === "DONE"
      ? state.feedback.findLast((f) => f.threadId === note.threadId && f.kind === "DONE")
      : undefined;
  const outcome =
    cycle.outcome !== "OPEN"
      ? cycle.outcome
      : note.status === "DONE"
        ? "CLOSED_BY_USER"
        : note.status === "REJECTED"
          ? "REJECTED"
          : "OPEN";
  return {
    id: cycle.id,
    noteId: cycle.noteId,
    threadId: cycle.threadId,
    outcome,
    sentAt: cycle.sentAt,
    lastNudgeAt,
    dueAt: dueAtFor(
      { sentAt: cycle.sentAt, lastNudgeAt },
      followUpDays(state),
      state.settings.timeZone,
    ),
    bouncedAt: null,
    autoReplyAt: cycle.autoReplyAt,
    waitFor: cycle.waitFor,
    recipientName: cycle.recipient.name,
    recipientCompany: cycle.recipient.company,
    recipientEmail: cycle.recipient.email,
    nudgesInThread: nudges.filter((n) => !n.offChannel).length,
    nudgesOffChannel: nudges.filter((n) => n.offChannel).length,
    nudges,
    answeredAt: cycle.answeredAt,
    closedAt: closedClick ? new Date(closedClick.at) : null,
    nudgeText: cycle.nudgeText,
  };
}

/** Every cycle with its note as it stands now. */
export function liveCycles(world: DemoWorld, state: DemoState): LiveCycle[] {
  const notes = new Map(liveNotes(world, state).map((n) => [n.id, n]));
  return world.cycles.map((c) => liveCycle(c, notes.get(c.noteId)!, state));
}

/** The demo's threads aren't in anyone's Gmail: links open the inbox. */
const DEMO_GMAIL_URL = "https://mail.google.com/mail/u/0/#inbox";

function noteAwaiting(
  world: DemoWorld,
  state: DemoState,
  note: LiveNote,
  now: Date,
): { cycle: LiveCycle; awaiting: BoardAwaiting } | null {
  if (note.category !== "AWAITING_REPLY") return null;
  const seed = world.cycles.find((c) => c.noteId === note.id);
  if (!seed) return null;
  const cycle = liveCycle(seed, note, state);
  return {
    cycle,
    awaiting: boardAwaiting(cycle, note.status === "OPEN", now, { gmailUrl: DEMO_GMAIL_URL }),
  };
}

/** The newest message not from the user: the note's sender. */
function sender(thread: DemoThread) {
  return thread.messages.filter((m) => !m.isFromUser).at(-1)?.from ?? null;
}

function toBoardNote(
  world: DemoWorld,
  state: DemoState,
  thread: DemoThread,
  note: LiveNote,
  now: Date,
): BoardNote {
  const from = sender(thread);
  const contacts = world.contacts.filter((c) => c.threadIds.includes(thread.id));
  // Every Aguardando thread may have no inbound message: the first contact is the guard.
  const email = from?.email.toLowerCase() ?? contacts[0]?.email ?? "";
  const contact = contacts.find((c) => c.email === email);
  const awaiting = noteAwaiting(world, state, note, now)?.awaiting ?? null;
  return {
    id: note.id,
    threadId: note.threadId,
    category: note.category as BoardNote["category"],
    awaiting,
    resolved: note.status === "DONE",
    // One entry per demo note until the demo gets its own ledger (task 7.2).
    time: noteTime(
      [
        {
          newChars: note.threadChars,
          cardChars: note.cardChars,
          noTimeData: note.threadChars <= 0,
        },
      ],
      note.cardChars,
    ),
    actionKind: note.actionKind,
    title: note.title,
    summary: note.summary,
    task: note.task,
    dueDate: note.dueDate,
    sortAt: (awaiting ? awaitingSortAt(awaiting) : note.sortAt).toISOString(),
    messageCount: thread.messages.length,
    sender: { name: from?.name ?? contact?.name ?? null, email, company: contact?.company ?? null },
    people: contacts.flatMap((c) => (c.name ? [c.name, c.email] : [c.email])),
    failed: thread.analysisState === "FAILED",
  };
}

/**
 * loadBoardNotes: open notes on the board (and resolved ones for the main board). An open
 * Aguardando post-it ignores the reading window; a resolved one counts it from when its
 * cycle closed or got its reply (PRD 0005 req. 12, D103). Switched off, they're hidden.
 */
function boardNotes(
  world: DemoWorld,
  state: DemoState,
  now: Date,
  options: { windowStart: Date; withResolved: boolean; pins?: readonly string[] },
): BoardNote[] {
  const threads = threadById(world);
  const showAwaiting = state.settings.showAwaitingReply;
  const inWindow = (note: LiveNote) => {
    if (note.category !== "AWAITING_REPLY") {
      return threads.get(note.threadId)!.lastMessageAt >= options.windowStart;
    }
    if (!showAwaiting) return false;
    if (note.status === "OPEN") return true;
    const cycle = noteAwaiting(world, state, note, now)?.cycle;
    const ended = cycle?.closedAt ?? cycle?.answeredAt ?? null;
    return ended !== null && ended >= options.windowStart;
  };
  return liveNotes(world, state)
    .filter((note) => {
      const shown = note.status === "OPEN" || (options.withResolved && note.status === "DONE");
      return (
        shown &&
        note.category !== "SKIPPED" &&
        inWindow(note) &&
        (!options.pins || options.pins.includes(note.threadId))
      );
    })
    .map((note) => toBoardNote(world, state, threads.get(note.threadId)!, note, now))
    .sort((a, b) => b.sortAt.localeCompare(a.sortAt) || b.id.localeCompare(a.id));
}

export function syncStatus(world: DemoWorld, state: DemoState): SyncStatusData {
  return {
    account: "ACTIVE",
    syncState: "IDLE",
    firstSyncDone: true,
    lastSyncedAt: new Date(world.builtAt.getTime() - 2 * 60_000).toISOString(),
    lastSyncError: null,
    timeZone: state.settings.timeZone,
  };
}

function skippedOpen(world: DemoWorld, state: DemoState, windowStart: Date) {
  const threads = threadById(world);
  return liveNotes(world, state).filter(
    (note) =>
      note.status === "OPEN" &&
      note.category === "SKIPPED" &&
      threads.get(note.threadId)!.lastMessageAt >= windowStart,
  );
}

export function boardData(
  world: DemoWorld,
  state: DemoState,
  now: Date,
  requestedDays: ReadWindowDays | null,
): BoardData {
  const saved = state.settings.readWindowDays;
  const active = requestedDays ?? saved;
  const windowStart = readWindowStart(now, active);
  const skippedByReason: Record<SkipReason, number> = {
    NEWSLETTER: 0,
    NOTIFICATION: 0,
    RECEIPT: 0,
    PROMOTION: 0,
    OTHER: 0,
  };
  for (const note of skippedOpen(world, state, windowStart)) {
    skippedByReason[note.skipReason ?? "OTHER"] += 1;
  }
  const sync = syncStatus(world, state);
  const hiddenCategories: BoardNoteCategory[] = [
    ...switchedOffCategories(switchesFrom(state.settings)),
    ...(state.settings.showAwaitingReply ? [] : (["AWAITING_REPLY"] as const)),
  ];
  return {
    // As in the app: a switched-off category hides even the notes moved onto the board.
    notes: boardNotes(world, state, now, { windowStart, withResolved: true }).filter(
      (note) => !hiddenCategories.includes(note.category),
    ),
    sync,
    timeZone: sync.timeZone,
    tilt: state.settings.tiltNotes,
    now: now.toISOString(),
    summary: {
      text: world.dailySummary.text,
      periodStart: world.dailySummary.periodStart.toISOString(),
    },
    summaryTime: state.settings.dailySummaryTime,
    skippedByReason,
    llm: { status: state.connection.status, lastError: null },
    waiting: 0,
    readWindow: { active, saved },
    hiddenCategories,
  };
}

export function skippedItems(world: DemoWorld, state: DemoState, now: Date): SkippedItem[] {
  const threads = threadById(world);
  return skippedOpen(world, state, readWindowStart(now, state.settings.readWindowDays))
    .sort((a, b) => +b.sortAt - +a.sortAt || b.id.localeCompare(a.id))
    .map((note) => {
      const thread = threads.get(note.threadId)!;
      const from = sender(thread);
      return {
        noteId: note.id,
        threadId: note.threadId,
        subject: thread.subject,
        sender: { name: from?.name ?? null, email: from?.email.toLowerCase() ?? "" },
        reason: note.skipReason ?? "OTHER",
        sortAt: note.sortAt.toISOString(),
      };
    });
}

const USER_NAMES = new Set(["você", "voce", "you", "eu", "me"]);

export function conversation(
  world: DemoWorld,
  state: DemoState,
  threadId: string,
  now: Date,
): ConversationData | null {
  const thread = world.threads.find((t) => t.id === threadId);
  const seedNote = thread && world.notes.find((n) => n.id === thread.noteId);
  if (!thread || !seedNote) return null;
  const note = liveNote(seedNote, state);
  const timeZone = state.settings.timeZone;
  const awaiting = noteAwaiting(world, state, note, now);

  const people = new Map<string, { name: string | null; email: string }>();
  for (const message of thread.messages) {
    for (const person of [message.from, ...message.to, ...message.cc]) {
      const email = person.email.toLowerCase();
      if (email === DEMO_EMAIL || people.has(email)) continue;
      people.set(email, { name: person.name || null, email });
    }
  }
  const company = new Map(world.contacts.map((c) => [c.email, c.company]));
  const output = note.output;
  const isUser = (from: string) =>
    USER_NAMES.has(from.trim().toLowerCase()) || from.trim().toLowerCase() === DEMO_EMAIL;

  return {
    threadId: thread.id,
    category: note.category,
    actionKind: note.actionKind,
    title: note.title,
    summary: note.summary,
    task: note.task,
    dueDate: note.dueDate,
    failed: thread.analysisState === "FAILED" || output === null,
    messageCount: thread.messages.length,
    firstMessageAt: thread.firstMessageAt.toISOString(),
    lastMessageAt: thread.lastMessageAt.toISOString(),
    people: [...people.values()].map((p) => ({ ...p, company: company.get(p.email) ?? null })),
    userReplies: thread.messages.filter((m) => m.isFromUser).length,
    waitingOnYou: (output?.waiting_on_you ?? []).map((w) => ({
      text: w.text,
      askedOn: w.asked_on,
    })),
    keyDates: [...(output?.key_dates ?? [])].sort((a, b) => a.date.localeCompare(b.date)),
    timeline: (output?.timeline ?? [])
      .map((t) => ({
        from: t.from,
        // The seed writes full times; the page shows days.
        date: t.date.length > 10 ? localDay(new Date(t.date), timeZone) : t.date,
        gist: t.gist,
        fromUser: isUser(t.from),
      }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    // An open Aguardando post-it says why from rules (PRD 0005 D118).
    whyFlagged:
      awaiting && note.status === "OPEN"
        ? awaitingReasons(
            { state: awaiting.awaiting.state, autoReplyAt: awaiting.cycle.autoReplyAt },
            followUpDays(state),
            now,
            timeZone,
          )
        : (output?.why_flagged ?? []),
    gmailUrl: DEMO_GMAIL_URL,
    awaiting: awaiting && { ...awaiting.awaiting, noteId: note.id },
  };
}

export function contactRows(world: DemoWorld, state: DemoState, now: Date): ContactRow[] {
  const timeZone = state.settings.timeZone;
  const windowStart = readWindowStart(now, state.settings.readWindowDays);
  const threads = threadById(world);
  const live = liveNotes(world, state);
  const notes = new Map(live.map((n) => [n.threadId, n]));
  // PRD 0005 req. 32, D113: who owes the user a reply, whatever the window.
  const owedBy = new Map<string, { title: string; threadId: string }>();
  if (state.settings.showAwaitingReply) {
    const byId = new Map(live.map((n) => [n.id, n]));
    for (const cycle of liveCycles(world, state).sort((a, b) => +b.sentAt - +a.sentAt)) {
      const note = byId.get(cycle.noteId)!;
      if (cycle.outcome !== "OPEN" || note.status !== "OPEN") continue;
      const key = cycle.recipientEmail.toLowerCase();
      if (!owedBy.has(key)) owedBy.set(key, { title: note.title, threadId: note.threadId });
    }
  }
  return [...world.contacts]
    .sort((a, b) => +b.lastEmailAt - +a.lastEmailAt || a.email.localeCompare(b.email))
    .flatMap((contact) => {
      const inWindow = contact.threadIds.filter(
        (id) => threads.get(id)!.lastMessageAt >= windowStart,
      );
      const contactNotes = inWindow.flatMap((id) => {
        const note = notes.get(id);
        return note ? [{ ...note, dueDate: note.dueDate ? new Date(note.dueDate) : null }] : [];
      });
      const awaiting = owedBy.get(contact.email.toLowerCase());
      const status = contactStatus(
        {
          notes: contactNotes,
          lastEmailAt: contact.lastEmailAt,
          emailsFromUser: contact.emailsFromUser,
          owesReply: awaiting !== undefined,
        },
        now,
      );
      if (
        inWindow.length === 0 &&
        status.kind !== "OUT_OF_TOUCH" &&
        status.kind !== "AWAITING_REPLY"
      ) {
        return [];
      }
      // An Aguardando post-it is the topic only for the one who owes the reply.
      const topic =
        status.kind === "AWAITING_REPLY"
          ? awaiting
          : contactNotes
              .filter(
                (n) =>
                  n.status === "OPEN" &&
                  n.category !== "SKIPPED" &&
                  n.category !== "AWAITING_REPLY",
              )
              .sort((a, b) => +b.sortAt - +a.sortAt)[0];
      return [
        {
          id: contact.id,
          name: contact.name,
          email: contact.email,
          company: contact.company,
          lastEmail: formatDayRelative(contact.lastEmailAt, now, timeZone),
          threads: inWindow.length,
          openTopic: topic ? { title: topic.title, threadId: topic.threadId } : null,
          status: { kind: status.kind, label: contactStatusLabel(status) },
        },
      ];
    });
}

function toAgendaEvent(world: DemoWorld, state: DemoState, event: DemoEvent): AgendaEvent {
  const note = liveNote(
    world.notes.find((n) => n.id === event.noteId)!,
    state,
  );
  const category: BoardCategory = agendaCategory(note.category, note.llmCategory);
  return {
    id: event.id,
    title: event.title,
    start: event.start.toISOString(),
    end: event.end.toISOString(),
    allDay: event.allDay,
    location: event.location,
    participants: event.participants,
    status: event.status,
    reason: event.reason,
    category,
    threadId: event.threadId,
    subject: world.threads.find((t) => t.id === event.threadId)!.subject,
  };
}

/** loadAgenda: the week or the next 60 days, hidden events left out. */
export function agendaData(
  world: DemoWorld,
  state: DemoState,
  params: AgendaParams,
  now: Date,
): AgendaData {
  const timeZone = state.settings.timeZone;
  const today = localDay(now, timeZone);
  const hidden = new Set(state.hiddenEvents);
  const all = world.events
    .filter((e) => !hidden.has(e.id))
    .sort((a, b) => +a.start - +b.start || a.title.localeCompare(b.title))
    .map((e) => toAgendaEvent(world, state, e));

  let events: AgendaEvent[];
  if (params.view === "semana") {
    const days = weekDays(params.week);
    events = all.filter((e) => days.some((day) => eventOnDay(e, day, timeZone)));
  } else {
    const listEnd = addDays(today, LIST_DAYS);
    events = all.filter((e) => {
      const day = eventDay(e, timeZone);
      return day <= listEnd && (day >= today || (e.allDay && e.end.slice(0, 10) >= today));
    });
  }
  const ahead = all.filter(
    (e) => eventDay(e, timeZone) >= today || (e.allDay && e.end.slice(0, 10) >= today),
  );
  const upcoming = (e: AgendaEvent) =>
    e.allDay ? e.end.slice(0, 10) >= today : new Date(e.start) >= now;
  const selected =
    (params.eventId && all.find((e) => e.id === params.eventId)) || ahead.find(upcoming) || null;
  const last = ahead.at(-1);
  return {
    timeZone,
    today,
    params,
    events,
    selected,
    upcoming: { count: ahead.length, lastDay: last ? eventDay(last, timeZone) : null },
  };
}

/** loadStats: the same sums as the SQL, over the demo's rows. */
/**
 * Two older made-up suggestions, so the demo's section has a history (D211): one accepted
 * whose board the visitor no longer has, one dismissed. Days before `now`.
 */
const OLDER_SUGGESTIONS = [
  {
    id: "demo-sug-older-1",
    daysAgo: 5,
    name: "Viagem a Lisboa",
    about: "Passagens, hotel e seguro viagem",
    notes: 4,
    status: "ACCEPTED",
  },
  {
    id: "demo-sug-older-2",
    daysAgo: 6,
    name: "Contratação de designer",
    about: "Currículos e entrevistas marcadas",
    notes: 3,
    status: "DISMISSED",
  },
] as const;

/**
 * "Quadros sugeridos pela IA" in the demo (PRD 0008 req. 26–30, D211): the visitor's shown
 * suggestions plus the older made-up ones, with the app's rules. A board counts as in use
 * while it exists and was made in the last 7 days: the demo doesn't record visits.
 */
export function demoSuggestionStats(
  state: DemoState,
  range: { from: string; to: string },
  timeZone: string,
  now: Date,
): StatsSuggestions {
  const inUseSince = now.getTime() - IN_USE_DAYS * 24 * 60 * 60_000;
  const boards = new Map(state.boards.map((b) => [b.id, b]));
  const rows = [
    ...OLDER_SUGGESTIONS.map((s) => ({
      id: s.id,
      shownAt: new Date(now.getTime() - s.daysAgo * 24 * 60 * 60_000).toISOString(),
      position: 1,
      name: s.name,
      reason: suggestionReason(s.about, s.notes),
      status: s.status,
      undoneAt: null,
      boardInUse: false,
    })),
    ...(state.suggestions ?? []).flatMap((s) => {
      if (!s.shownAt) return [];
      const board = s.boardId ? boards.get(s.boardId) : undefined;
      return [
        {
          id: s.id,
          shownAt: s.shownAt,
          position: s.position,
          name: s.name,
          reason: suggestionReason(s.about, s.threads.length),
          status: s.status,
          undoneAt: s.undoneAt,
          boardInUse: !!board && Date.parse(board.createdAt) >= inUseSince,
        },
      ];
    }),
  ];
  const inPeriod = rows.filter((r) => {
    const day = localDay(new Date(r.shownAt), timeZone);
    return day >= range.from && day <= range.to;
  });
  const recent = [...rows]
    .sort((a, b) => b.shownAt.localeCompare(a.shownAt) || a.position - b.position)
    .slice(0, 5)
    .map((r) => ({
      id: r.id,
      day: localDay(new Date(r.shownAt), timeZone),
      name: r.name,
      reason: r.reason,
      answer: suggestionAnswer(r.status, r.undoneAt),
    }));
  return summarizeSuggestions(countSuggestions(inPeriod), recent);
}

export function statsData(
  world: DemoWorld,
  state: DemoState,
  period: StatsPeriod,
  now: Date,
): StatsData {
  const timeZone = state.settings.timeZone;
  const today = localDay(now, timeZone);
  // The demo's ledger: one entry per note, dated by its thread's last message (PRD 0004
  // req. 2, 14), placed by the note's current category and status (D75).
  // Aguardando post-its write no entry (PRD 0005 req. 10): only notes from received mail.
  const live = liveNotes(world, state).filter((note) => note.llmCategory !== "AWAITING_REPLY");
  const entries: LedgerEntry[] = live.map((note) => ({
    day: localDay(note.sortAt, timeZone),
    category: note.category,
    rejected: note.status === "REJECTED",
    newChars: note.threadChars,
    cardChars: note.cardChars,
    noTimeData: note.threadChars <= 0,
  }));
  const firstDay = [localDay(world.firstSyncAt, timeZone), ...entries.map((e) => e.day)].sort()[0];
  const range = statsRange(period, today, firstDay);
  const inPeriod = (day: string) => day >= range.from && day <= range.to;
  const inRange = (at: Date) => {
    const day = localDay(at, timeZone);
    return day >= range.from && day <= range.to;
  };

  const calls = world.llmCalls.filter((c) => inRange(c.at));
  const classify = calls.filter((c) => c.purpose === "CLASSIFY");
  const classifyThreads = new Set(classify.map((c) => c.threadId)).size;

  const feedback = [...world.feedback, ...state.feedback].filter((f) => inRange(new Date(f.at)));
  const rejections: RejectionEvent[] = feedback
    .filter((f) => f.kind === "REJECTED" || f.kind === "NOT_IMPORTANT")
    .sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id))
    .map((f) => ({
      id: f.id,
      at: f.at,
      category: f.category,
      reasons: f.reasons,
      legacy: f.kind === "NOT_IMPORTANT",
      threadId: f.threadId,
      title: world.notes.find((n) => n.threadId === f.threadId)?.title ?? null,
    }));

  const { connection } = state;
  const model =
    connection.status === "NOT_CONFIGURED"
      ? null
      : connection.model || connection.deployment || llmProviderLabel[connection.provider];

  const counts = new Map<string, PeriodNoteCount>();
  live.forEach((note, i) => {
    if (!inPeriod(entries[i].day)) return;
    const key = `${note.category}|${note.status}`;
    const c = counts.get(key) ?? { category: note.category, status: note.status, count: 0 };
    c.count += 1;
    counts.set(key, c);
  });
  const countList = [...counts.values()];
  const hidden = new Set(state.hiddenEvents);
  const createdAt = new Map(world.notes.map((n) => [n.id, n.createdAt]));
  const dates = world.events.filter((e) => {
    const at = createdAt.get(e.noteId);
    return !hidden.has(e.id) && at !== undefined && inPeriod(localDay(at, timeZone));
  }).length;
  const off = switchedOffCategories(switchesFrom(state.settings));
  const shown = REJECTION_CATEGORIES.filter((c) => !off.includes(c));
  const ledger = summarizeLedger(groupLedger(entries), range);
  const rejected = rejections.length;
  const rescued = feedback.filter((f) => f.kind === "SHOULD_BE_ON_BOARD").length;
  // The same rules as the SQL over the demo's cycles (PRD 0005 req. 35–39).
  const allCycles = liveCycles(world, state);
  const cycles = awaitingTotals(
    allCycles.map((c) => ({ ...c, sentDay: localDay(c.sentAt, timeZone) })),
    allCycles.flatMap((c) =>
      c.nudges.map((n) => ({ followUpId: c.id, at: n.at, day: localDay(n.at, timeZone) })),
    ),
    range,
  );
  const showAwaiting = state.settings.showAwaitingReply;
  return {
    timeZone,
    today,
    now: now.toISOString(),
    rejections: summarizeRejections(rejections, createdByCategory(countList), cycles.started),
    overview: {
      range,
      ledger,
      coverage: summarizeCoverage(countList, shown, dates, showAwaiting ? cycles : null),
      trust: summarizeTrust({
        counts: countList,
        rejected,
        rescued,
        ignored: ledger.ignored,
        cyclesStarted: cycles.started,
      }),
      closed: showAwaiting ? summarizeClosedConversations(cycles) : null,
      model,
      tokensIn: calls.reduce((sum, c) => sum + c.tokensIn, 0),
      tokensOut: calls.reduce((sum, c) => sum + c.tokensOut, 0),
      meanLatencyMs:
        classifyThreads > 0
          ? classify.reduce((sum, c) => sum + c.latencyMs, 0) / classifyThreads
          : null,
      rejected,
      shouldBeOnBoard: rescued,
      suggestions: demoSuggestionStats(state, range, timeZone, now),
    },
  };
}

/** A custom board's notes: open, on the board, pinned, inside the saved window. */
export function customBoardNotes(
  world: DemoWorld,
  state: DemoState,
  board: DemoBoard,
  now: Date,
): BoardNote[] {
  if (board.buildState !== "READY") return [];
  return boardNotes(world, state, now, {
    windowStart: readWindowStart(now, state.settings.readWindowDays),
    withResolved: false,
    pins: board.pins,
  });
}

const STOPWORDS = new Set(
  (
    "quero acompanhar tudo sobre para como minha minhas meus meu entre pelo pela pelos pelas " +
    "todos todas todo toda coisas assunto qualquer email emails e-mail e-mails isso esse essa " +
    "este esta estes estas aqui também tambem ainda mais menos muito muita quando onde quem " +
    "fazer ficar saber ver ter estar fechar até ate fim ano anos mês mes dias dia semana"
  ).split(" "),
);

/** Words of a text, without accents, for the demo's matching. */
function words(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w));
}

/**
 * The demo's stand-in for the AI's relevance scores (9.2): a thread is pinned when its
 * subject, note or people share a word stem (first 5 letters) with the goal.
 */
export function matchGoal(world: DemoWorld, goal: string): string[] {
  const stems = new Set(words(goal).map((w) => w.slice(0, 5)));
  if (stems.size === 0) return [];
  return world.threads
    .filter((thread) => {
      const note = world.notes.find((n) => n.id === thread.noteId);
      if (!note || note.llmCategory === "SKIPPED") return false;
      const text = [
        thread.subject,
        note.title,
        note.summary,
        note.task ?? "",
        ...thread.messages.flatMap((m) => [m.from.name, ...m.to.map((p) => p.name)]),
      ].join(" ");
      return words(text).some((w) => stems.has(w.slice(0, 5)));
    })
    .map((thread) => thread.id);
}
