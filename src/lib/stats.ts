// Stats for nerds (PRD 0002 §4.5, §4.7): the period, the tab and their URL (D52), and the
// pt-BR number formats the page uses. Pure, so the page and the query agree on dates.

import type {
  FollowUpOutcome,
  NoteCategory,
  NoteStatus,
  RejectReason,
} from "@/generated/prisma/enums";
import { isBoardCategory, type BoardCategory } from "./copy";
import { addDays, daysBetween, localDay, weekday } from "./local-day";
import { REJECT_REASONS } from "./reject";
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
  /**
   * Days for "≈ N min por dia" (PRD 0004 req. 10, D79): from the period's first day with
   * data (or its start, if later) to today. The card, the chart and the board line share it.
   */
  days: number;
};

/**
 * The days a period covers, up to `today` (req. 21). `firstDay` is the first day with data:
 * the earliest time-saved entry's day or the first sync's, whichever is earlier (D80).
 * "Desde o início" starts there and counts in weeks.
 */
export function statsRange(
  period: StatsPeriod,
  today: string,
  firstDay: string | null,
): StatsRange {
  if (period === "tudo") {
    const from = firstDay && firstDay < today ? firstDay : today;
    return { from, to: today, bucket: "week", days: daysBetween(from, today) + 1 };
  }
  const length = Number(period);
  const from = addDays(today, 1 - length);
  // D79: days before the first email read don't count for the daily mean.
  const start = firstDay && firstDay > from ? (firstDay < today ? firstDay : today) : from;
  return { from, to: today, bucket: "day", days: daysBetween(start, today) + 1 };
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

/** "2,4 s": a mean latency in seconds, one decimal. */
export function formatSeconds(ms: number): string {
  return `${new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(ms / 1000)} s`;
}

// ─── Rejeitados (req. 36–39) ────────────────────────────────────────────────

/** The four board categories, in the board's order (Coverage's tiles). */
export const REJECTION_CATEGORIES = [
  "NEEDS_REPLY",
  "NEEDS_ACTION",
  "DEADLINE",
  "GOOD_TO_KNOW",
] as const satisfies readonly BoardCategory[];

/** The Rejeitados matrix's rows: the four, then "Aguardando" (PRD 0005 req. 39). */
export const REJECTION_ROWS = [...REJECTION_CATEGORIES, "AWAITING_REPLY"] as const;
export type RejectionRow = (typeof REJECTION_ROWS)[number];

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
  /** Post-its created in the period, for the rates (cycles started included, D108). */
  postIts: number;
  /** One rejection can have several reasons (req. 37). */
  reasonCounts: Record<RejectReason, number>;
  marks: number;
  matrix: Record<RejectionRow, Record<RejectReason, number>>;
  /** "Aguardando": its rejections ÷ the cycles started (PRD 0005 req. 39). */
  byCategory: Record<RejectionRow, { rejected: number; postIts: number }>;
  /** Newest first, at most 20 (req. 39). */
  recent: RejectionEvent[];
};

const zeroReasons = () =>
  Object.fromEntries(REJECT_REASONS.map((r) => [r, 0])) as Record<RejectReason, number>;

/**
 * The Rejeitados tab from the period's rejections (newest first) and the post-its created in
 * the period per current category, rejected ones included: the same `created` as "Post-its
 * certeiros" (PRD 0004 req. 20, 28; D43, D81). "Aguardando" divides by the cycles started
 * (PRD 0005 req. 39, D108).
 */
export function summarizeRejections(
  events: readonly RejectionEvent[],
  created: Readonly<Record<BoardCategory, number>>,
  cyclesStarted = 0,
): StatsRejections {
  const reasonCounts = zeroReasons();
  const matrix = Object.fromEntries(REJECTION_ROWS.map((c) => [c, zeroReasons()])) as Record<
    RejectionRow,
    Record<RejectReason, number>
  >;
  const byCategory = Object.fromEntries(
    REJECTION_ROWS.map((c) => [c, { rejected: 0, postIts: 0 }]),
  ) as Record<RejectionRow, { rejected: number; postIts: number }>;

  for (const c of REJECTION_CATEGORIES) byCategory[c].postIts = created[c];
  byCategory.AWAITING_REPLY.postIts = cyclesStarted;
  for (const event of events) {
    const row: RejectionRow | null =
      isBoardCategory(event.category) || event.category === "AWAITING_REPLY"
        ? event.category
        : null;
    if (row) byCategory[row].rejected += 1;
    for (const reason of new Set(event.reasons)) {
      reasonCounts[reason] += 1;
      if (row) matrix[row][reason] += 1;
    }
  }

  return {
    total: events.length,
    legacy: events.filter((e) => e.legacy).length,
    postIts: REJECTION_ROWS.reduce((sum, c) => sum + byCategory[c].postIts, 0),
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

// ─── Coverage and trust (PRD 0004 §4.4–4.5) ─────────────────────────────────

/** Below this many post-its, "Acerto da triagem" shows the low-data strip (req. 21). */
export const LOW_DATA_POST_ITS = 30;

/** Notes with at least one time-saved entry in the period, by current category and status. */
export type PeriodNoteCount = { category: NoteCategory; status: NoteStatus; count: number };

export type StatsCoverage = {
  /** Valid post-its per category (not rejected), and how many are resolved now (req. 17). */
  byCategory: Record<BoardCategory, { postIts: number; resolved: number }>;
  /** The categories switched on in Settings: the others' tiles are hidden (req. 17, D13). */
  shown: BoardCategory[];
  /** "N de N post-its resolvidos": the sum of the shown tiles (req. 18). */
  postIts: number;
  resolved: number;
  /** "N datas entraram na agenda" (req. 18, D82). */
  dates: number;
  /**
   * The fifth tile (PRD 0005 req. 35): cycles started and how many got a reply. Null when
   * the switch is off (hidden). Its cycles count in the line under the grid: answered and
   * closed ones are resolved.
   */
  awaiting: { started: number; answered: number } | null;
};

export type StatsTrust = {
  /** Post-its created in the period, rejected ones included (req. 20, D81). */
  created: number;
  /** Rejections in the period, by click date (D43). */
  rejected: number;
  /** max(0, 1 − rejected ÷ created); null with nothing created ("—", req. 20). */
  hitRate: number | null;
  /** "Deveria estar no quadro" in the period. */
  rescued: number;
  /** "de N ignorados": ignored entries + rescued (req. 20). */
  ignoredSeen: number;
  /** Fewer than 30 post-its created (req. 21). */
  fewData: boolean;
};

const zeroByCategory = <T>(make: () => T) =>
  Object.fromEntries(REJECTION_CATEGORIES.map((c) => [c, make()])) as Record<BoardCategory, T>;

/** Post-its created in the period per current category, rejected ones included (D81). */
export function createdByCategory(
  counts: readonly PeriodNoteCount[],
): Record<BoardCategory, number> {
  const created = zeroByCategory(() => 0);
  // An "Aguardando resposta" note is counted by its FollowUps instead (D108).
  for (const c of counts) if (isBoardCategory(c.category)) created[c.category] += c.count;
  return created;
}

export function summarizeCoverage(
  counts: readonly PeriodNoteCount[],
  shown: readonly BoardCategory[],
  dates: number,
  /** Null when "Aguardando resposta" is off. */
  awaiting: AwaitingTotals | null = null,
): StatsCoverage {
  const byCategory = zeroByCategory(() => ({ postIts: 0, resolved: 0 }));
  for (const c of counts) {
    // The four tiles leave "Aguardando resposta" out (PRD 0005 req. 35).
    if (!isBoardCategory(c.category) || c.status === "REJECTED") continue;
    byCategory[c.category].postIts += c.count;
    if (c.status === "DONE") byCategory[c.category].resolved += c.count;
  }
  const visible = REJECTION_CATEGORIES.filter((c) => shown.includes(c));
  return {
    byCategory,
    shown: visible,
    postIts: visible.reduce((sum, c) => sum + byCategory[c].postIts, 0) + (awaiting?.started ?? 0),
    resolved:
      visible.reduce((sum, c) => sum + byCategory[c].resolved, 0) +
      (awaiting ? awaiting.answered + awaiting.closedByUser : 0),
    dates,
    awaiting: awaiting && { started: awaiting.started, answered: awaiting.answered },
  };
}

export function summarizeTrust(input: {
  counts: readonly PeriodNoteCount[];
  rejected: number;
  rescued: number;
  /** Ignored entries in the period ("Ruído filtrado"). */
  ignored: number;
  /** Cycles started in the period (PRD 0005 req. 38, D108). */
  cyclesStarted?: number;
}): StatsTrust {
  const created =
    Object.values(createdByCategory(input.counts)).reduce((a, b) => a + b, 0) +
    (input.cyclesStarted ?? 0);
  return {
    created,
    rejected: input.rejected,
    // D43 can count more rejections in a period than post-its created in it: floor at 0.
    hitRate: created > 0 ? Math.max(0, 1 - input.rejected / created) : null,
    rescued: input.rescued,
    ignoredSeen: input.ignored + input.rescued,
    fewData: created < LOW_DATA_POST_ITS,
  };
}

// ─── The board's 7-day line (PRD 0004 req. 29) ──────────────────────────────

/** "Nos últimos 7 dias: 4h 52min de volta · 55 post-its, 3 rejeitados". */
export type BoardWeek = {
  /** Tempo de volta, minutes (req. 6). */
  minutes: number;
  /** Post-its created (req. 20). */
  postIts: number;
  rejected: number;
};

/** The line's numbers from Stats' "7 dias"; null hides it (no post-its in the 7 days). */
export function boardWeek(overview: {
  ledger: { total: number };
  trust: { created: number; rejected: number };
}): BoardWeek | null {
  if (overview.trust.created === 0) return null;
  return {
    minutes: overview.ledger.total,
    postIts: overview.trust.created,
    rejected: overview.trust.rejected,
  };
}

// ─── "Aguardando resposta" (PRD 0005 req. 35–39, D96) ───────────────────────

/** A reply within this many days of a follow-up means the follow-up worked (req. 36). */
export const NUDGE_WORKED_DAYS = 7;
/** Below this many follow-ups, "Cobranças que funcionaram" shows "3 de 4" (req. 36). */
export const LOW_DATA_NUDGES = 5;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The period's numbers; the SQL in queries/stats.ts gives the same (a DB test compares). */
export type AwaitingTotals = {
  /** Cycles whose email was sent in the period, rejected ones included (D108). */
  started: number;
  /** Of those, the ones that got a reply. */
  answered: number;
  closedByUser: number;
  /** Follow-ups made in the period, in the thread or elsewhere. */
  nudgesMade: number;
  /** Of those, the ones followed by a reply within 7 days, with no other follow-up between. */
  nudgesWorked: number;
  /** Sum and count of `answeredAt − max(sentAt, lastNudgeAt)` over the answered ones, ms. */
  answerMs: number;
  answerCount: number;
};

export type AwaitingCycle = {
  id: string;
  /** Local day of `sentAt`. */
  sentDay: string;
  outcome: FollowUpOutcome;
  sentAt: Date;
  lastNudgeAt: Date | null;
  answeredAt: Date | null;
};

export type AwaitingNudge = { followUpId: string; at: Date; /** Local day of `at`. */ day: string };

const inRange = (day: string, range: Pick<StatsRange, "from" | "to">) =>
  day >= range.from && day <= range.to;

/**
 * The period's cycle numbers from every cycle and follow-up of the user (D96): the TypeScript
 * twin of the query, for the comparison test and for reading the rules.
 */
export function awaitingTotals(
  cycles: readonly AwaitingCycle[],
  nudges: readonly AwaitingNudge[],
  range: Pick<StatsRange, "from" | "to">,
): AwaitingTotals {
  const totals: AwaitingTotals = {
    started: 0,
    answered: 0,
    closedByUser: 0,
    nudgesMade: 0,
    nudgesWorked: 0,
    answerMs: 0,
    answerCount: 0,
  };
  const byId = new Map(cycles.map((c) => [c.id, c]));
  for (const c of cycles) {
    if (!inRange(c.sentDay, range)) continue;
    totals.started += 1;
    if (c.outcome === "CLOSED_BY_USER") totals.closedByUser += 1;
    if (c.outcome !== "ANSWERED") continue;
    totals.answered += 1;
    if (c.answeredAt) {
      const from = c.lastNudgeAt && c.lastNudgeAt > c.sentAt ? c.lastNudgeAt : c.sentAt;
      totals.answerMs += c.answeredAt.getTime() - from.getTime();
      totals.answerCount += 1;
    }
  }
  for (const n of nudges) {
    if (!inRange(n.day, range)) continue;
    totals.nudgesMade += 1;
    const answeredAt = byId.get(n.followUpId)?.answeredAt;
    if (!answeredAt || answeredAt <= n.at) continue;
    if (answeredAt.getTime() - n.at.getTime() > NUDGE_WORKED_DAYS * DAY_MS) continue;
    const later = nudges.some(
      (m) => m.followUpId === n.followUpId && m.at > n.at && m.at < answeredAt,
    );
    if (!later) totals.nudgesWorked += 1;
  }
  return totals;
}

/** "Conversas que você fechou" (req. 36). */
export type StatsClosedConversations = {
  started: number;
  answered: number;
  nudgesMade: number;
  nudgesWorked: number;
  /** Fewer than 5 follow-ups: "3 de 4" in place of the percentage. */
  fewNudges: boolean;
  /** Mean days to a reply, one decimal; null with no answers ("—"). */
  meanAnswerDays: number | null;
};

export function summarizeClosedConversations(totals: AwaitingTotals): StatsClosedConversations {
  return {
    started: totals.started,
    answered: totals.answered,
    nudgesMade: totals.nudgesMade,
    nudgesWorked: totals.nudgesWorked,
    fewNudges: totals.nudgesMade < LOW_DATA_NUDGES,
    meanAnswerDays:
      totals.answerCount > 0
        ? Math.round((totals.answerMs / totals.answerCount / DAY_MS) * 10) / 10
        : null,
  };
}
