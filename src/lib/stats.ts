// Stats for nerds (PRD 0002 §4.5, §4.7): the period, the tab and their URL (D52), and the
// pt-BR number formats the page uses. Pure, so the page and the query agree on dates.

import { addDays, daysBetween, weekday } from "./local-day";

export const STATS_PERIODS = ["7", "30", "tudo"] as const;
export type StatsPeriod = (typeof STATS_PERIODS)[number];

export const STATS_TABS = ["visao-geral", "rejeitados"] as const;
export type StatsTab = (typeof STATS_TABS)[number];

export const statsPeriodLabel: Record<StatsPeriod, string> = {
  "7": "7 dias",
  "30": "30 dias",
  tudo: "Desde o início",
};

export const statsTabLabel: Record<StatsTab, string> = {
  "visao-geral": "Visão geral",
  rejeitados: "Rejeitados",
};

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** `?periodo=`: 7 dias unless it names another period (req. 21). */
export function parseStatsPeriod(value: string | string[] | undefined): StatsPeriod {
  const v = first(value);
  return (STATS_PERIODS as readonly string[]).includes(v ?? "") ? (v as StatsPeriod) : "7";
}

/** `?aba=`: Visão geral unless it says rejeitados (req. 22). */
export function parseStatsTab(value: string | string[] | undefined): StatsTab {
  return first(value) === "rejeitados" ? "rejeitados" : "visao-geral";
}

/** `/stats`, `/stats?periodo=30&aba=rejeitados`: the defaults stay out of the URL (D52). */
export function statsUrl(period: StatsPeriod, tab: StatsTab): string {
  const params = new URLSearchParams();
  if (period !== "7") params.set("periodo", period);
  if (tab !== "visao-geral") params.set("aba", tab);
  const query = params.toString();
  return query ? `/stats?${query}` : "/stats";
}

export type StatsRange = {
  /** Local days, both included. */
  from: string;
  to: string;
  bucket: "day" | "week";
  /** Days in the range, for "≈ N min por dia". */
  days: number;
};

/**
 * The days a period covers, up to `today` (req. 21). "Desde o início" starts on the day of
 * the first sync, `startDay`, and counts in weeks.
 */
export function statsRange(
  period: StatsPeriod,
  today: string,
  startDay: string | null,
): StatsRange {
  if (period === "tudo") {
    const from = startDay && startDay < today ? startDay : today;
    return { from, to: today, bucket: "week", days: daysBetween(from, today) + 1 };
  }
  const days = Number(period);
  return { from: addDays(today, 1 - days), to: today, bucket: "day", days };
}

// ─── Formatting ─────────────────────────────────────────────────────────────

const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"] as const;

/** "03/12" from "2026-12-03". */
export function dayMonth(day: string): string {
  return `${day.slice(8, 10)}/${day.slice(5, 7)}`;
}

/** "Qui 03/12" from "2026-12-03". */
export function weekdayDayMonth(day: string): string {
  return `${WEEKDAYS[weekday(day)]} ${dayMonth(day)}`;
}

/** "9,5%": one decimal, pt-BR. 0 when there's nothing to divide by. */
export function formatPercent(part: number, whole: number): string {
  const value = whole > 0 ? (part / whole) * 100 : 0;
  return `${new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value)}%`;
}

/** "3 (5,8%)" for "Por baixo do capô" (req. 27). */
export function countWithShare(count: number, whole: number): string {
  return `${new Intl.NumberFormat("pt-BR").format(count)} (${formatPercent(count, whole)})`;
}

/** "2,4 s": a mean latency in seconds, one decimal. */
export function formatSeconds(ms: number): string {
  return `${new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(ms / 1000)} s`;
}
