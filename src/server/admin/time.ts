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

/** The periods the Indicadores page offers (req. 13). */
export const ADMIN_PERIODS = [7, 30, 90] as const;
export type AdminPeriod = (typeof ADMIN_PERIODS)[number];
export const DEFAULT_ADMIN_PERIOD: AdminPeriod = 30;

/** `?periodo=` → a period; anything else is the default. */
export function parseAdminPeriod(value: unknown): AdminPeriod {
  const n = Number(Array.isArray(value) ? value[0] : value);
  return (ADMIN_PERIODS as readonly number[]).includes(n)
    ? (n as AdminPeriod)
    : DEFAULT_ADMIN_PERIOD;
}

/** Everything a metric needs to know about "now" (São Paulo days, Monday weeks). */
export type MetricWindow = {
  now: Date;
  /** Today, "YYYY-MM-DD". */
  today: string;
  period: AdminPeriod;
  /** The period's first day, so the period is `period` days ending today. */
  periodFromDay: string;
  periodStart: Date;
  /** This week's Monday and the instant it started. */
  weekDay: string;
  weekStart: Date;
  /** Last week's Monday and the instant it started. */
  lastWeekStart: Date;
  /** The Monday 11 weeks before this one: the first of the 12-week series. */
  seriesStartDay: string;
  seriesStart: Date;
  /** 24 hours ago, for the operations block. */
  dayAgo: Date;
};

export function metricWindow(now: Date, period: AdminPeriod): MetricWindow {
  const today = adminDay(now);
  const periodFromDay = addDays(today, -(period - 1));
  const weekDay = weekStartDay(today);
  const seriesStartDay = addDays(weekDay, -7 * 11);
  return {
    now,
    today,
    period,
    periodFromDay,
    periodStart: dayStart(periodFromDay),
    weekDay,
    weekStart: dayStart(weekDay),
    lastWeekStart: dayStart(addDays(weekDay, -7)),
    seriesStartDay,
    seriesStart: dayStart(seriesStartDay),
    dayAgo: new Date(now.getTime() - DAY_MS),
  };
}
