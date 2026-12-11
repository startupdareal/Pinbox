// "Baixar .ics" (PRD 0002 req. 50; task 8.5): one VEVENT, RFC 5545. Built here and
// downloaded by the user; nothing is sent to Google (or anywhere else).
//
// Timed events use DTSTART;TZID=<Settings.timeZone> with a minimal VTIMEZONE: one STANDARD
// block with the zone's UTC offset at the event's time (D50). All-day events use
// VALUE=DATE, with DTEND the day after the last day (DTEND is exclusive).

export type IcsEvent = {
  id: string;
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  location: string | null;
  reason: string;
};

/** Escapes a TEXT value (RFC 5545 §3.3.11). */
export function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

const encoder = new TextEncoder();

/**
 * Folds a content line at 75 octets (§3.1): continuation lines start with a space.
 * Never splits a UTF-8 character.
 */
export function foldLine(line: string): string {
  const parts: string[] = [];
  let current = "";
  let octets = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    const limit = parts.length === 0 ? 75 : 74; // the leading space counts
    if (octets + size > limit) {
      parts.push(current);
      current = "";
      octets = 0;
    }
    current += char;
    octets += size;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

const pad = (n: number, width = 2) => String(Math.abs(n)).padStart(width, "0");

/** 20261210T130000Z */
const utcStamp = (date: Date) =>
  `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;

/** 20261214 from a date stored at 00:00 UTC. */
const dateValue = (date: Date) =>
  `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`;

/** The local wall time "20261210T100000" in `timeZone`. */
function localStamp(date: Date, timeZone: string): string {
  const p = Object.fromEntries(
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
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  return `${p.year}${p.month}${p.day}T${p.hour}${p.minute}${p.second}`;
}

/** The zone's offset from UTC at `date`, in minutes (São Paulo: −180). */
export function offsetMinutes(date: Date, timeZone: string): number {
  const local = localStamp(date, timeZone);
  const asUtc = Date.UTC(
    Number(local.slice(0, 4)),
    Number(local.slice(4, 6)) - 1,
    Number(local.slice(6, 8)),
    Number(local.slice(9, 11)),
    Number(local.slice(11, 13)),
    Number(local.slice(13, 15)),
  );
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60_000);
}

/** "-0300" */
const offsetValue = (minutes: number) =>
  `${minutes < 0 ? "-" : "+"}${pad(Math.trunc(Math.abs(minutes) / 60))}${pad(Math.abs(minutes) % 60)}`;

/** "entrevista-etapa-de-system-design", for the file name. */
export function slugify(title: string): string {
  const slug = title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
    .replace(/-+$/g, "");
  return slug || "evento";
}

export const icsFileName = (title: string) => `pinbox-${slugify(title)}.ics`;

export function buildIcs(
  event: IcsEvent,
  options: { timeZone: string; conversationUrl: string; now: Date },
): string {
  const { timeZone } = options;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Pinbox//Agenda//PT-BR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];
  if (!event.allDay) {
    const offset = offsetValue(offsetMinutes(event.start, timeZone));
    lines.push(
      "BEGIN:VTIMEZONE",
      `TZID:${timeZone}`,
      "BEGIN:STANDARD",
      "DTSTART:19700101T000000",
      `TZOFFSETFROM:${offset}`,
      `TZOFFSETTO:${offset}`,
      "END:STANDARD",
      "END:VTIMEZONE",
    );
  }
  lines.push("BEGIN:VEVENT", `UID:${event.id}@pinbox`, `DTSTAMP:${utcStamp(options.now)}`);
  if (event.allDay) {
    const after = new Date(event.end.getTime() + 24 * 60 * 60 * 1000);
    lines.push(
      `DTSTART;VALUE=DATE:${dateValue(event.start)}`,
      `DTEND;VALUE=DATE:${dateValue(after)}`,
    );
  } else {
    lines.push(
      `DTSTART;TZID=${timeZone}:${localStamp(event.start, timeZone)}`,
      `DTEND;TZID=${timeZone}:${localStamp(event.end, timeZone)}`,
    );
  }
  lines.push(`SUMMARY:${escapeText(event.title)}`);
  if (event.location) lines.push(`LOCATION:${escapeText(event.location)}`);
  lines.push(
    `DESCRIPTION:${escapeText(`${event.reason}\n\nConversa no Pinbox: ${options.conversationUrl}`)}`,
    `URL:${options.conversationUrl}`,
    "END:VEVENT",
    "END:VCALENDAR",
  );
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
