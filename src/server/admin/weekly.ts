// The always-weekly numbers (PRD 0006 req. 14, 15): the North Star and weekly actives.
// Weeks are Monday to Sunday in São Paulo; "this week" runs to now (D142).

import type { PrismaClient } from "@/generated/prisma/client";
import { addDays, ADMIN_TIME_ZONE, type MetricWindow } from "./time";
import { notStaff } from "./staff-sql";

type Db = Pick<PrismaClient, "$queryRaw">;

export type NorthStar = {
  thisWeek: number;
  lastWeek: number;
  /** thisWeek − lastWeek. */
  change: number;
  /**
   * This week's closers who were also active ÷ this week's actives; null with no actives.
   * An Aguardando answer arrives by email, so someone can close a loop without opening
   * Pinbox: counting only the active ones keeps the share at 100% or less.
   */
  shareOfActives: number | null;
  /** 12 weekly values, oldest first, ending with this week. */
  weeks: number[];
};

export type WeeklyActives = {
  thisWeek: number;
  change: number;
  /** Google accounts ACTIVE now. */
  connected: number;
};

/** The 12 Mondays of the series, oldest first. */
export function seriesWeeks(window: Pick<MetricWindow, "seriesStartDay">): string[] {
  return Array.from({ length: 12 }, (_, i) => addDays(window.seriesStartDay, 7 * i));
}

function fill(weeks: string[], rows: { week: string; people: number }[]): number[] {
  const byWeek = new Map(rows.map((r) => [r.week, r.people]));
  return weeks.map((w) => byWeek.get(w) ?? 0);
}

/**
 * People who closed at least one loop each week (req. 7, D137): a DONE feedback event (an
 * undone one is deleted) or a follow-up answered that week. A person counts once a week.
 */
export async function loopsByWeek(db: Db, window: MetricWindow): Promise<number[]> {
  const rows = await db.$queryRaw<{ week: string; people: number }[]>`
    WITH loops AS (
      SELECT f.user_id, f.created_at AS at FROM feedback_events f
      WHERE f.kind = 'DONE' AND f.created_at >= ${window.seriesStart} AND ${notStaff("f.user_id")}
      UNION ALL
      SELECT u.user_id, u.answered_at FROM follow_ups u
      WHERE u.outcome = 'ANSWERED' AND u.answered_at >= ${window.seriesStart}
        AND ${notStaff("u.user_id")}
    )
    SELECT to_char(date_trunc('week', at AT TIME ZONE ${ADMIN_TIME_ZONE}), 'YYYY-MM-DD') AS week,
           count(DISTINCT user_id)::int AS people
    FROM loops WHERE at <= ${window.now}
    GROUP BY 1`;
  return fill(seriesWeeks(window), rows);
}

/** Distinct people with an activity day each week, the 12 weeks of the series. */
export async function activesByWeek(db: Db, window: MetricWindow): Promise<number[]> {
  const rows = await db.$queryRaw<{ week: string; people: number }[]>`
    SELECT to_char(date_trunc('week', a.day), 'YYYY-MM-DD') AS week,
           count(DISTINCT a.user_id)::int AS people
    FROM user_activity_days a
    WHERE a.day BETWEEN ${window.seriesStartDay}::date AND ${window.today}::date
      AND ${notStaff("a.user_id")}
    GROUP BY 1`;
  return fill(seriesWeeks(window), rows);
}

export async function loadWeekly(
  db: Db,
  window: MetricWindow,
): Promise<{ northStar: NorthStar; actives: WeeklyActives }> {
  const [loops, actives, [connected], [activeClosers]] = await Promise.all([
    loopsByWeek(db, window),
    activesByWeek(db, window),
    db.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM google_accounts g
      WHERE g.status = 'ACTIVE' AND ${notStaff("g.user_id")}`,
    db.$queryRaw<{ n: number }[]>`
      SELECT count(DISTINCT a.user_id)::int AS n
      FROM user_activity_days a
      WHERE a.day BETWEEN ${window.weekDay}::date AND ${window.today}::date
        AND ${notStaff("a.user_id")}
        AND (
          EXISTS (SELECT 1 FROM feedback_events f WHERE f.user_id = a.user_id AND f.kind = 'DONE'
                  AND f.created_at >= ${window.weekStart} AND f.created_at <= ${window.now})
          OR EXISTS (SELECT 1 FROM follow_ups u WHERE u.user_id = a.user_id AND u.outcome = 'ANSWERED'
                  AND u.answered_at >= ${window.weekStart} AND u.answered_at <= ${window.now})
        )`,
  ]);
  const [lastLoops, thisLoops] = loops.slice(-2);
  const [lastActives, thisActives] = actives.slice(-2);
  return {
    northStar: {
      thisWeek: thisLoops,
      lastWeek: lastLoops,
      change: thisLoops - lastLoops,
      shareOfActives: thisActives > 0 ? activeClosers.n / thisActives : null,
      weeks: loops,
    },
    actives: { thisWeek: thisActives, change: thisActives - lastActives, connected: connected.n },
  };
}
