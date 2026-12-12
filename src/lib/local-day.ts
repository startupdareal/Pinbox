// Calendar days in the user's time zone, as "YYYY-MM-DD" strings. Pages render on a server
// whose time zone isn't the user's, so a day is always computed from a moment and an IANA
// zone. Arithmetic on the strings is plain UTC date math, which has no DST to trip on.

const DAY_MS = 24 * 60 * 60 * 1000;

/** "2026-12-09": the calendar day of `date` in `timeZone`. */
export function localDay(date: Date, timeZone: string): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone,
  }).format(date);
}

const toUtc = (day: string) => Date.parse(`${day}T00:00:00Z`);
const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The day `n` days after `day` (negative: before). */
export function addDays(day: string, n: number): string {
  return fromUtc(toUtc(day) + n * DAY_MS);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekday(day: string): number {
  return new Date(toUtc(day)).getUTCDay();
}

/** The Monday of `day`'s week (weeks start on Monday, PRD 0002 req. 24). */
export function mondayOf(day: string): string {
  return addDays(day, -((weekday(day) + 6) % 7));
}

/** Whole days from `from` to `to` (0 for the same day). */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to) - toUtc(from)) / DAY_MS);
}
