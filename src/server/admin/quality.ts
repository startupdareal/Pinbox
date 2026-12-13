// AI quality (PRD 0006 req. 18; D138, D139), over the chosen period. "Post-its certeiros"
// is PRD 0004's formula (summarizeTrust) summed over everyone but staff.

import type { LlmProvider, RejectReason } from "@/generated/prisma/enums";
import type { PrismaClient } from "@/generated/prisma/client";
import { minGroup, MIN_GROUP, type Guarded } from "./min-group";
import { notStaff } from "./staff-sql";
import type { MetricWindow } from "./time";

type Db = Pick<PrismaClient, "$queryRaw">;

export const REJECT_REASONS: readonly RejectReason[] = [
  "WRONG_CATEGORY",
  "BAD_SUMMARY",
  "OUT_OF_PERIOD",
];

export type ProviderRow = {
  /** A provider, or "OTHERS" for the small ones pooled (req. 18). */
  provider: LlmProvider | "OTHERS";
  row: Guarded<{ users: number; failedRate: number | null; hitRate: number | null }>;
};

export type Quality = {
  /** 1 − rejected ÷ created, floored at 0; null with nothing created. */
  hitRate: number | null;
  created: number;
  rejected: number;
  /** SHOULD_BE_ON_BOARD per 1,000 ignored entries seen; null with none. */
  rescuedPerThousand: number | null;
  analyses: number;
  failed: number;
  failedRate: number | null;
  /** Each reason's share of the reasons given, in REJECT_REASONS order. */
  reasons: { reason: RejectReason; count: number; share: number | null }[];
  providers: ProviderRow[];
};

type ByProvider<T> = Map<LlmProvider, T>;

export async function loadQuality(db: Db, window: MetricWindow): Promise<Quality> {
  const fromDay = window.periodFromDay;
  const toDay = window.today;
  const from = window.periodStart;
  const to = window.now;
  const [notes, [feedback], [cycles], analyses, reasons, users] = await Promise.all([
    // D81: notes with a time entry in the period, by provider; board categories and SKIPPED.
    db.$queryRaw<{ provider: LlmProvider | null; created: number; ignored_entries: number }[]>`
      SELECT n.llm_provider::text AS provider,
             count(DISTINCT n.id) FILTER (
               WHERE n.category::text NOT IN ('SKIPPED', 'AWAITING_REPLY'))::int AS created,
             count(e.id) FILTER (WHERE n.category = 'SKIPPED')::int AS ignored_entries
      FROM notes n
      JOIN time_saved_entries e ON e.note_id = n.id
      WHERE e.day BETWEEN ${fromDay}::date AND ${toDay}::date AND ${notStaff("n.user_id")}
      GROUP BY 1`,
    db.$queryRaw<{ rejected: number; rescued: number }[]>`
      SELECT count(*) FILTER (WHERE f.kind IN ('REJECTED', 'NOT_IMPORTANT'))::int AS rejected,
             count(*) FILTER (WHERE f.kind = 'SHOULD_BE_ON_BOARD')::int AS rescued
      FROM feedback_events f
      WHERE f.created_at >= ${from} AND f.created_at <= ${to} AND ${notStaff("f.user_id")}`,
    // PRD 0005 D108: cycles started count as created post-its.
    db.$queryRaw<{ started: number }[]>`
      SELECT count(*)::int AS started FROM follow_ups u
      WHERE u.sent_at >= ${from} AND u.sent_at <= ${to} AND ${notStaff("u.user_id")}`,
    // D138: threads with a CLASSIFY call in the period; the provider of their latest call.
    db.$queryRaw<{ provider: LlmProvider; analyses: number; failed: number }[]>`
      SELECT last.provider::text AS provider,
             count(*)::int AS analyses,
             count(*) FILTER (WHERE t.analysis_state = 'FAILED')::int AS failed
      FROM (
        SELECT DISTINCT ON (c.thread_id) c.thread_id, c.provider
        FROM llm_calls c
        WHERE c.purpose = 'CLASSIFY' AND c.thread_id IS NOT NULL
          AND c.created_at >= ${from} AND c.created_at <= ${to} AND ${notStaff("c.user_id")}
        ORDER BY c.thread_id, c.created_at DESC
      ) last
      JOIN threads t ON t.id = last.thread_id
      GROUP BY 1`,
    db.$queryRaw<{ reason: RejectReason; count: number }[]>`
      SELECT r.reason::text AS reason, count(*)::int AS count
      FROM feedback_events f, unnest(f.reasons) AS r(reason)
      WHERE f.kind = 'REJECTED' AND f.created_at >= ${from} AND f.created_at <= ${to}
        AND ${notStaff("f.user_id")}
      GROUP BY 1`,
    // "Usuários" per provider: whose connection is that provider now (D138).
    db.$queryRaw<{ provider: LlmProvider; users: number }[]>`
      SELECT l.provider::text AS provider, count(*)::int AS users
      FROM llm_connections l
      WHERE l.status <> 'NOT_CONFIGURED' AND ${notStaff("l.user_id")}
      GROUP BY 1`,
  ]);
  // Rejections by the rejected note's provider, for the per-provider hit rate.
  const rejectedByProvider = await db.$queryRaw<{ provider: LlmProvider; rejected: number }[]>`
    SELECT n.llm_provider::text AS provider, count(*)::int AS rejected
    FROM feedback_events f
    JOIN notes n ON n.thread_id = f.thread_id
    WHERE f.kind IN ('REJECTED', 'NOT_IMPORTANT') AND n.llm_provider IS NOT NULL
      AND f.created_at >= ${from} AND f.created_at <= ${to} AND ${notStaff("f.user_id")}
    GROUP BY 1`;

  const created = notes.reduce((sum, r) => sum + r.created, 0) + cycles.started;
  const ignored = notes.reduce((sum, r) => sum + r.ignored_entries, 0);
  const ignoredSeen = ignored + feedback.rescued;
  const analysisTotal = analyses.reduce((sum, r) => sum + r.analyses, 0);
  const failedTotal = analyses.reduce((sum, r) => sum + r.failed, 0);
  const reasonTotal = reasons.reduce((sum, r) => sum + r.count, 0);

  const createdBy: ByProvider<number> = new Map();
  for (const r of notes) if (r.provider) createdBy.set(r.provider, r.created);
  const rejectedBy: ByProvider<number> = new Map(
    rejectedByProvider.map((r) => [r.provider, r.rejected]),
  );
  const analysesBy: ByProvider<{ analyses: number; failed: number }> = new Map(
    analyses.map((r) => [r.provider, r]),
  );

  return {
    hitRate: hit(created, feedback.rejected),
    created,
    rejected: feedback.rejected,
    rescuedPerThousand: ignoredSeen > 0 ? (feedback.rescued / ignoredSeen) * 1000 : null,
    analyses: analysisTotal,
    failed: failedTotal,
    failedRate: analysisTotal > 0 ? failedTotal / analysisTotal : null,
    reasons: REJECT_REASONS.map((reason) => {
      const count = reasons.find((r) => r.reason === reason)?.count ?? 0;
      return { reason, count, share: reasonTotal > 0 ? count / reasonTotal : null };
    }),
    providers: providerRows(users, (providers) => {
      const sum = <T>(map: ByProvider<T>, pick: (v: T) => number) =>
        providers.reduce((total, p) => total + (map.has(p) ? pick(map.get(p)!) : 0), 0);
      const a = sum(analysesBy, (v) => v.analyses);
      const f = sum(analysesBy, (v) => v.failed);
      return {
        failedRate: a > 0 ? f / a : null,
        hitRate: hit(
          sum(createdBy, (v) => v),
          sum(rejectedBy, (v) => v),
        ),
      };
    }),
  };
}

function hit(created: number, rejected: number): number | null {
  return created > 0 ? Math.max(0, 1 - rejected / created) : null;
}

/**
 * Rows for providers with 10+ users, most users first; the rest pooled into "Outros",
 * hidden if the pool is still under 10 (req. 10, 18). No row when nobody is in the pool.
 */
export function providerRows(
  users: { provider: LlmProvider; users: number }[],
  numbers: (providers: LlmProvider[]) => { failedRate: number | null; hitRate: number | null },
): ProviderRow[] {
  const sorted = [...users].sort(
    (a, b) => b.users - a.users || a.provider.localeCompare(b.provider),
  );
  const big = sorted.filter((r) => r.users >= MIN_GROUP);
  const small = sorted.filter((r) => r.users < MIN_GROUP && r.users > 0);
  const rows: ProviderRow[] = big.map((r) => ({
    provider: r.provider,
    row: minGroup(r.users, { users: r.users, ...numbers([r.provider]) }),
  }));
  if (small.length) {
    const pooled = small.reduce((sum, r) => sum + r.users, 0);
    rows.push({
      provider: "OTHERS",
      row: minGroup(pooled, { users: pooled, ...numbers(small.map((r) => r.provider)) }),
    });
  }
  return rows;
}
