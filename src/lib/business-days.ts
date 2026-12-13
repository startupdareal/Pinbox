// Business days for "Aguardando resposta" (PRD 0005 req. 13, D105): Monday to Friday in the
// user's time zone, no holidays. A wait keeps the local wall-clock time, so a message sent on
// Friday at 18:00 with a 3-day wait is due on Wednesday at 18:00.

import { addDays, daysBetween, localDay, weekday } from "./local-day";
import { zoneOffset } from "./zoned-time";

const isWeekend = (day: string) => {
  const d = weekday(day);
  return d === 0 || d === 6;
};

/** `n` business days after `start`, at the same local time. A weekend start counts from Monday. */
export function addBusinessDays(start: Date, n: number, timeZone: string): Date {
  // The local wall clock, as if it were UTC.
  const wall = start.getTime() + zoneOffset(start.getTime(), timeZone);
  let day = new Date(wall).toISOString().slice(0, 10);
  const timeOfDay = wall - Date.parse(`${day}T00:00:00Z`);
  for (let left = n; left > 0;) {
    day = addDays(day, 1);
    if (!isWeekend(day)) left -= 1;
  }
  const target = Date.parse(`${day}T00:00:00Z`) + timeOfDay;
  // Two passes settle the offset across a DST change.
  let utc = target - zoneOffset(target, timeZone);
  utc = target - zoneOffset(utc, timeZone);
  return new Date(utc);
}

/** Whole local calendar days from `from` to `now`: "Sem resposta há N dias" (req. 11). */
export function calendarDaysSince(from: Date, now: Date, timeZone: string): number {
  return Math.max(0, daysBetween(localDay(from, timeZone), localDay(now, timeZone)));
}
