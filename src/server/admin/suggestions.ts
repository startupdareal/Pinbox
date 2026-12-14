// Admin → Indicadores › "Quadros sugeridos pela IA" (PRD 0008 req. 33–37, D191, D192, D209,
// D216). Counts only: this file reads ids, statuses, positions and timestamps of
// board_suggestions, custom_boards and custom_board_pins, never their texts (the privacy
// guard forbids them here). Staff accounts are left out; the cohort is the suggestions shown
// in the admin period.

import type { PrismaClient } from "@/generated/prisma/client";
import { minGroup, type Guarded } from "./min-group";
import { notStaff } from "./staff-sql";
import type { MetricWindow } from "./time";

type Db = Pick<PrismaClient, "$queryRaw">;

const DAY_MS = 86_400_000;
/** "Ainda em uso após 14 dias" looks at accepted boards at least this old (D191). */
export const IN_USE_AFTER_DAYS = 14;
/** …that were opened in the last 7 days, or have an open pinned post-it. */
const OPENED_WITHIN_DAYS = 7;

export type SuggestionTiles = {
  shown: number;
  accepted: number;
  dismissed: number;
  unanswered: number;
  answered: number;
  /** accepted ÷ answered; null with nothing answered. */
  acceptanceRate: number | null;
  dismissedShare: number | null;
  /** Distinct people with ≥ 1 shown, and with ≥ 1 accepted. */
  usersShown: number;
  usersAccepted: number;
  /** Accepted at least 14 days ago, in the cohort. */
  acceptedOld: number;
  /** The share of those still in use; null when none is 14 days old yet. */
  inUseShare: number | null;
};

export type PositionBar = {
  position: 1 | 2 | 3;
  bar: Guarded<{ accepted: number; dismissed: number; rate: number }>;
};

export type AdminSuggestions = {
  /** Hidden with fewer than 10 people shown a suggestion in the period (req. 36). */
  tiles: Guarded<SuggestionTiles>;
  /** One per position; each hidden on its own under 10 people who answered there. */
  positions: PositionBar[];
};

const POSITIONS = [1, 2, 3] as const;

export async function loadSuggestions(db: Db, window: MetricWindow): Promise<AdminSuggestions> {
  const inUseBefore = new Date(window.now.getTime() - IN_USE_AFTER_DAYS * DAY_MS);
  const openedSince = new Date(window.now.getTime() - OPENED_WITHIN_DAYS * DAY_MS);
  const [[totals], [old], byPosition] = await Promise.all([
    db.$queryRaw<
      {
        accepted: number;
        dismissed: number;
        unanswered: number;
        users_shown: number;
        users_accepted: number;
      }[]
    >`
      SELECT count(*) FILTER (WHERE s.status = 'ACCEPTED' AND s.undone_at IS NULL)::int AS accepted,
             count(*) FILTER (WHERE s.status = 'DISMISSED'
                                 OR (s.status = 'ACCEPTED' AND s.undone_at IS NOT NULL))::int AS dismissed,
             count(*) FILTER (WHERE s.status IN ('PENDING', 'EXPIRED'))::int AS unanswered,
             count(DISTINCT s.user_id)::int AS users_shown,
             count(DISTINCT s.user_id) FILTER (WHERE s.status = 'ACCEPTED' AND s.undone_at IS NULL)::int AS users_accepted
      FROM board_suggestions s
      WHERE s.shown_at >= ${window.periodStart} AND s.shown_at <= ${window.now}
        AND ${notStaff("s.user_id")}`,
    // D191: the board still exists, and was opened in the last 7 days or has an open post-it.
    db.$queryRaw<{ accepted_old: number; in_use: number }[]>`
      SELECT count(*)::int AS accepted_old,
             count(*) FILTER (WHERE b.id IS NOT NULL AND (
               b.last_opened_at >= ${openedSince}
               OR EXISTS (SELECT 1 FROM custom_board_pins p
                          JOIN notes n ON n.thread_id = p.thread_id AND n.user_id = b.user_id
                          WHERE p.board_id = b.id AND n.status = 'OPEN')))::int AS in_use
      FROM board_suggestions s
      LEFT JOIN custom_boards b ON b.id = s.board_id
      WHERE s.shown_at >= ${window.periodStart} AND s.shown_at <= ${window.now}
        AND s.status = 'ACCEPTED' AND s.undone_at IS NULL
        AND s.answered_at <= ${inUseBefore}
        AND ${notStaff("s.user_id")}`,
    // Answered suggestions only (D216).
    db.$queryRaw<{ position: number; accepted: number; dismissed: number; users: number }[]>`
      SELECT s.position,
             count(*) FILTER (WHERE s.status = 'ACCEPTED' AND s.undone_at IS NULL)::int AS accepted,
             count(*) FILTER (WHERE s.status = 'DISMISSED'
                                 OR (s.status = 'ACCEPTED' AND s.undone_at IS NOT NULL))::int AS dismissed,
             count(DISTINCT s.user_id)::int AS users
      FROM board_suggestions s
      WHERE s.shown_at >= ${window.periodStart} AND s.shown_at <= ${window.now}
        AND s.status IN ('ACCEPTED', 'DISMISSED')
        AND ${notStaff("s.user_id")}
      GROUP BY s.position
      ORDER BY s.position`,
  ]);

  const answered = totals.accepted + totals.dismissed;
  return {
    tiles: minGroup(totals.users_shown, {
      shown: answered + totals.unanswered,
      accepted: totals.accepted,
      dismissed: totals.dismissed,
      unanswered: totals.unanswered,
      answered,
      acceptanceRate: answered ? totals.accepted / answered : null,
      dismissedShare: answered ? totals.dismissed / answered : null,
      usersShown: totals.users_shown,
      usersAccepted: totals.users_accepted,
      acceptedOld: old.accepted_old,
      inUseShare: old.accepted_old ? old.in_use / old.accepted_old : null,
    }),
    positions: POSITIONS.map((position) => {
      const row = byPosition.find((r) => r.position === position);
      const total = row ? row.accepted + row.dismissed : 0;
      return {
        position,
        bar: minGroup(row?.users ?? 0, {
          accepted: row?.accepted ?? 0,
          dismissed: row?.dismissed ?? 0,
          rate: total ? (row?.accepted ?? 0) / total : 0,
        }),
      };
    }),
  };
}
