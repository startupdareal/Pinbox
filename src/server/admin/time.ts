// Every admin day and week is in São Paulo time, and weeks start on Monday (PRD 0006 Tech. §7).

import { zonedToUtc } from "@/lib/zoned-time";

export const ADMIN_TIME_ZONE = "America/Sao_Paulo";

const DAY_MS = 86_400_000;

/** The São Paulo calendar date of `instant`, as "YYYY-MM-DD". */
export function adminDay(instant: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: ADMIN_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

/** A "YYYY-MM-DD" day as a Date at UTC midnight, the way Postgres `date` columns come back. */
export function dayAsDate(day: string): Date {
  return new Date(`${day}T00:00:00Z`);
}

/** The day `n` days after `day` (negative goes back). */
export function addDays(day: string, n: number): string {
  return new Date(dayAsDate(day).getTime() + n * DAY_MS).toISOString().slice(0, 10);
}

/** The Monday of the week holding `day`. */
export function weekStartDay(day: string): string {
  const weekday = dayAsDate(day).getUTCDay(); // 0 = Sunday
  return addDays(day, -((weekday + 6) % 7));
}

/** The instant a São Paulo day starts. */
export function dayStart(day: string): Date {
  const [year, month, date] = day.split("-").map(Number);
  return zonedToUtc({ year, month, day: date, hour: 0, minute: 0 }, ADMIN_TIME_ZONE);
}
