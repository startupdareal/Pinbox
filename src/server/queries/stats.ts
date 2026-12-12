import "server-only";
import { cacheLife } from "next/cache";
import type { FeedbackKind, NoteCategory, RejectReason } from "@/generated/prisma/enums";
import type { PrismaClient } from "@/generated/prisma/client";
import { llmProviderLabel, type BoardCategory } from "@/lib/copy";
import { localDay } from "@/lib/local-day";
import {
  boardWeek,
  createdByCategory,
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
import {
  summarizeLedger,
  summarizeTimeSaved,
  type LedgerGroup,
  type LedgerSummary,
  type TimeSavedGroup,
  type TimeSavedSummary,
} from "@/lib/time-saved";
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
  /** The v2 note-based numbers: the page shows them until the v4 blocks replace them (5.x). */
  timeSaved: TimeSavedSummary;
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
  "$queryRaw" | "googleAccount" | "llmConnection" | "note" | "settings" | "timeSavedEntry"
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

/** The categories switched on in Settings: Coverage hides the others (req. 17). */
async function shownCategories(db: Db, userId: string): Promise<BoardCategory[]> {
  const switches = switchesFrom(await db.settings.findUnique({ where: { userId } }));
  return REJECTION_CATEGORIES.filter((c) => switches[SWITCH[c]]);
}

async function noteGroups(
  db: Db,
  userId: string,
  timeZone: string,
  range: StatsRange,
): Promise<TimeSavedGroup[]> {
  const rows = await db.$queryRaw<
    { day: string; category: NoteCategory; count: number; chars: number }[]
  >`
    SELECT to_char(n.created_at AT TIME ZONE ${timeZone}, 'YYYY-MM-DD') AS day,
           n.llm_category::text AS category,
           count(*)::int AS count,
           -- charsNotRead() in time-saved.ts: a skipped email spares its whole conversation.
           coalesce(sum(CASE WHEN n.llm_category = 'SKIPPED' THEN greatest(n.thread_chars, 0)
                             ELSE greatest(n.thread_chars - n.card_chars, 0) END), 0)::float8 AS chars
    FROM notes n
    WHERE n.user_id = ${userId}::uuid
      AND (n.created_at AT TIME ZONE ${timeZone})::date BETWEEN ${range.from}::date AND ${range.to}::date
    GROUP BY 1, 2`;
  return rows.map((r) => ({
    day: r.day,
    category: r.category,
    count: r.count,
    charsNotRead: r.chars,
  }));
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
  const [groups, ledger, counts, dates, shown, llm, feedback, model, rejections] =
    await Promise.all([
      noteGroups(db, userId, timeZone, range),
      ledgerGroups(db, userId, range),
      periodNoteCounts(db, userId, range),
      calendarDates(db, userId, timeZone, range),
      shownCategories(db, userId),
      llmTotals(db, userId, timeZone, range),
      feedbackTotals(db, userId, timeZone, range),
      modelName(db, userId),
      rejectionEvents(db, userId, timeZone, range),
    ]);
  const time = summarizeLedger(ledger, range);
  return {
    timeZone,
    today,
    now: now.toISOString(),
    rejections: summarizeRejections(rejections, createdByCategory(counts)),
    overview: {
      range,
      timeSaved: summarizeTimeSaved(groups, range),
      ledger: time,
      coverage: summarizeCoverage(counts, shown, dates),
      trust: summarizeTrust({
        counts,
        rejected: feedback.rejected,
        rescued: feedback.shouldBeOnBoard,
        ignored: time.ignored,
      }),
      model,
      ...llm,
      ...feedback,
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
