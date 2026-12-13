// Indicadores' data (PRD 0006 req. 21, D150): the numbers are cached for 10 minutes per
// period; the staff check and the VIEW_KPIS log row run on every view, outside the cache,
// before the numbers are returned.

import "server-only";
import { cacheLife } from "next/cache";
import { getDb } from "../db";
import { loadMetrics, type AdminMetrics } from "./metrics";
import { staffAccess, type Staff } from "./staff";
import type { AdminPeriod } from "./time";

/** Ten minutes, then the next view recomputes ("Atualizado às" shows when). */
async function cachedMetrics(period: AdminPeriod): Promise<AdminMetrics> {
  "use cache";
  // revalidate 600: after ten minutes the next view refreshes in the background; expire
  // 660: after eleven without a view, it waits for fresh numbers.
  cacheLife({ stale: 60, revalidate: 600, expire: 660 });
  return loadMetrics(getDb(), new Date(), period);
}

export type KpisDeps = {
  access: typeof staffAccess;
  metrics: (period: AdminPeriod) => Promise<AdminMetrics>;
};

const defaultDeps: KpisDeps = { access: staffAccess, metrics: cachedMetrics };

/** Logs the view, then returns the (cached) numbers. */
export function loadKpis(
  staff: Staff,
  period: AdminPeriod,
  deps: KpisDeps = defaultDeps,
): Promise<AdminMetrics> {
  return deps.access(staff, "VIEW_KPIS", null, () => deps.metrics(period));
}
