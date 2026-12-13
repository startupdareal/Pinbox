// Acquisition (PRD 0006 req. 15, 16; D132–D134, D144), over the chosen period.
// Browser steps count tab sessions; from "Permitiram o Gmail" on, people. The two join at
// CONSENT_GRANTED (D133). Staff never count.

import type { PrismaClient } from "@/generated/prisma/client";
import { notStaff } from "./staff-sql";
import type { MetricWindow } from "./time";

type Db = Pick<PrismaClient, "$queryRaw">;

export const FUNNEL_STEPS = ["clicked", "granted", "aiConnected", "firstBoard"] as const;
export type FunnelStep = (typeof FUNNEL_STEPS)[number];

export type FunnelBar = {
  step: FunnelStep;
  count: number;
  /** Of the step before (the first: of the visits); null when that is 0. */
  rate: number | null;
};

export type Acquisition = {
  /** Distinct tabs that saw the landing page. */
  visits: number;
  bars: FunnelBar[];
  /** The step after the first with the lowest rate under 100%; null when none loses anyone. */
  biggestDrop: FunnelStep | null;
  /** "Novos cadastros": CONSENT_GRANTED in the period. */
  signups: number;
  /** Median minutes from CONSENT_GRANTED to FIRST_BOARD_SEEN, signups of the period. */
  minutesToFirstBoard: number | null;
  /** Tabs that came back without the Gmail permission (D132). */
  refusals: number;
  activation: { eligible: number; activated: number; rate: number | null };
};

export const ACTIVATION_HOURS = 48;

export async function loadAcquisition(db: Db, window: MetricWindow): Promise<Acquisition> {
  const from = window.periodStart;
  const to = window.now;
  const activationEnd = new Date(to.getTime() - ACTIVATION_HOURS * 3_600_000);
  const [[sessions], [people], [activation]] = await Promise.all([
    db.$queryRaw<{ visits: number; clicked: number; refusals: number }[]>`
      SELECT count(DISTINCT e.session_id) FILTER (WHERE e.name = 'LANDING_VIEW')::int AS visits,
             count(DISTINCT e.session_id) FILTER (WHERE e.name = 'GOOGLE_CLICK')::int AS clicked,
             count(DISTINCT e.session_id) FILTER (WHERE e.name = 'CONSENT_DENIED')::int AS refusals
      FROM funnel_events e
      WHERE e.at >= ${from} AND e.at <= ${to}
        AND e.name IN ('LANDING_VIEW', 'GOOGLE_CLICK', 'CONSENT_DENIED')`,
    // The signups of the period, and how far each one got (at any time since).
    db.$queryRaw<
      { granted: number; ai_connected: number; first_board: number; median_ms: number | null }[]
    >`
      SELECT count(*)::int AS granted,
             count(ai.user_id)::int AS ai_connected,
             count(fb.user_id)::int AS first_board,
             percentile_cont(0.5) WITHIN GROUP (
               ORDER BY extract(epoch FROM fb.at - g.at) * 1000
             ) FILTER (WHERE fb.at >= g.at)::float8 AS median_ms
      FROM funnel_events g
      LEFT JOIN funnel_events ai ON ai.user_id = g.user_id AND ai.name = 'AI_CONNECTED'
      LEFT JOIN funnel_events fb ON fb.user_id = g.user_id AND fb.name = 'FIRST_BOARD_SEEN'
      WHERE g.name = 'CONSENT_GRANTED' AND g.user_id IS NOT NULL
        AND g.at >= ${from} AND g.at <= ${to} AND ${notStaff("g.user_id")}`,
    // D144: first board in the period and at least 48 h ago; activated = a DONE within 48 h.
    db.$queryRaw<{ eligible: number; activated: number }[]>`
      SELECT count(*)::int AS eligible,
             count(*) FILTER (WHERE EXISTS (
               SELECT 1 FROM feedback_events f
               WHERE f.user_id = fb.user_id AND f.kind = 'DONE'
                 AND f.created_at >= fb.at AND f.created_at <= fb.at + interval '48 hours'
             ))::int AS activated
      FROM funnel_events fb
      WHERE fb.name = 'FIRST_BOARD_SEEN' AND fb.user_id IS NOT NULL
        AND fb.at >= ${from} AND fb.at <= ${activationEnd} AND ${notStaff("fb.user_id")}`,
  ]);

  const counts: Record<FunnelStep, number> = {
    clicked: sessions.clicked,
    granted: people.granted,
    aiConnected: people.ai_connected,
    firstBoard: people.first_board,
  };
  let previous = sessions.visits;
  const bars = FUNNEL_STEPS.map((step) => {
    const count = counts[step];
    const rate = previous > 0 ? count / previous : null;
    previous = count;
    return { step, count, rate };
  });
  let biggestDrop: FunnelStep | null = null;
  let lowest = Infinity;
  // From the second step on, as the design does: visits → click is always the lowest and
  // would hide the drop worth acting on.
  for (const bar of bars.slice(1)) {
    // A step everyone passes isn't a drop.
    if (bar.rate !== null && bar.rate < 1 && bar.rate < lowest) {
      lowest = bar.rate;
      biggestDrop = bar.step;
    }
  }
  return {
    visits: sessions.visits,
    bars,
    biggestDrop,
    signups: people.granted,
    minutesToFirstBoard: people.median_ms === null ? null : people.median_ms / 60_000,
    refusals: sessions.refusals,
    activation: {
      eligible: activation.eligible,
      activated: activation.activated,
      rate: activation.eligible > 0 ? activation.activated / activation.eligible : null,
    },
  };
}
