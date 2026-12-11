import type { CalendarEventStatus } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import { EVENT_STATUSES, type ExtractedEvent } from "../analysis/thread-analysis";

// Agenda events (PRD 0002 req. 41–44; tasks 8.2–8.3). Pinbox-only: nothing here, or
// anywhere, calls Google Calendar (tests/guards/calendar-api.test.ts).
//
// The AI gives local times without an offset (D47). `placeEvents` turns them into UTC with
// the user's time zone, fills a missing end (+1 hour), keeps all-day dates at 00:00 UTC, and
// drops an event it can't place instead of failing the answer. `deadlineEvent` adds the
// all-day "Prazo" every note with a due date gets (req. 42). `syncThreadEvents` stores the
// result: upsert by (threadId, start, title), then delete what the new answer no longer has,
// except events the user hid ("Não é um compromisso" must stick, req. 51).

export const DEADLINE_REASON = "O e-mail tem uma data limite.";
const HOUR_MS = 60 * 60 * 1000;

export type EventDraft = {
  title: string;
  /** UTC; all-day events hold the date at 00:00 UTC. */
  start: Date;
  end: Date;
  allDay: boolean;
  location: string | null;
  participants: string[];
  status: CalendarEventStatus;
  reason: string;
};

const statusToDb: Record<(typeof EVENT_STATUSES)[number], CalendarEventStatus> = {
  confirmed: "CONFIRMED",
  proposed: "PROPOSED",
  awaiting_reply: "AWAITING_REPLY",
};

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/;
const WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;
const TIME_ONLY = /^(\d{2}):(\d{2})$/;

/** A real calendar day as 00:00 UTC, or null ("2026-02-30" is null). */
function utcDate(year: number, month: number, day: number): Date | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
    ? date
    : null;
}

/** How far `timeZone` is ahead of UTC at `instant`, in ms. */
function zoneOffset(instant: number, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(new Date(instant))
      .map((p) => [p.type, Number(p.value)]),
  );
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return asUtc - Math.floor(instant / 1000) * 1000;
}

/** The UTC instant of a local wall-clock time in `timeZone`. */
export function zonedToUtc(
  local: { year: number; month: number; day: number; hour: number; minute: number },
  timeZone: string,
): Date {
  const wall = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute);
  // Two passes settle the offset across a DST change.
  let utc = wall - zoneOffset(wall, timeZone);
  utc = wall - zoneOffset(utc, timeZone);
  return new Date(utc);
}

type Placed = { allDay: true; date: Date } | { allDay: false; instant: Date };

/** Reads one `start`/`end` value; null when it can't be placed. */
function readTime(value: string, timeZone: string, day?: Date): Placed | null {
  const text = value.trim();
  const date = DATE.exec(text);
  if (date) {
    const d = utcDate(Number(date[1]), Number(date[2]), Number(date[3]));
    return d ? { allDay: true, date: d } : null;
  }
  if (WITH_OFFSET.test(text)) {
    const ms = Date.parse(text);
    return Number.isNaN(ms) ? null : { allDay: false, instant: new Date(ms) };
  }
  const dateTime = DATE_TIME.exec(text);
  const timeOnly = day ? TIME_ONLY.exec(text) : null;
  if (!dateTime && !timeOnly) return null;
  const [year, month, dayOfMonth] = dateTime
    ? [Number(dateTime[1]), Number(dateTime[2]), Number(dateTime[3])]
    : [day!.getUTCFullYear(), day!.getUTCMonth() + 1, day!.getUTCDate()];
  const [hour, minute] = dateTime
    ? [Number(dateTime[4]), Number(dateTime[5])]
    : [Number(timeOnly![1]), Number(timeOnly![2])];
  if (!utcDate(year, month, dayOfMonth) || hour > 23 || minute > 59) return null;
  return {
    allDay: false,
    instant: zonedToUtc({ year, month, day: dayOfMonth, hour, minute }, timeZone),
  };
}

/** The local calendar day of an instant, as 00:00 UTC. */
function localDayOf(instant: Date, timeZone: string): Date {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone }).format(instant).split("-");
  return new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
}

/** One extracted event placed in time, or null when its start can't be read (D47). */
export function placeEvent(event: ExtractedEvent, timeZone: string): EventDraft | null {
  const start = readTime(event.start, timeZone);
  if (!start) return null;
  const common = {
    title: event.title.trim(),
    location: event.location?.trim() || null,
    participants: event.participants.map((p) => p.trim()).filter(Boolean),
    status: statusToDb[event.status],
    reason: event.reason.trim(),
  };

  // All day: what the AI said, or a date with no time.
  if (event.all_day || start.allDay) {
    const day = start.allDay ? start.date : localDayOf(start.instant, timeZone);
    const end = event.end ? readTime(event.end, timeZone) : null;
    const last = end ? (end.allDay ? end.date : localDayOf(end.instant, timeZone)) : day;
    return { ...common, allDay: true, start: day, end: last >= day ? last : day };
  }

  const startDay = localDayOf(start.instant, timeZone);
  const end = event.end ? readTime(event.end, timeZone, startDay) : null;
  const endInstant =
    end && !end.allDay && end.instant > start.instant
      ? end.instant
      : new Date(start.instant.getTime() + HOUR_MS);
  return { ...common, allDay: false, start: start.instant, end: endInstant };
}

/** Every extracted event that can be placed, without repeats of (start, title). */
export function placeEvents(events: readonly ExtractedEvent[], timeZone: string): EventDraft[] {
  const seen = new Set<string>();
  const drafts: EventDraft[] = [];
  for (const event of events) {
    const draft = placeEvent(event, timeZone);
    if (!draft) continue;
    const key = `${draft.start.toISOString()}|${draft.title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    drafts.push(draft);
  }
  return drafts;
}

/** The all-day "Prazo" for a note with a due date (req. 42). */
export function deadlineEvent(note: { title: string; dueDate: Date | null }): EventDraft | null {
  if (!note.dueDate) return null;
  return {
    title: note.title.trim().slice(0, 60),
    start: note.dueDate,
    end: note.dueDate,
    allDay: true,
    location: null,
    participants: [],
    status: "DEADLINE",
    reason: DEADLINE_REASON,
  };
}

/**
 * A thread's events after an analysis: the extracted ones plus the deadline, none for a
 * skipped thread (D48). A deadline that repeats an extracted event's (start, title) is
 * left out.
 */
export function threadEventDrafts(input: {
  skipped: boolean;
  events: readonly ExtractedEvent[];
  note: { title: string; dueDate: Date | null };
  timeZone: string;
}): EventDraft[] {
  if (input.skipped) return [];
  const drafts = placeEvents(input.events, input.timeZone);
  const deadline = deadlineEvent(input.note);
  if (
    deadline &&
    !drafts.some(
      (d) => d.start.getTime() === deadline.start.getTime() && d.title === deadline.title,
    )
  ) {
    drafts.push(deadline);
  }
  return drafts;
}

/**
 * Stores a thread's events (req. 43): upsert each by (threadId, start, title) and delete
 * the thread's other events, unless hidden. Hidden ones keep `hidden` on upsert too.
 */
export async function syncThreadEvents(
  tx: Pick<Prisma.TransactionClient, "calendarEvent">,
  ids: { userId: string; threadId: string; noteId: string },
  drafts: readonly EventDraft[],
): Promise<void> {
  for (const draft of drafts) {
    const fields = {
      end: draft.end,
      allDay: draft.allDay,
      location: draft.location,
      participants: draft.participants,
      status: draft.status,
      reason: draft.reason,
      noteId: ids.noteId,
    };
    await tx.calendarEvent.upsert({
      where: {
        threadId_start_title: { threadId: ids.threadId, start: draft.start, title: draft.title },
      },
      create: {
        userId: ids.userId,
        threadId: ids.threadId,
        title: draft.title,
        start: draft.start,
        ...fields,
      },
      update: fields,
    });
  }
  await tx.calendarEvent.deleteMany({
    where: {
      threadId: ids.threadId,
      hidden: false,
      NOT: drafts.map((d) => ({ start: d.start, title: d.title })),
    },
  });
}
