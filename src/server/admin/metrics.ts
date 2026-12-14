// Every number on Indicadores (PRD 0006 §4.4), as plain numbers. The page caches this for
// 10 minutes (kpis.ts, D150). Aggregates only: nothing here names or identifies a user.

import type { PrismaClient } from "@/generated/prisma/client";
import { loadAcquisition, type Acquisition } from "./acquisition";
import { loadOperations, type Operations } from "./operations";
import { loadQuality, type Quality } from "./quality";
import { loadRetention, type Retention } from "./retention";
import { loadSuggestions, type AdminSuggestions } from "./suggestions";
import { metricWindow, type AdminPeriod } from "./time";
import { loadValue, type Value } from "./value";
import { loadWeekly, type NorthStar, type WeeklyActives } from "./weekly";

export type AdminMetrics = {
  /** When these numbers were computed (ISO): "Atualizado às". */
  computedAt: string;
  period: AdminPeriod;
  northStar: NorthStar;
  actives: WeeklyActives;
  acquisition: Acquisition;
  retention: Retention;
  quality: Quality;
  /** "Quadros sugeridos pela IA" (PRD 0008 req. 33–36). */
  suggestions: AdminSuggestions;
  value: Value;
  operations: Operations;
};

export async function loadMetrics(
  db: Pick<PrismaClient, "$queryRaw">,
  now: Date,
  period: AdminPeriod,
): Promise<AdminMetrics> {
  const window = metricWindow(now, period);
  const [weekly, acquisition, retention, quality, suggestions, value, operations] =
    await Promise.all([
      loadWeekly(db, window),
      loadAcquisition(db, window),
      loadRetention(db, window),
      loadQuality(db, window),
      loadSuggestions(db, window),
      loadValue(db, window),
      loadOperations(db, window),
    ]);
  return {
    computedAt: now.toISOString(),
    period,
    ...weekly,
    acquisition,
    retention,
    quality,
    suggestions,
    value,
    operations,
  };
}
