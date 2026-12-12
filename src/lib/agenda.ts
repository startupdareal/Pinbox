// The Agenda (PRD 0002 §4.8; tasks 8.4, 9.x): URL state (D52), weeks from Monday in the
// user's time zone, the hour range (D32), overlap columns, list groups (D33) and the
// pt-BR labels. Pure and browser-safe: the page and the query share it.

import type { CalendarEventStatus } from "@/generated/prisma/enums";
import type { BoardCategory } from "./copy";
import { addDays, daysBetween, localDay, mondayOf, weekday } from "./local-day";
import { routes } from "./routes";

export type AgendaView = "semana" | "lista";

/** One event as the Agenda shows it. Times are ISO strings (UTC). */
export type AgendaEvent = {
  id: string;
  title: string;
  start: string;
  end: string;
  /** Start and end hold dates at 00:00 UTC (D47). */
  allDay: boolean;
  location: string | null;
  participants: string[];
  status: CalendarEventStatus;
  reason: string;
  /** The note's category: the event's color (req. 46). */
  category: BoardCategory;
  threadId: string;
  subject: string;
};

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** A real "YYYY-MM-DD", or null. */
function validDay(value: string | undefined): string | null {
  if (!value || !DAY_RE.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

export type AgendaParams = { week: string; view: AgendaView; eventId: string | null };

/** `?semana=2026-12-07&vista=lista&evento=<id>` (D52). The week is always a Monday. */
export function parseAgendaParams(
  params: Record<string, string | string[] | undefined>,
  today: string,
): AgendaParams {
  const day = validDay(first(params.semana));
  const eventId = first(params.evento);
  return {
    week: mondayOf(day ?? today),
    view: first(params.vista) === "lista" ? "lista" : "semana",
    eventId: eventId && /^[0-9a-f-]{36}$/i.test(eventId) ? eventId : null,
  };
}

/** The Agenda URL; this week, the week view and no selection stay out of it. */
export function agendaUrl(state: AgendaParams, today: string): string {
  const params = new URLSearchParams();
  if (state.week !== mondayOf(today)) params.set("semana", state.week);
  if (state.view === "lista") params.set("vista", "lista");
  if (state.eventId) params.set("evento", state.eventId);
  const query = params.toString();
  return query ? `${routes.agenda}?${query}` : routes.agenda;
}

/** The 7 days of the week starting on `monday`. */
export function weekDays(monday: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

// ─── Local time ─────────────────────────────────────────────────────────────

/** An instant's local day and minutes since midnight in `timeZone`. */
export function localTime(iso: string, timeZone: string): { day: string; minutes: number } {
  const date = new Date(iso);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(date)
      .map((p) => [p.type, Number(p.value)]),
  );
  return { day: localDay(date, timeZone), minutes: parts.hour * 60 + parts.minute };
}

/** An all-day event's first and last day. */
export function allDayDays(event: Pick<AgendaEvent, "start" | "end">): [string, string] {
  return [event.start.slice(0, 10), event.end.slice(0, 10)];
}

/** Whether an event touches `day` (local). */
export function eventOnDay(event: AgendaEvent, day: string, timeZone: string): boolean {
  if (event.allDay) {
    const [from, to] = allDayDays(event);
    return from <= day && day <= to;
  }
  const start = localTime(event.start, timeZone).day;
  const end = localTime(new Date(new Date(event.end).getTime() - 1).toISOString(), timeZone).day;
  return start <= day && day <= end;
}

/** The local day an event starts. */
export function eventDay(event: AgendaEvent, timeZone: string): string {
  return event.allDay ? event.start.slice(0, 10) : localTime(event.start, timeZone).day;
}

// ─── Week grid (req. 47, D32) ───────────────────────────────────────────────

export const DEFAULT_HOURS = { from: 8, to: 18 } as const;
export const HOUR_HEIGHT = 48;

/**
 * The grid's hours: 08:00–18:00, widened to the full hours that fit the week's timed
 * events (D32). `to` is the last line (18 means the grid ends at 18:00).
 */
export function hourRange(
  events: readonly AgendaEvent[],
  days: readonly string[],
  timeZone: string,
): { from: number; to: number } {
  let from: number = DEFAULT_HOURS.from;
  let to: number = DEFAULT_HOURS.to;
  for (const event of events) {
    if (event.allDay) continue;
    const start = localTime(event.start, timeZone);
    const end = localTime(event.end, timeZone);
    if (days.includes(start.day)) from = Math.min(from, Math.floor(start.minutes / 60));
    if (days.includes(end.day) && end.day === start.day) {
      to = Math.max(to, Math.ceil(end.minutes / 60));
    } else if (days.includes(start.day) && end.day !== start.day) {
      to = 24; // runs past midnight
    }
  }
  return { from, to };
}

export type PlacedEvent = {
  event: AgendaEvent;
  /** Minutes from the grid's top, and length in minutes (at least 30, to stay readable). */
  top: number;
  height: number;
  column: number;
  columns: number;
};

/**
 * Timed events of one day placed in the grid. Events that overlap share the width side by
 * side (req. 47): each cluster of overlapping events gets as many columns as it needs, and
 * each event takes the first free one.
 */
export function placeDay(
  events: readonly AgendaEvent[],
  day: string,
  timeZone: string,
  hours: { from: number; to: number },
): PlacedEvent[] {
  const gridStart = hours.from * 60;
  const gridEnd = hours.to * 60;
  const items = events
    .filter((e) => !e.allDay && eventOnDay(e, day, timeZone))
    .map((event) => {
      const start = localTime(event.start, timeZone);
      const end = localTime(event.end, timeZone);
      const from = start.day < day ? gridStart : start.minutes;
      const to = end.day > day ? gridEnd : end.minutes;
      const top = Math.max(gridStart, from) - gridStart;
      const bottom = Math.min(gridEnd, Math.max(to, from + 30)) - gridStart;
      return { event, top, bottom: Math.max(bottom, top + 30) };
    })
    .sort((a, b) => a.top - b.top || b.bottom - a.bottom || a.event.id.localeCompare(b.event.id));

  const placed: PlacedEvent[] = [];
  let cluster: { item: (typeof items)[number]; column: number }[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const columns = Math.max(1, ...cluster.map((c) => c.column + 1));
    for (const { item, column } of cluster) {
      placed.push({
        event: item.event,
        top: item.top,
        height: item.bottom - item.top,
        column,
        columns,
      });
    }
    cluster = [];
  };
  for (const item of items) {
    if (cluster.length && item.top >= clusterEnd) flush();
    const taken = new Set(cluster.filter((c) => c.item.bottom > item.top).map((c) => c.column));
    let column = 0;
    while (taken.has(column)) column += 1;
    cluster.push({ item, column });
    clusterEnd = Math.max(clusterEnd, item.bottom);
  }
  if (cluster.length) flush();
  return placed;
}

// ─── List (req. 48, D33) ────────────────────────────────────────────────────

export const LIST_DAYS = 60;

export type ListGroup = {
  label: "Esta semana" | "Próxima semana" | "Mais adiante";
  events: AgendaEvent[];
};

/** Today's events onward, in the three groups, oldest first; empty groups left out. */
export function listGroups(
  events: readonly AgendaEvent[],
  today: string,
  timeZone: string,
): ListGroup[] {
  const thisWeek = mondayOf(today);
  const nextWeek = addDays(thisWeek, 7);
  const groups: ListGroup[] = [
    { label: "Esta semana", events: [] },
    { label: "Próxima semana", events: [] },
    { label: "Mais adiante", events: [] },
  ];
  const sorted = [...events].sort((a, b) => a.start.localeCompare(b.start));
  for (const event of sorted) {
    const day = eventDay(event, timeZone);
    if (day < today && !(event.allDay && allDayDays(event)[1] >= today)) continue;
    const monday = mondayOf(day < today ? today : day);
    const group = monday === thisWeek ? 0 : monday === nextWeek ? 1 : 2;
    groups[group].events.push(event);
  }
  return groups.filter((g) => g.events.length > 0);
}

// ─── Labels (pt-BR) ─────────────────────────────────────────────────────────

const WEEKDAY = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"] as const;
const MONTHS = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
] as const;

/** "Seg" */
export const weekdayShort = (day: string) => WEEKDAY[weekday(day)];
/** "Qui 10/12" */
export const dayLabel = (day: string) =>
  `${weekdayShort(day)} ${day.slice(8, 10)}/${day.slice(5, 7)}`;

const dayNumber = (day: string) => Number(day.slice(8, 10));
const monthName = (day: string) => MONTHS[Number(day.slice(5, 7)) - 1];

/** "7 – 13 de dezembro de 2026", "28 de dezembro de 2026 – 3 de janeiro de 2027". */
export function weekHeading(monday: string): string {
  const sunday = addDays(monday, 6);
  const [y1, y2] = [monday.slice(0, 4), sunday.slice(0, 4)];
  if (y1 !== y2) {
    return `${dayNumber(monday)} de ${monthName(monday)} de ${y1} – ${dayNumber(sunday)} de ${monthName(sunday)} de ${y2}`;
  }
  if (monday.slice(5, 7) !== sunday.slice(5, 7)) {
    return `${dayNumber(monday)} de ${monthName(monday)} – ${dayNumber(sunday)} de ${monthName(sunday)} de ${y2}`;
  }
  return `${dayNumber(monday)} – ${dayNumber(sunday)} de ${monthName(sunday)} de ${y2}`;
}

const hhmm = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** "10:00–11:30"; "Dia todo" for all-day events. */
export function timeRange(event: AgendaEvent, timeZone: string): string {
  if (event.allDay) return "Dia todo";
  return `${hhmm(localTime(event.start, timeZone).minutes)}–${hhmm(localTime(event.end, timeZone).minutes)}`;
}

/** "Qui 10/12 · 10:00", or "Qui 10/12" for all-day events (req. 48). */
export function listWhen(event: AgendaEvent, timeZone: string): string {
  const day = dayLabel(eventDay(event, timeZone));
  return event.allDay ? day : `${day} · ${hhmm(localTime(event.start, timeZone).minutes)}`;
}

/** "Qui 10/12, 10:00–11:30" or "Seg 14/12, dia todo": the detail panel's "Quando". */
export function whenLabel(event: AgendaEvent, timeZone: string): string {
  const day = dayLabel(eventDay(event, timeZone));
  if (!event.allDay) return `${day}, ${timeRange(event, timeZone)}`;
  const [from, to] = allDayDays(event);
  return from === to ? `${day}, dia todo` : `${day} a ${dayLabel(to)}, dia todo`;
}

/** The event button's name (req. 47): "Entrevista: etapa de system design, Qui 10/12, 10:00–11:30". */
export function eventAriaLabel(event: AgendaEvent, timeZone: string): string {
  return `${event.title}, ${whenLabel(event, timeZone)}`;
}

/** "10/12" for the footer's last date. */
export const shortDate = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

export const statusLabel: Record<CalendarEventStatus, string> = {
  CONFIRMED: "Confirmado no e-mail",
  PROPOSED: "Proposto · falta confirmar",
  AWAITING_REPLY: "Aguardando sua resposta",
  DEADLINE: "Prazo",
};

/** Days between today and an event's day, for sorting the next one. */
export const daysUntil = (day: string, today: string) => daysBetween(today, day);

/** The detail panel's "Quando", as the design writes it: "Qui 10/12 · 10:00–11:30". */
export function detailWhen(event: AgendaEvent, timeZone: string): string {
  const day = dayLabel(eventDay(event, timeZone));
  if (!event.allDay) return `${day} · ${timeRange(event, timeZone)}`;
  const [from, to] = allDayDays(event);
  return from === to ? `${day} · Dia todo` : `${day} – ${dayLabel(to)} · Dia todo`;
}

/** "Ana", "Ana e Bruno", "Ana, Bruno e Carla". */
export function namesLabel(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} e ${names.at(-1)}`;
}

/** The panel's footer line (req. 49). */
export function upcomingText(upcoming: { count: number; lastDay: string | null }): string {
  const tail = '"Não é um compromisso" tira o item só daqui.';
  if (upcoming.count === 0 || !upcoming.lastDay) {
    return `Nenhum compromisso encontrado nos seus e-mails de hoje em diante. ${tail}`;
  }
  const noun =
    upcoming.count === 1
      ? "1 compromisso encontrado"
      : `${upcoming.count} compromissos encontrados`;
  return `${noun} nos seus e-mails, de hoje até ${shortDate(upcoming.lastDay)}. ${tail}`;
}
