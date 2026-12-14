import "server-only";
import { cacheLife } from "next/cache";
import type { FeedbackKind, NoteCategory, RejectReason } from "@/generated/prisma/enums";
import type { PrismaClient } from "@/generated/prisma/client";
import { llmProviderLabel, type BoardCategory } from "@/lib/copy";
import { localDay } from "@/lib/local-day";
import {
  boardWeek,
  createdByCategory,
  summarizeClosedConversations,
  type AwaitingTotals,
  type StatsClosedConversations,
  REJECTION_CATEGORIES,
  summarizeCoverage,
  summarizeRejections,
  summarizeTrust,
  statsRange,
  type BoardWeek,
  type PeriodNoteCount,
  type RejectionEvent,
  type StatsCoverage,
  type StatsPeriod,
  type StatsRange,
  type StatsRejections,
  type StatsTrust,
} from "@/lib/stats";
import { summarizeLedger, type LedgerGroup, type LedgerSummary } from "@/lib/time-saved";
import {
  IN_USE_DAYS,
  suggestionAnswer,
  suggestionReason,
  summarizeSuggestions,
  type RecentSuggestion,
  type StatsSuggestions,
} from "@/lib/board-suggestions";
import { switchesFrom } from "../analysis/board-category";
import { requireUser } from "../auth/session";
import { getDb } from "../db";

// Stats for nerds (PRD 0002 §4.5, Tech. §7; PRD 0004): SQL aggregates, never every note.
// Time comes from the time-saved ledger, grouped by the entry's day and the note's CURRENT
// category and status (PRD 0004 req. 2–9, D75). Coverage and trust count the notes with an
// entry in the period (D81). Days are in Settings.timeZone. The page is cached per user,
// period and day for 60 seconds (D51); the board's 7-day line reads the same data.

const DEFAULT_TIME_ZONE = "America/Sao_Paulo";

export type StatsOverview = {
  range: StatsRange;
  /** Time from the ledger (PRD 0004 §4.1, §4.3). */
  ledger: LedgerSummary;
  coverage: StatsCoverage;
  trust: StatsTrust;
  /** The connected model's name, or null without a connection. */
  model: string | null;
  tokensIn: number;
  tokensOut: number;
  /** Total classify latency ÷ distinct threads (D44); null without calls. */
  meanLatencyMs: number | null;
  /** Rejections in the period, old NOT_IMPORTANT ones included (req. 38, D43). */
  rejected: number;
  shouldBeOnBoard: number;
  /** "Conversas que você fechou" (PRD 0005 req. 36); null when the switch is off. */
  closed: StatsClosedConversations | null;
  /** "Quadros sugeridos pela IA" (PRD 0008 req. 26–30). */
  suggestions: StatsSuggestions;
};

export type StatsData = {
  overview: StatsOverview;
  rejections: StatsRejections;
  timeZone: string;
  today: string;
  /** When the numbers were computed (ISO), for "Quando" (they're cached for a minute). */
  now: string;
};

type Db = Pick<
  PrismaClient,
  | "$queryRaw"
  | "boardSuggestion"
  | "googleAccount"
  | "llmConnection"
  | "note"
  | "settings"
  | "timeSavedEntry"
>;

/**
 * The first day with data (D80): the first sync's local day or the earliest entry's day,
 * whichever is earlier. "Desde o início" starts there; the daily mean counts from it (D79).
 */
async function firstDay(db: Db, userId: string, timeZone: string): Promise<string | null> {
  const [account, entry] = await Promise.all([
    db.googleAccount.findUnique({ where: { userId }, select: { firstSyncStartedAt: true } }),
    db.timeSavedEntry.findFirst({
      where: { userId },
      orderBy: { day: "asc" },
      select: { day: true },
    }),
  ]);
  const days = [
    account?.firstSyncStartedAt ? localDay(account.firstSyncStartedAt, timeZone) : null,
    entry ? entry.day.toISOString().slice(0, 10) : null,
  ].filter((d): d is string => d !== null);
  if (days.length) return days.sort()[0];
  const first = await db.note.findFirst({
    where: { userId },
    orderBy: { createdAt: "asc" },
    select: { createdAt: true },
  });
  return first ? localDay(first.createdAt, timeZone) : null;
}

/**
 * Entries of the period by day, the note's current category and rejected (PRD 0004 req. 4–9).
 * The same sums as groupLedger() in time-saved.ts; a DB test compares them (Tech. §7).
 */
export async function ledgerGroups(
  db: Pick<PrismaClient, "$queryRaw">,
  userId: string,
  range: Pick<StatsRange, "from" | "to">,
): Promise<LedgerGroup[]> {
  const rows = await db.$queryRaw<
    {
      day: string;
      category: NoteCategory;
      rejected: boolean;
      entries: number;
      no_time_data: number;
      new_chars: number;
      card_chars: number;
      avoided_chars: number;
    }[]
  >`
    SELECT to_char(e.day, 'YYYY-MM-DD') AS day,
           n.category::text AS category,
           (n.status = 'REJECTED') AS rejected,
           count(*)::int AS entries,
           count(*) FILTER (WHERE e.no_time_data)::int AS no_time_data,
           coalesce(sum(greatest(e.new_chars, 0)) FILTER (WHERE NOT e.no_time_data), 0)::float8 AS new_chars,
           coalesce(sum(greatest(e.card_chars, 0)) FILTER (WHERE NOT e.no_time_data), 0)::float8 AS card_chars,
           coalesce(sum(greatest(e.new_chars - e.card_chars, 0)) FILTER (WHERE NOT e.no_time_data), 0)::float8 AS avoided_chars
    FROM time_saved_entries e
    JOIN notes n ON n.id = e.note_id
    WHERE e.user_id = ${userId}::uuid
      AND e.day BETWEEN ${range.from}::date AND ${range.to}::date
    GROUP BY 1, 2, 3`;
  return rows.map((r) => ({
    day: r.day,
    category: r.category,
    rejected: r.rejected,
    entries: r.entries,
    noTimeData: r.no_time_data,
    newChars: r.new_chars,
    cardChars: r.card_chars,
    avoidedChars: r.avoided_chars,
  }));
}

/** Notes with at least one entry in the period, by current category and status (D81). */
async function periodNoteCounts(
  db: Db,
  userId: string,
  range: StatsRange,
): Promise<PeriodNoteCount[]> {
  return db.$queryRaw<PeriodNoteCount[]>`
    SELECT n.category::text AS category, n.status::text AS status, count(*)::int AS count
    FROM notes n
    WHERE n.user_id = ${userId}::uuid
      AND EXISTS (
        SELECT 1 FROM time_saved_entries e
        WHERE e.note_id = n.id AND e.day BETWEEN ${range.from}::date AND ${range.to}::date)
    GROUP BY 1, 2`;
}

/** "N datas entraram na agenda": events created in the period, not hidden (D82). */
async function calendarDates(
  db: Db,
  userId: string,
  timeZone: string,
  range: StatsRange,
): Promise<number> {
  const [row] = await db.$queryRaw<{ count: number }[]>`
    SELECT count(*)::int AS count
    FROM calendar_events c
    WHERE c.user_id = ${userId}::uuid
      AND NOT c.hidden
      AND (c.created_at AT TIME ZONE ${timeZone})::date BETWEEN ${range.from}::date AND ${range.to}::date`;
  return row.count;
}

const SWITCH: Record<BoardCategory, keyof ReturnType<typeof switchesFrom>> = {
  NEEDS_REPLY: "showNeedsReply",
  NEEDS_ACTION: "showNeedsAction",
  DEADLINE: "showDeadlines",
  GOOD_TO_KNOW: "showGoodToKnow",
};

/**
 * The categories switched on in Settings: Coverage hides the others (req. 17). And
 * "Aguardando resposta": off, its tile and "Conversas que você fechou" are hidden.
 */
async function shownCategories(
  db: Db,
  userId: string,
): Promise<{ categories: BoardCategory[]; awaiting: boolean }> {
  const row = await db.settings.findUnique({ where: { userId } });
  const switches = switchesFrom(row);
  return {
    categories: REJECTION_CATEGORIES.filter((c) => switches[SWITCH[c]]),
    awaiting: row?.showAwaitingReply ?? true,
  };
}

/**
 * The period's cycle numbers (PRD 0005 req. 35–39, D96): the same rules as awaitingTotals()
 * in lib/stats.ts, which a DB test compares. A cycle belongs to the period of its email's
 * local day; a follow-up, to its own. One follow-up worked when the reply came within 7 days
 * and no other follow-up of the cycle came in between.
 */
export async function awaitingTotalsSql(
  db: Pick<PrismaClient, "$queryRaw">,
  userId: string,
  timeZone: string,
  range: Pick<StatsRange, "from" | "to">,
): Promise<AwaitingTotals> {
  const [[cycles], [nudges]] = await Promise.all([
    db.$queryRaw<
      {
        started: number;
        answered: number;
        closed_by_user: number;
        answer_ms: number;
        answer_count: number;
      }[]
    >`
      SELECT count(*)::int AS started,
             count(*) FILTER (WHERE f.outcome = 'ANSWERED')::int AS answered,
             count(*) FILTER (WHERE f.outcome = 'CLOSED_BY_USER')::int AS closed_by_user,
             coalesce(sum(extract(epoch FROM f.answered_at - greatest(f.sent_at, coalesce(f.last_nudge_at, f.sent_at))) * 1000)
               FILTER (WHERE f.outcome = 'ANSWERED' AND f.answered_at IS NOT NULL), 0)::float8 AS answer_ms,
             count(*) FILTER (WHERE f.outcome = 'ANSWERED' AND f.answered_at IS NOT NULL)::int AS answer_count
      FROM follow_ups f
      WHERE f.user_id = ${userId}::uuid
        AND (f.sent_at AT TIME ZONE ${timeZone})::date BETWEEN ${range.from}::date AND ${range.to}::date`,
    db.$queryRaw<{ made: number; worked: number }[]>`
      SELECT count(*)::int AS made,
             count(*) FILTER (
               WHERE f.answered_at > n.at
                 AND f.answered_at <= n.at + interval '7 days'
                 AND NOT EXISTS (
                   SELECT 1 FROM follow_up_nudges m
                   WHERE m.follow_up_id = n.follow_up_id AND m.at > n.at AND m.at < f.answered_at)
             )::int AS worked
      FROM follow_up_nudges n
      JOIN follow_ups f ON f.id = n.follow_up_id
      WHERE f.user_id = ${userId}::uuid
        AND (n.at AT TIME ZONE ${timeZone})::date BETWEEN ${range.from}::date AND ${range.to}::date`,
  ]);
  return {
    started: cycles.started,
    answered: cycles.answered,
    closedByUser: cycles.closed_by_user,
    nudgesMade: nudges.made,
    nudgesWorked: nudges.worked,
    answerMs: cycles.answer_ms,
    answerCount: cycles.answer_count,
  };
}

async function llmTotals(db: Db, userId: string, timeZone: string, range: StatsRange) {
  const [row] = await db.$queryRaw<
    { tokens_in: number; tokens_out: number; classify_ms: number; threads: number }[]
  >`
    SELECT coalesce(sum(c.tokens_in), 0)::float8 AS tokens_in,
           coalesce(sum(c.tokens_out), 0)::float8 AS tokens_out,
           coalesce(sum(c.latency_ms) FILTER (WHERE c.purpose = 'CLASSIFY'), 0)::float8 AS classify_ms,
           count(DISTINCT c.thread_id) FILTER (WHERE c.purpose = 'CLASSIFY')::int AS threads
    FROM llm_calls c
    WHERE c.user_id = ${userId}::uuid
      AND (c.created_at AT TIME ZONE ${timeZone})::date BETWEEN ${range.from}::date AND ${range.to}::date`;
  return {
    tokensIn: row.tokens_in,
    tokensOut: row.tokens_out,
    meanLatencyMs: row.threads > 0 ? row.classify_ms / row.threads : null,
  };
}

async function feedbackTotals(db: Db, userId: string, timeZone: string, range: StatsRange) {
  const [row] = await db.$queryRaw<{ rejected: number; should_be_on_board: number }[]>`
    SELECT count(*) FILTER (WHERE f.kind IN ('REJECTED', 'NOT_IMPORTANT'))::int AS rejected,
           count(*) FILTER (WHERE f.kind = 'SHOULD_BE_ON_BOARD')::int AS should_be_on_board
    FROM feedback_events f
    WHERE f.user_id = ${userId}::uuid
      AND (f.created_at AT TIME ZONE ${timeZone})::date BETWEEN ${range.from}::date AND ${range.to}::date`;
  return { rejected: row.rejected, shouldBeOnBoard: row.should_be_on_board };
}

/** Every rejection in the period, by the click's local day (D43), with its note's title. */
async function rejectionEvents(
  db: Db,
  userId: string,
  timeZone: string,
  range: StatsRange,
): Promise<RejectionEvent[]> {
  const rows = await db.$queryRaw<
    {
      id: string;
      kind: FeedbackKind;
      category: NoteCategory;
      reasons: RejectReason[];
      created_at: Date;
      thread_id: string | null;
      title: string | null;
    }[]
  >`
    SELECT f.id, f.kind::text AS kind, f.category::text AS category,
           f.reasons::text[] AS reasons, f.created_at, f.thread_id,
           coalesce(n.title, t.subject) AS title
    FROM feedback_events f
    LEFT JOIN threads t ON t.id = f.thread_id
    LEFT JOIN notes n ON n.thread_id = f.thread_id
    WHERE f.user_id = ${userId}::uuid
      AND f.kind IN ('REJECTED', 'NOT_IMPORTANT')
      AND (f.created_at AT TIME ZONE ${timeZone})::date BETWEEN ${range.from}::date AND ${range.to}::date
    ORDER BY f.created_at DESC, f.id DESC`;
  return rows.map((r) => ({
    id: r.id,
    at: r.created_at.toISOString(),
    category: r.category,
    reasons: r.reasons,
    legacy: r.kind === "NOT_IMPORTANT",
    threadId: r.thread_id,
    title: r.title,
  }));
}

/**
 * "Quadros sugeridos pela IA" (PRD 0008 req. 27–28, D189, D190): the suggestions first
 * shown in the period, by the local day of `shownAt`, in one grouped query. "Ainda em uso"
 * looks at the last 7 days from now, whatever the period.
 */
export async function suggestionTotals(
  db: Pick<PrismaClient, "$queryRaw">,
  userId: string,
  timeZone: string,
  range: StatsRange,
  now: Date,
) {
  const openedSince = new Date(now.getTime() - IN_USE_DAYS * 24 * 60 * 60_000);
  const [row] = await db.$queryRaw<
    { accepted: number; dismissed: number; unanswered: number; in_use: number }[]
  >`
    SELECT count(*) FILTER (WHERE s.status = 'ACCEPTED' AND s.undone_at IS NULL)::int AS accepted,
           count(*) FILTER (WHERE s.status = 'DISMISSED'
                               OR (s.status = 'ACCEPTED' AND s.undone_at IS NOT NULL))::int AS dismissed,
           count(*) FILTER (WHERE s.status IN ('PENDING', 'EXPIRED'))::int AS unanswered,
           count(*) FILTER (WHERE s.status = 'ACCEPTED' AND s.undone_at IS NULL
                               AND b.last_opened_at >= ${openedSince})::int AS in_use
    FROM board_suggestions s
    LEFT JOIN custom_boards b ON b.id = s.board_id
    WHERE s.user_id = ${userId}::uuid
      AND s.shown_at IS NOT NULL
      AND (s.shown_at AT TIME ZONE ${timeZone})::date BETWEEN ${range.from}::date AND ${range.to}::date`;
  return {
    accepted: row.accepted,
    dismissed: row.dismissed,
    unanswered: row.unanswered,
    inUse: row.in_use,
  };
}

/** "Sugestões mais recentes" (req. 29): the last 5 shown, whatever the period. */
export async function recentSuggestions(
  db: Pick<PrismaClient, "boardSuggestion">,
  userId: string,
  timeZone: string,
): Promise<RecentSuggestion[]> {
  const rows = await db.boardSuggestion.findMany({
    where: { userId, shownAt: { not: null } },
    orderBy: [{ shownAt: "desc" }, { position: "asc" }],
    take: 5,
    select: {
      id: true,
      shownAt: true,
      name: true,
      about: true,
      noteCount: true,
      status: true,
      undoneAt: true,
    },
  });
  return rows.map((row) => ({
    id: row.id,
    day: localDay(row.shownAt!, timeZone),
    name: row.name,
    reason: suggestionReason(row.about, row.noteCount),
    answer: suggestionAnswer(row.status, row.undoneAt),
  }));
}

async function modelName(db: Db, userId: string): Promise<string | null> {
  const connection = await db.llmConnection.findUnique({
    where: { userId },
    select: { provider: true, model: true, deployment: true, status: true },
  });
  if (!connection || connection.status === "NOT_CONFIGURED") return null;
  return connection.model || connection.deployment || llmProviderLabel[connection.provider];
}

/** Everything on the Stats page for one user and period, as of `now`. */
export async function loadStats(
  db: Db,
  userId: string,
  period: StatsPeriod,
  timeZone: string,
  now: Date,
): Promise<StatsData> {
  const today = localDay(now, timeZone);
  const range = statsRange(period, today, await firstDay(db, userId, timeZone));
  const [
    ledger,
    counts,
    dates,
    shown,
    llm,
    feedback,
    model,
    rejections,
    cycles,
    suggestionCounts,
    recent,
  ] = await Promise.all([
    ledgerGroups(db, userId, range),
    periodNoteCounts(db, userId, range),
    calendarDates(db, userId, timeZone, range),
    shownCategories(db, userId),
    llmTotals(db, userId, timeZone, range),
    feedbackTotals(db, userId, timeZone, range),
    modelName(db, userId),
    rejectionEvents(db, userId, timeZone, range),
    awaitingTotalsSql(db, userId, timeZone, range),
    suggestionTotals(db, userId, timeZone, range, now),
    recentSuggestions(db, userId, timeZone),
  ]);
  const time = summarizeLedger(ledger, range);
  return {
    timeZone,
    today,
    now: now.toISOString(),
    rejections: summarizeRejections(rejections, createdByCategory(counts), cycles.started),
    overview: {
      range,
      ledger: time,
      coverage: summarizeCoverage(counts, shown.categories, dates, shown.awaiting ? cycles : null),
      // "created" adds the cycles started, whatever the switch: they happened (D108).
      trust: summarizeTrust({
        counts,
        rejected: feedback.rejected,
        rescued: feedback.shouldBeOnBoard,
        ignored: time.ignored,
        cyclesStarted: cycles.started,
      }),
      model,
      ...llm,
      ...feedback,
      closed: shown.awaiting ? summarizeClosedConversations(cycles) : null,
      suggestions: summarizeSuggestions(suggestionCounts, recent),
    },
  };
}

/** Cached for 60 seconds per user, period and day (D51). */
async function cachedStats(
  userId: string,
  period: StatsPeriod,
  timeZone: string,
  today: string,
): Promise<StatsData> {
  "use cache";
  cacheLife({ stale: 30, revalidate: 60, expire: 120 });
  // `today` keys the cache, so a new day never reuses yesterday's numbers.
  void today;
  return loadStats(getDb(), userId, period, timeZone, new Date());
}

async function statsFor(userId: string, period: StatsPeriod): Promise<StatsData> {
  const settings = await getDb().settings.findUnique({
    where: { userId },
    select: { timeZone: true },
  });
  const timeZone = settings?.timeZone ?? DEFAULT_TIME_ZONE;
  return cachedStats(userId, period, timeZone, localDay(new Date(), timeZone));
}

export async function getStatsData(period: StatsPeriod): Promise<StatsData> {
  const user = await requireUser();
  return statsFor(user.id, period);
}

/**
 * The board's 7-day line (PRD 0004 req. 29): the same cached data as Stats' "7 dias", so the
 * two always agree; the board's `?dias=` switch doesn't change it.
 */
export async function getBoardWeek(): Promise<BoardWeek | null> {
  const user = await requireUser();
  return boardWeek((await statsFor(user.id, "7")).overview);
}
