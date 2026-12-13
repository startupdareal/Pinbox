// Operations (PRD 0006 req. 20; D131, D146–D149): the Google cap and the last 24 hours.

import type { PrismaClient } from "@/generated/prisma/client";
import { GMAIL_UNITS_PER_MINUTE_LIMIT } from "../gmail/quota";
import { jobs } from "../jobs/definitions";
import { notStaff } from "./staff-sql";
import { addDays, type MetricWindow } from "./time";

type Db = Pick<PrismaClient, "$queryRaw">;

export type Operations = {
  /** Google accounts that ever granted access, those who left included. */
  grants: number;
  /** Message → analysis, minutes; null with no message in the last 24 h. */
  syncDelay: { medianMinutes: number; p95Minutes: number } | null;
  /** process-thread jobs waiting now; null when the queue's tables can't be read. */
  queued: number | null;
  /** Jobs of any queue that failed in the last 24 h; null as above. */
  failedJobs: number | null;
  /** Gmail errors ÷ calls, last 24 h; null without calls. */
  gmailErrorRate: number | null;
  /** The busiest user-minute's units ÷ the per-user minute limit; null without calls. */
  gmailQuotaUsed: number | null;
  /** LLM tokens in + out, last 24 h, ÷ people active today or yesterday; null with none. */
  tokensPerActiveUser: number | null;
  /** Median latency of successful classify calls, last 24 h, ms; null with none. */
  analysisMedianMs: number | null;
};

async function jobCounts(db: Db, since: Date): Promise<{ queued: number; failed: number } | null> {
  try {
    const [row] = await db.$queryRaw<{ queued: number; failed: number }[]>`
      SELECT count(*) FILTER (
               WHERE j.name = ${jobs.processThread.name} AND j.state IN ('created', 'retry'))::int AS queued,
             count(*) FILTER (WHERE j.state = 'failed' AND j.completed_on >= ${since})::int AS failed
      FROM pgboss.job j`;
    return row;
  } catch {
    // pg-boss hasn't created its schema yet (a fresh database): show "—".
    return null;
  }
}

export async function loadOperations(db: Db, window: MetricWindow): Promise<Operations> {
  const since = window.dayAgo;
  const yesterday = addDays(window.today, -1);
  const [[grants], [delay], counts, [gmail], [tokens], [latency]] = await Promise.all([
    db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM google_grants`,
    // D147: messages from others saved in the last 24 h, analysed after they arrived.
    db.$queryRaw<{ median_ms: number | null; p95_ms: number | null }[]>`
      SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY d.ms)::float8 AS median_ms,
             percentile_cont(0.95) WITHIN GROUP (ORDER BY d.ms)::float8 AS p95_ms
      FROM (
        SELECT extract(epoch FROM t.analyzed_at - m.sent_at) * 1000 AS ms
        FROM messages m
        JOIN threads t ON t.id = m.thread_id
        WHERE NOT m.is_from_user AND m.created_at >= ${since}
          AND t.analyzed_at >= m.created_at AND ${notStaff("m.user_id")}
      ) d`,
    jobCounts(db, since),
    db.$queryRaw<{ calls: number; errors: number; busiest: number | null }[]>`
      SELECT coalesce(sum(g.calls), 0)::int AS calls,
             coalesce(sum(g.errors), 0)::int AS errors,
             max(g.units)::int AS busiest
      FROM gmail_api_minutes g
      WHERE g.minute >= ${since} AND ${notStaff("g.user_id")}`,
    db.$queryRaw<{ tokens: number; people: number }[]>`
      SELECT (SELECT coalesce(sum(c.tokens_in + c.tokens_out), 0)::float8 FROM llm_calls c
              WHERE c.created_at >= ${since} AND ${notStaff("c.user_id")}) AS tokens,
             (SELECT count(DISTINCT a.user_id)::int FROM user_activity_days a
              WHERE a.day BETWEEN ${yesterday}::date AND ${window.today}::date
                AND ${notStaff("a.user_id")}) AS people`,
    db.$queryRaw<{ median_ms: number | null }[]>`
      SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY c.latency_ms)::float8 AS median_ms
      FROM llm_calls c
      WHERE c.purpose = 'CLASSIFY' AND c.ok AND c.created_at >= ${since}
        AND ${notStaff("c.user_id")}`,
  ]);
  return {
    grants: grants.n,
    syncDelay:
      delay.median_ms === null || delay.p95_ms === null
        ? null
        : { medianMinutes: delay.median_ms / 60_000, p95Minutes: delay.p95_ms / 60_000 },
    queued: counts?.queued ?? null,
    failedJobs: counts?.failed ?? null,
    gmailErrorRate: gmail.calls > 0 ? gmail.errors / gmail.calls : null,
    gmailQuotaUsed: gmail.busiest === null ? null : gmail.busiest / GMAIL_UNITS_PER_MINUTE_LIMIT,
    tokensPerActiveUser: tokens.people > 0 ? tokens.tokens / tokens.people : null,
    analysisMedianMs: latency.median_ms,
  };
}
