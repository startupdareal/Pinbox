import "server-only";
import { cacheLife } from "next/cache";
import type { FeedbackKind, NoteCategory, RejectReason } from "@/generated/prisma/enums";
import type { PrismaClient } from "@/generated/prisma/client";
import { llmProviderLabel } from "@/lib/copy";
import { localDay } from "@/lib/local-day";
import {
  summarizeRejections,
  statsRange,
  type RejectionEvent,
  type StatsPeriod,
  type StatsRange,
  type StatsRejections,
} from "@/lib/stats";
import { summarizeTimeSaved, type TimeSavedGroup, type TimeSavedSummary } from "@/lib/time-saved";
import { requireUser } from "../auth/session";
import { getDb } from "../db";

// Stats for nerds (PRD 0002 §4.5, Tech. §7): SQL aggregates grouped by the user's local day
// and the AI's category (D42), never every note. Days are in Settings.timeZone. The page is
// cached per user, period and day for 60 seconds (D51).

const DEFAULT_TIME_ZONE = "America/Sao_Paulo";

export type StatsOverview = {
  range: StatsRange;
  timeSaved: TimeSavedSummary;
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

type Db = Pick<PrismaClient, "$queryRaw" | "googleAccount" | "llmConnection" | "note">;

/** The local day of the first sync, for "Desde o início" (req. 21). */
async function startDay(db: Db, userId: string, timeZone: string): Promise<string | null> {
  const account = await db.googleAccount.findUnique({
    where: { userId },
    select: { firstSyncStartedAt: true },
  });
  if (account?.firstSyncStartedAt) return localDay(account.firstSyncStartedAt, timeZone);
  const first = await db.note.findFirst({
    where: { userId },
    orderBy: { createdAt: "asc" },
    select: { createdAt: true },
  });
  return first ? localDay(first.createdAt, timeZone) : null;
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
  const range = statsRange(period, today, await startDay(db, userId, timeZone));
  const [groups, llm, feedback, model, rejections] = await Promise.all([
    noteGroups(db, userId, timeZone, range),
    llmTotals(db, userId, timeZone, range),
    feedbackTotals(db, userId, timeZone, range),
    modelName(db, userId),
    rejectionEvents(db, userId, timeZone, range),
  ]);
  return {
    timeZone,
    today,
    now: now.toISOString(),
    rejections: summarizeRejections(rejections, groups),
    overview: {
      range,
      timeSaved: summarizeTimeSaved(groups, range),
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

export async function getStatsData(period: StatsPeriod): Promise<StatsData> {
  const user = await requireUser();
  const settings = await getDb().settings.findUnique({
    where: { userId: user.id },
    select: { timeZone: true },
  });
  const timeZone = settings?.timeZone ?? DEFAULT_TIME_ZONE;
  return cachedStats(user.id, period, timeZone, localDay(new Date(), timeZone));
}
