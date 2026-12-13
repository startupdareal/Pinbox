// Retention (PRD 0006 req. 15, 17; D131, D139, D140): signup-week cohorts and the exits.

import type { PrismaClient } from "@/generated/prisma/client";
import { COHORT_ROWS, COHORT_WEEKS } from "@/lib/admin-cohorts";
import { minGroup, type Guarded } from "./min-group";
import { notStaff } from "./staff-sql";
import { addDays, ADMIN_TIME_ZONE, type MetricWindow } from "./time";

type Db = Pick<PrismaClient, "$queryRaw">;

export { COHORT_ROWS, COHORT_WEEKS };

/** A cohort cell: a share, or "·" for a week that hasn't ended. */
export type CohortCell = { future: true } | { future: false; share: number };

export type CohortRow = {
  /** The signup week's Monday, "YYYY-MM-DD". */
  week: string;
  /** People and cells, hidden under 10 people (req. 10). */
  cohort: Guarded<{ people: number; cells: CohortCell[] }>;
};

export type Retention = {
  cohorts: CohortRow[];
  /** Week-4 retention over the visible cohorts that have it, weighted by size; null if none. */
  week4: number | null;
  /** This week (D131). */
  disconnected: number;
  deleted: number;
  /** NEEDS_RECONNECT for 7 days or more. */
  needsReconnect: number;
};

export async function loadRetention(db: Db, window: MetricWindow): Promise<Retention> {
  const firstCohort = addDays(window.weekDay, -7 * (COHORT_ROWS - 1));
  const [rows, [exits], [stale]] = await Promise.all([
    // Per cohort: its size, and for each week N the people active in it.
    db.$queryRaw<{ week: string; people: number; n: number | null; active: number }[]>`
      WITH cohort AS (
        SELECT g.user_id, date_trunc('week', g.at AT TIME ZONE ${ADMIN_TIME_ZONE})::date AS week
        FROM funnel_events g
        WHERE g.name = 'CONSENT_GRANTED' AND g.user_id IS NOT NULL AND ${notStaff("g.user_id")}
          AND g.at >= (${firstCohort}::date::timestamp AT TIME ZONE ${ADMIN_TIME_ZONE})
      ),
      sizes AS (SELECT week, count(*)::int AS people FROM cohort GROUP BY week),
      activity AS (
        SELECT c.week, ((a.day - c.week) / 7)::int AS n, count(DISTINCT c.user_id)::int AS active
        FROM cohort c
        JOIN user_activity_days a ON a.user_id = c.user_id AND a.day >= c.week + 7
        GROUP BY 1, 2
      )
      SELECT to_char(s.week, 'YYYY-MM-DD') AS week, s.people, x.n, coalesce(x.active, 0)::int AS active
      FROM sizes s LEFT JOIN activity x ON x.week = s.week`,
    db.$queryRaw<{ disconnected: number; deleted: number }[]>`
      SELECT count(*) FILTER (WHERE gg.disconnected_at >= ${window.weekStart})::int AS disconnected,
             count(*) FILTER (WHERE gg.deleted_at >= ${window.weekStart})::int AS deleted
      FROM google_grants gg`,
    db.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM google_accounts g
      WHERE g.status = 'NEEDS_RECONNECT'
        AND g.status_changed_at <= ${new Date(window.now.getTime() - 7 * 86_400_000)}
        AND ${notStaff("g.user_id")}`,
  ]);

  const sizes = new Map<string, number>();
  const active = new Map<string, number>();
  for (const r of rows) {
    sizes.set(r.week, r.people);
    if (r.n !== null) active.set(`${r.week}:${r.n}`, r.active);
  }

  let week4People = 0;
  let week4Active = 0;
  const cohorts: CohortRow[] = [];
  for (let i = 0; i < COHORT_ROWS; i++) {
    const week = addDays(firstCohort, 7 * i);
    const people = sizes.get(week) ?? 0;
    // D140: "Semana N" is the N-th full week after the signup week; it has a value once over.
    const cells = COHORT_WEEKS.map((n): CohortCell => {
      const ended = addDays(week, 7 * (n + 1)) <= window.weekDay;
      if (!ended) return { future: true };
      return { future: false, share: people > 0 ? (active.get(`${week}:${n}`) ?? 0) / people : 0 };
    });
    const cohort = minGroup(people, { people, cells });
    if (!cohort.hidden) {
      const cell = cells[COHORT_WEEKS.indexOf(4)];
      if (!cell.future) {
        week4People += people;
        week4Active += active.get(`${week}:4`) ?? 0;
      }
    }
    cohorts.push({ week, cohort });
  }

  return {
    cohorts,
    week4: week4People > 0 ? week4Active / week4People : null,
    disconnected: exits.disconnected,
    deleted: exits.deleted,
    needsReconnect: stale.n,
  };
}
