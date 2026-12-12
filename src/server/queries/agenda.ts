import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import {
  eventDay,
  eventOnDay,
  LIST_DAYS,
  weekDays,
  type AgendaEvent,
  type AgendaParams,
} from "@/lib/agenda";
import type { BoardCategory } from "@/lib/copy";
import { addDays, localDay } from "@/lib/local-day";
import { requireUser } from "../auth/session";
import { buildIcs, icsFileName } from "../calendar/ics";
import { getDb } from "../db";

// The Agenda (PRD 0002 §4.8; task 8.4): one week from Monday in the user's time zone, or
// today to 60 days ahead for the list (D33). Hidden events never show (req. 51). The
// Agenda isn't limited by the reading window (D49). An event's color is its note's
// category; a note a D13 switch moved to Skipped keeps the AI's category (D48).

const DEFAULT_TIME_ZONE = "America/Sao_Paulo";

export type AgendaData = {
  timeZone: string;
  today: string;
  params: AgendaParams;
  /** The week's events, or the list's. */
  events: AgendaEvent[];
  /** The event in `?evento=`, else the next upcoming one (req. 49). */
  selected: AgendaEvent | null;
  /** For the footer: events from today on, and the last one's day. */
  upcoming: { count: number; lastDay: string | null };
};

const select = {
  id: true,
  title: true,
  start: true,
  end: true,
  allDay: true,
  location: true,
  participants: true,
  status: true,
  reason: true,
  threadId: true,
  thread: { select: { subject: true } },
  note: { select: { category: true, llmCategory: true } },
} satisfies Prisma.CalendarEventSelect;

type Row = Prisma.CalendarEventGetPayload<{ select: typeof select }>;

function toEvent(row: Row): AgendaEvent {
  const category: BoardCategory =
    row.note.category !== "SKIPPED"
      ? row.note.category
      : row.note.llmCategory !== "SKIPPED"
        ? row.note.llmCategory
        : "GOOD_TO_KNOW";
  return {
    id: row.id,
    title: row.title,
    start: row.start.toISOString(),
    end: row.end.toISOString(),
    allDay: row.allDay,
    location: row.location,
    participants: Array.isArray(row.participants)
      ? row.participants.filter((p): p is string => typeof p === "string")
      : [],
    status: row.status,
    reason: row.reason,
    category,
    threadId: row.threadId,
    subject: row.thread.subject,
  };
}

/** 00:00 UTC of a day: with a day of margin on each side it covers any time zone. */
const utc = (day: string) => new Date(`${day}T00:00:00Z`);

type Db = Pick<PrismaClient, "calendarEvent">;

async function eventsBetween(db: Db, userId: string, from: string, to: string) {
  const rows = await db.calendarEvent.findMany({
    where: {
      userId,
      hidden: false,
      start: { lt: utc(addDays(to, 2)) },
      end: { gte: utc(addDays(from, -1)) },
    },
    orderBy: [{ start: "asc" }, { title: "asc" }],
    select,
  });
  return rows.map(toEvent);
}

/** Whether an event is still ahead: timed ones not yet started, all-day ones from today. */
function isUpcoming(event: AgendaEvent, now: Date, today: string): boolean {
  return event.allDay ? event.end.slice(0, 10) >= today : new Date(event.start) >= now;
}

export async function loadAgenda(
  db: Db,
  userId: string,
  params: AgendaParams,
  timeZone: string,
  now: Date,
): Promise<AgendaData> {
  const today = localDay(now, timeZone);
  const listEnd = addDays(today, LIST_DAYS);

  let events: AgendaEvent[];
  if (params.view === "semana") {
    const days = weekDays(params.week);
    events = (await eventsBetween(db, userId, days[0], days[6])).filter((e) =>
      days.some((day) => eventOnDay(e, day, timeZone)),
    );
  } else {
    events = (await eventsBetween(db, userId, today, listEnd)).filter((e) => {
      const day = eventDay(e, timeZone);
      return day <= listEnd && (day >= today || (e.allDay && e.end.slice(0, 10) >= today));
    });
  }

  const ahead = (
    await db.calendarEvent.findMany({
      where: { userId, hidden: false, end: { gte: utc(addDays(today, -1)) } },
      orderBy: [{ start: "asc" }, { title: "asc" }],
      select,
    })
  )
    .map(toEvent)
    .filter((e) => eventDay(e, timeZone) >= today || (e.allDay && e.end.slice(0, 10) >= today));

  let selected: AgendaEvent | null = null;
  if (params.eventId) {
    const row = await db.calendarEvent.findFirst({
      where: { id: params.eventId, userId, hidden: false },
      select,
    });
    selected = row ? toEvent(row) : null;
  }
  selected ??= ahead.find((e) => isUpcoming(e, now, today)) ?? null;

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

export async function getAgendaData(params: (today: string) => AgendaParams): Promise<AgendaData> {
  const user = await requireUser();
  const db = getDb();
  const settings = await db.settings.findUnique({
    where: { userId: user.id },
    select: { timeZone: true },
  });
  const timeZone = settings?.timeZone ?? DEFAULT_TIME_ZONE;
  const now = new Date();
  return loadAgenda(db, user.id, params(localDay(now, timeZone)), timeZone, now);
}

/** The .ics download for one of the user's events (req. 50), or null. */
export async function loadIcsDownload(
  db: Pick<PrismaClient, "calendarEvent" | "settings">,
  userId: string,
  eventId: string,
  options: { appUrl: string; now: Date },
): Promise<{ name: string; body: string } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return null;
  const event = await db.calendarEvent.findFirst({
    where: { id: eventId, userId, hidden: false },
    select: {
      id: true,
      title: true,
      start: true,
      end: true,
      allDay: true,
      location: true,
      reason: true,
      threadId: true,
    },
  });
  if (!event) return null;
  const settings = await db.settings.findUnique({ where: { userId }, select: { timeZone: true } });
  const conversationUrl = new URL(`/conversa/${event.threadId}`, options.appUrl).toString();
  return {
    name: icsFileName(event.title),
    body: buildIcs(event, {
      timeZone: settings?.timeZone ?? DEFAULT_TIME_ZONE,
      conversationUrl,
      now: options.now,
    }),
  };
}
