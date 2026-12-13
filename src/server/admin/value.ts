// Value (PRD 0006 req. 19, 22; D145), over the chosen period.

import type { NoteCategory } from "@/generated/prisma/enums";
import type { PrismaClient } from "@/generated/prisma/client";
import { summarizeLedger, type LedgerGroup } from "@/lib/time-saved";
import { notStaff } from "./staff-sql";
import type { MetricWindow } from "./time";

type Db = Pick<PrismaClient, "$queryRaw">;

const DAY_MS = 86_400_000;

export type Value = {
  /** Median over people active in the period of their Tempo de volta per week, minutes. */
  minutesPerUserWeek: number | null;
  /** Follow-ups answered ÷ started (PRD 0005); null with none started ("—", req. 22). */
  answeredRate: number | null;
  started: number;
  answered: number;
  /** PRD 0005's mean time to an answer, days with one decimal; null without answers. */
  meanAnswerDays: number | null;
};

export function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export async function loadValue(db: Db, window: MetricWindow): Promise<Value> {
  const range = { from: window.periodFromDay, to: window.today, bucket: "day" as const };
  const [actives, groups, [cycles]] = await Promise.all([
    db.$queryRaw<{ user_id: string }[]>`
      SELECT DISTINCT a.user_id::text AS user_id FROM user_activity_days a
      WHERE a.day BETWEEN ${range.from}::date AND ${range.to}::date AND ${notStaff("a.user_id")}`,
    // The same grouping as Stats' ledgerGroups(), for everyone at once.
    db.$queryRaw<
      {
        user_id: string;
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
      SELECT e.user_id::text AS user_id,
             to_char(e.day, 'YYYY-MM-DD') AS day,
             n.category::text AS category,
             (n.status = 'REJECTED') AS rejected,
             count(*)::int AS entries,
             count(*) FILTER (WHERE e.no_time_data)::int AS no_time_data,
             coalesce(sum(greatest(e.new_chars, 0)) FILTER (WHERE NOT e.no_time_data), 0)::float8 AS new_chars,
             coalesce(sum(greatest(e.card_chars, 0)) FILTER (WHERE NOT e.no_time_data), 0)::float8 AS card_chars,
             coalesce(sum(greatest(e.new_chars - e.card_chars, 0)) FILTER (WHERE NOT e.no_time_data), 0)::float8 AS avoided_chars
      FROM time_saved_entries e
      JOIN notes n ON n.id = e.note_id
      WHERE e.day BETWEEN ${range.from}::date AND ${range.to}::date AND ${notStaff("e.user_id")}
      GROUP BY 1, 2, 3, 4`,
    // PRD 0005's cycle numbers (awaitingTotalsSql), for everyone, by when the email went out.
    db.$queryRaw<{ started: number; answered: number; answer_ms: number; answer_count: number }[]>`
      SELECT count(*)::int AS started,
             count(*) FILTER (WHERE f.outcome = 'ANSWERED')::int AS answered,
             coalesce(sum(extract(epoch FROM f.answered_at - greatest(f.sent_at, coalesce(f.last_nudge_at, f.sent_at))) * 1000)
               FILTER (WHERE f.outcome = 'ANSWERED' AND f.answered_at IS NOT NULL), 0)::float8 AS answer_ms,
             count(*) FILTER (WHERE f.outcome = 'ANSWERED' AND f.answered_at IS NOT NULL)::int AS answer_count
      FROM follow_ups f
      WHERE f.sent_at >= ${window.periodStart} AND f.sent_at <= ${window.now}
        AND ${notStaff("f.user_id")}`,
  ]);

  const byUser = new Map<string, LedgerGroup[]>();
  for (const g of groups) {
    const list = byUser.get(g.user_id) ?? [];
    list.push({
      day: g.day,
      category: g.category,
      rejected: g.rejected,
      entries: g.entries,
      noTimeData: g.no_time_data,
      newChars: g.new_chars,
      cardChars: g.card_chars,
      avoidedChars: g.avoided_chars,
    });
    byUser.set(g.user_id, list);
  }
  const weeks = window.period / 7;
  const perWeek = actives.map(
    ({ user_id }) => summarizeLedger(byUser.get(user_id) ?? [], range).total / weeks,
  );

  return {
    minutesPerUserWeek: median(perWeek),
    answeredRate: cycles.started > 0 ? cycles.answered / cycles.started : null,
    started: cycles.started,
    answered: cycles.answered,
    meanAnswerDays:
      cycles.answer_count > 0
        ? Math.round((cycles.answer_ms / cycles.answer_count / DAY_MS) * 10) / 10
        : null,
  };
}
