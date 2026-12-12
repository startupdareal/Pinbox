// Stats for nerds (PRD 0002 §4.5, §4.7): the period, the tab and their URL (D52), and the
// pt-BR number formats the page uses. Pure, so the page and the query agree on dates.

import type { NoteCategory, RejectReason } from "@/generated/prisma/enums";
import type { BoardCategory } from "./copy";
import { addDays, daysBetween, localDay, weekday } from "./local-day";
import { REJECT_REASONS } from "./reject";
import type { TimeSavedGroup } from "./time-saved";
import { routes } from "./routes";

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
  return query ? `${routes.stats}?${query}` : routes.stats;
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

// ─── Rejeitados (req. 36–39) ────────────────────────────────────────────────

/** The matrix's rows, in the board's order. */
export const REJECTION_CATEGORIES = [
  "NEEDS_REPLY",
  "NEEDS_ACTION",
  "DEADLINE",
  "GOOD_TO_KNOW",
] as const satisfies readonly BoardCategory[];

export type RejectionEvent = {
  id: string;
  /** When the user rejected it (ISO). */
  at: string;
  /** The note's category when it was rejected (req. 38). */
  category: NoteCategory;
  /** Empty for the old NOT_IMPORTANT events. */
  reasons: RejectReason[];
  /** A NOT_IMPORTANT event from before v2 (req. 17). */
  legacy: boolean;
  /** Null when the thread is gone. */
  threadId: string | null;
  title: string | null;
};

export type StatsRejections = {
  /** Every rejection in the period, the old ones included. */
  total: number;
  legacy: number;
  /** Post-its created in the period, for the rates. */
  postIts: number;
  /** One rejection can have several reasons (req. 37). */
  reasonCounts: Record<RejectReason, number>;
  marks: number;
  matrix: Record<BoardCategory, Record<RejectReason, number>>;
  byCategory: Record<BoardCategory, { rejected: number; postIts: number }>;
  /** Newest first, at most 20 (req. 39). */
  recent: RejectionEvent[];
};

const zeroReasons = () =>
  Object.fromEntries(REJECT_REASONS.map((r) => [r, 0])) as Record<RejectReason, number>;

/**
 * The Rejeitados tab from the period's rejections (newest first) and its notes grouped by
 * day and the AI's category. Rates divide by post-its created in the period (D43).
 */
export function summarizeRejections(
  events: readonly RejectionEvent[],
  groups: readonly TimeSavedGroup[],
): StatsRejections {
  const reasonCounts = zeroReasons();
  const matrix = Object.fromEntries(REJECTION_CATEGORIES.map((c) => [c, zeroReasons()])) as Record<
    BoardCategory,
    Record<RejectReason, number>
  >;
  const byCategory = Object.fromEntries(
    REJECTION_CATEGORIES.map((c) => [c, { rejected: 0, postIts: 0 }]),
  ) as Record<BoardCategory, { rejected: number; postIts: number }>;

  for (const group of groups) {
    if (group.category !== "SKIPPED") byCategory[group.category].postIts += group.count;
  }
  for (const event of events) {
    const row = event.category === "SKIPPED" ? null : event.category;
    if (row) byCategory[row].rejected += 1;
    for (const reason of new Set(event.reasons)) {
      reasonCounts[reason] += 1;
      if (row) matrix[row][reason] += 1;
    }
  }

  return {
    total: events.length,
    legacy: events.filter((e) => e.legacy).length,
    postIts: REJECTION_CATEGORIES.reduce((sum, c) => sum + byCategory[c].postIts, 0),
    reasonCounts,
    marks: REJECT_REASONS.reduce((sum, r) => sum + reasonCounts[r], 0),
    matrix,
    byCategory,
    recent: events.slice(0, 20),
  };
}

/** "Quando" (req. 39): "Agora há pouco" within the hour, "Hoje", "Ontem", else "Seg 07/12". */
export function rejectionWhen(at: Date, now: Date, timeZone: string): string {
  if (now.getTime() - at.getTime() < 60 * 60 * 1000) return "Agora há pouco";
  const day = localDay(at, timeZone);
  const days = daysBetween(day, localDay(now, timeZone));
  if (days <= 0) return "Hoje";
  if (days === 1) return "Ontem";
  return weekdayDayMonth(day);
}
