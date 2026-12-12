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
import type { BoardNote } from "@/lib/board";
import type { ContactRow } from "@/lib/contacts";
import { contactStatusLabel, llmProviderLabel, type BoardCategory } from "@/lib/copy";
import { formatDayRelative } from "@/lib/format";
import { addDays, localDay } from "@/lib/local-day";
import { readWindowStart, type ReadWindowDays } from "@/lib/read-window";
import {
  createdByCategory,
  REJECTION_CATEGORIES,
  statsRange,
  summarizeCoverage,
  summarizeRejections,
  summarizeTrust,
  type PeriodNoteCount,
  type RejectionEvent,
  type StatsPeriod,
} from "@/lib/stats";
import type { SyncStatusData } from "@/lib/sync-status";
import {
  charsNotRead,
  groupLedger,
  noteTime,
  summarizeLedger,
  summarizeTimeSaved,
  type LedgerEntry,
  type TimeSavedGroup,
} from "@/lib/time-saved";
import {
  boardCategory,
  switchedOffCategories,
  switchesFrom,
} from "@/server/analysis/board-category";
import { contactStatus } from "@/server/contacts/status";
import type { AgendaData } from "@/server/queries/agenda";
import type { BoardData } from "@/server/queries/board";
import type { ConversationData } from "@/server/queries/conversation";
import type { SkippedItem } from "@/server/queries/skipped";
import type { StatsData } from "@/server/queries/stats";
import type { DemoBoard, DemoState } from "./store";
import {
  DEMO_EMAIL,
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

/** The newest message not from the user: the note's sender. */
function sender(thread: DemoThread) {
  return thread.messages.filter((m) => !m.isFromUser).at(-1)?.from ?? null;
}

function toBoardNote(world: DemoWorld, thread: DemoThread, note: LiveNote): BoardNote {
  const from = sender(thread);
  const email = from?.email.toLowerCase() ?? "";
  const contacts = world.contacts.filter((c) => c.threadIds.includes(thread.id));
  const contact = contacts.find((c) => c.email === email);
  return {
    id: note.id,
    threadId: note.threadId,
    category: note.category as BoardCategory,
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
    sortAt: note.sortAt.toISOString(),
    messageCount: thread.messages.length,
    sender: { name: from?.name ?? contact?.name ?? null, email, company: contact?.company ?? null },
    people: contacts.flatMap((c) => (c.name ? [c.name, c.email] : [c.email])),
    failed: thread.analysisState === "FAILED",
  };
}

/** loadBoardNotes: open notes on the board (and resolved ones for the main board). */
function boardNotes(
  world: DemoWorld,
  state: DemoState,
  options: { windowStart: Date; withResolved: boolean; pins?: readonly string[] },
): BoardNote[] {
  const threads = threadById(world);
  return liveNotes(world, state)
    .filter((note) => {
      const thread = threads.get(note.threadId)!;
      const shown = note.status === "OPEN" || (options.withResolved && note.status === "DONE");
      return (
        shown &&
        note.category !== "SKIPPED" &&
        thread.lastMessageAt >= options.windowStart &&
        (!options.pins || options.pins.includes(thread.id))
      );
    })
    .sort((a, b) => +b.sortAt - +a.sortAt || b.id.localeCompare(a.id))
    .map((note) => toBoardNote(world, threads.get(note.threadId)!, note));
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
  return {
    notes: boardNotes(world, state, { windowStart, withResolved: true }),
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
    hiddenCategories: switchedOffCategories(switchesFrom(state.settings)),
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
): ConversationData | null {
  const thread = world.threads.find((t) => t.id === threadId);
  const seedNote = thread && world.notes.find((n) => n.id === thread.noteId);
  if (!thread || !seedNote) return null;
  const note = liveNote(seedNote, state);
  const timeZone = state.settings.timeZone;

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
    whyFlagged: output?.why_flagged ?? [],
    // The demo's threads aren't in anyone's Gmail: the button opens the inbox.
    gmailUrl: "https://mail.google.com/mail/u/0/#inbox",
  };
}

export function contactRows(world: DemoWorld, state: DemoState, now: Date): ContactRow[] {
  const timeZone = state.settings.timeZone;
  const windowStart = readWindowStart(now, state.settings.readWindowDays);
  const threads = threadById(world);
  const notes = new Map(liveNotes(world, state).map((n) => [n.threadId, n]));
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
      const status = contactStatus(
        {
          notes: contactNotes,
          lastEmailAt: contact.lastEmailAt,
          emailsFromUser: contact.emailsFromUser,
        },
        now,
      );
      if (inWindow.length === 0 && status.kind !== "OUT_OF_TOUCH") return [];
      const topic = contactNotes
        .filter((n) => n.status === "OPEN" && n.category !== "SKIPPED")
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
  const category: BoardCategory =
    note.category !== "SKIPPED"
      ? note.category
      : note.llmCategory !== "SKIPPED"
        ? note.llmCategory
        : "GOOD_TO_KNOW";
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
  const live = liveNotes(world, state);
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

  const groups = new Map<string, TimeSavedGroup>();
  for (const note of world.notes) {
    if (!inRange(note.createdAt)) continue;
    const day = localDay(note.createdAt, timeZone);
    const key = `${day}|${note.llmCategory}`;
    const group = groups.get(key) ?? { day, category: note.llmCategory, count: 0, charsNotRead: 0 };
    group.count += 1;
    group.charsNotRead += charsNotRead(note.llmCategory, note);
    groups.set(key, group);
  }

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

  const groupList = [...groups.values()];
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
  return {
    timeZone,
    today,
    now: now.toISOString(),
    rejections: summarizeRejections(rejections, createdByCategory(countList)),
    overview: {
      range,
      timeSaved: summarizeTimeSaved(groupList, range),
      ledger,
      coverage: summarizeCoverage(countList, shown, dates),
      trust: summarizeTrust({ counts: countList, rejected, rescued, ignored: ledger.ignored }),
      model,
      tokensIn: calls.reduce((sum, c) => sum + c.tokensIn, 0),
      tokensOut: calls.reduce((sum, c) => sum + c.tokensOut, 0),
      meanLatencyMs:
        classifyThreads > 0
          ? classify.reduce((sum, c) => sum + c.latencyMs, 0) / classifyThreads
          : null,
      rejected,
      shouldBeOnBoard: rescued,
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
  return boardNotes(world, state, {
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
