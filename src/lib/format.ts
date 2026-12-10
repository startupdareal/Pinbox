// pt-BR formatting for dates, times and money (PRD §6: DD/MM, R$ 2.450).
//
// Pages render on the server, whose clock and time zone aren't the user's. So every
// function that shows a moment in time takes the user's IANA time zone (Settings.timeZone)
// and, for relative times, an explicit `now`.

const LOCALE = "pt-BR";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function capitalize(text: string): string {
  return text.charAt(0).toLocaleUpperCase(LOCALE) + text.slice(1);
}

/** "2026-12-09": the calendar day of `date` in `timeZone`. */
function calendarDay(date: Date, timeZone: string): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone,
  }).format(date);
}

/** Whole calendar days from `date` to `now` in `timeZone` (0 = same day, 1 = yesterday). */
export function calendarDaysBetween(date: Date, now: Date, timeZone: string): number {
  const toEpochDay = (day: string) => Date.parse(`${day}T00:00:00Z`) / (24 * HOUR);
  return toEpochDay(calendarDay(now, timeZone)) - toEpochDay(calendarDay(date, timeZone));
}

/** "Quarta-feira, 9 de dezembro": the board's date heading. */
export function formatLongDate(date: Date, timeZone: string): string {
  return capitalize(
    new Intl.DateTimeFormat(LOCALE, {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone,
    }).format(date),
  );
}

/** "09/12". Adds the year when it isn't `now`'s year: "28/12/2025". */
export function formatDayMonth(date: Date, timeZone: string, now?: Date): string {
  const differentYear =
    now !== undefined &&
    calendarDay(date, timeZone).slice(0, 4) !== calendarDay(now, timeZone).slice(0, 4);
  return new Intl.DateTimeFormat(LOCALE, {
    day: "2-digit",
    month: "2-digit",
    ...(differentYear ? { year: "numeric" } : {}),
    timeZone,
  }).format(date);
}

/**
 * "14/12" for a date-only value, such as a note's due date (a Postgres DATE, which
 * arrives as midnight UTC). It's the same day everywhere, so no time zone applies.
 */
export function formatDueDate(date: Date): string {
  return formatDayMonth(date, "UTC");
}

/** "18:05". */
export function formatTime(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat(LOCALE, { hour: "2-digit", minute: "2-digit", timeZone }).format(
    date,
  );
}

/** "18h" on the hour, "18h30" otherwise, as in "Desde ontem, 18h". */
export function formatHourShort(date: Date, timeZone: string): string {
  const [hours, minutes] = formatTime(date, timeZone).split(":");
  return minutes === "00" ? `${Number(hours)}h` : `${Number(hours)}h${minutes}`;
}

/**
 * When a note's thread last changed, as on the board (design: "há 2 h", "Hoje", "Ontem",
 * "Há 2 dias"):
 * - under 1 minute: "agora"; under 1 hour: "há 5 min"; under 6 hours: "há 2 h"
 * - later the same day: "Hoje"; the day before: "Ontem"
 * - 2 to 6 days ago: "Há 3 dias"; older: "28/11" (with the year if it differs)
 */
export function formatRelative(date: Date, now: Date, timeZone: string): string {
  const elapsed = Math.max(0, now.getTime() - date.getTime());
  if (elapsed < MINUTE) return "agora";
  if (elapsed < HOUR) return `há ${Math.floor(elapsed / MINUTE)} min`;
  if (elapsed < 6 * HOUR) return `há ${Math.floor(elapsed / HOUR)} h`;

  const days = calendarDaysBetween(date, now, timeZone);
  if (days <= 0) return "Hoje";
  if (days === 1) return "Ontem";
  if (days < 7) return `Há ${days} dias`;
  return formatDayMonth(date, timeZone, now);
}

/** A day, for tables (the Contacts screen's "Último e-mail"): "Hoje", "Ontem", "07/12". */
export function formatDayRelative(date: Date, now: Date, timeZone: string): string {
  const days = calendarDaysBetween(date, now, timeZone);
  if (days <= 0) return "Hoje";
  if (days === 1) return "Ontem";
  return formatDayMonth(date, timeZone, now);
}

/**
 * For the middle of a sentence, e.g. "Sincronizado há 2 min": "agora", "há 5 min",
 * "há 3 h", "ontem às 18:05", "em 28/11".
 */
export function formatAgoInline(date: Date, now: Date, timeZone: string): string {
  const elapsed = Math.max(0, now.getTime() - date.getTime());
  if (elapsed < MINUTE) return "agora";
  if (elapsed < HOUR) return `há ${Math.floor(elapsed / MINUTE)} min`;
  if (elapsed < 24 * HOUR && calendarDaysBetween(date, now, timeZone) === 0) {
    return `há ${Math.floor(elapsed / HOUR)} h`;
  }
  if (calendarDaysBetween(date, now, timeZone) === 1) {
    return `ontem às ${formatTime(date, timeZone)}`;
  }
  return `em ${formatDayMonth(date, timeZone, now)}`;
}

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/**
 * A thread's date range, as in the design's "2 a 9 de dez": "9 de dez" for one day,
 * "28 de nov a 9 de dez" across months, with the year on both ends when either isn't
 * `now`'s year ("28 de dez de 2025 a 3 de jan de 2026").
 */
export function formatDateRange(first: Date, last: Date, timeZone: string, now: Date): string {
  const [a, b, today] = [first, last, now].map((d) => calendarDay(d, timeZone).split("-"));
  const withYear = a[0] !== today[0] || b[0] !== today[0];
  const day = (p: string[]) => String(Number(p[2]));
  const month = (p: string[]) => MONTHS[Number(p[1]) - 1];
  const full = (p: string[]) => `${day(p)} de ${month(p)}${withYear ? ` de ${p[0]}` : ""}`;
  if (a.join("-") === b.join("-")) return full(b);
  if (a[0] === b[0] && a[1] === b[1]) return `${day(a)} a ${full(b)}`;
  return `${full(a)} a ${full(b)}`;
}

/** "R$ 2.450" for whole amounts, "R$ 2.450,50" otherwise. The space doesn't break. */
export function formatBRL(amount: number): string {
  const whole = Number.isInteger(amount);
  return new Intl.NumberFormat(LOCALE, {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/** "1.234". */
export function formatNumber(value: number): string {
  return new Intl.NumberFormat(LOCALE).format(value);
}

// Lowercase words skipped when taking initials: "Time de Pessoas" → "TP".
const PARTICLES = new Set(["da", "das", "de", "do", "dos", "e"]);

/**
 * Avatar initials: "Dana Reyes" → "DR", "Time de Pessoas" → "TP", "Acme" → "AC".
 * Falls back to the email's local part: "financeiro@acme.com" → "FI".
 */
export function initials(name: string | null | undefined, email?: string): string {
  const words = (name ?? "")
    .trim()
    .split(/\s+/)
    .filter((word) => word && !PARTICLES.has(word.toLocaleLowerCase(LOCALE)))
    // Keep letters and digits only, so "(Acme)" or "Reyes," still count.
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter(Boolean);

  if (words.length >= 2) {
    return (words[0][0] + words[words.length - 1][0]).toLocaleUpperCase(LOCALE);
  }
  const single = words[0] ?? email?.split("@")[0]?.replace(/[^\p{L}\p{N}]/gu, "") ?? "";
  return single.slice(0, 2).toLocaleUpperCase(LOCALE) || "?";
}
