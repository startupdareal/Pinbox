"use client";

// "Minutos de volta por dia/semana" (PRD 0002 req. 24; PRD 0004 req. 23). One black bar per
// day or week, from the entries' days; the bars add up to "Tempo de volta". Each bar is a
// button named by its value; on hover or focus it turns orange and a black tooltip with the
// same words appears above it. A day with no minutes has no bar.

import { useState } from "react";
import { axisMax, BAR_STEP, showsBarLabel } from "@/lib/charts";
import { cx } from "@/lib/cx";
import { formatNumber } from "@/lib/format";
import { dayMonth, weekdayDayMonth, type StatsPeriod } from "@/lib/stats";
import type { TimeSavedBucket } from "@/lib/time-saved";

export const savedChartCopy = {
  title: (bucket: "day" | "week") =>
    bucket === "week" ? "Minutos de volta por semana" : "Minutos de volta por dia",
  hint: "Passe o mouse numa barra para ver o valor",
  bar: (bucket: "day" | "week", start: string, minutes: number) =>
    `${bucket === "week" ? `Semana de ${dayMonth(start)}` : weekdayDayMonth(start)} · ${formatNumber(minutes)} min de volta`,
} as const;

export function SavedChart({
  buckets,
  bucket,
  period,
}: {
  buckets: readonly TimeSavedBucket[];
  bucket: "day" | "week";
  period: StatsPeriod;
}) {
  const [active, setActive] = useState<number | null>(null);
  const values = buckets.map((b) => Math.round(b.minutes));
  const max = axisMax(values, BAR_STEP[bucket]);
  const every = bucket === "week" ? 2 : period === "30" ? 5 : 1;
  const shortLabel = (start: string) => (period === "7" ? weekdayDayMonth(start) : dayMonth(start));

  return (
    <section
      aria-labelledby="stats-chart"
      className="flex flex-col gap-4 rounded-m bg-white p-6 shadow-card"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2 id="stats-chart" className="text-heading-h6 font-semibold">
          {savedChartCopy.title(bucket)}
        </h2>
        <span className="text-body-s">{savedChartCopy.hint}</span>
      </div>
      <div className="flex gap-2">
        <div
          aria-hidden="true"
          className="flex h-60 w-10 flex-none flex-col items-end justify-between text-body-xss leading-none"
        >
          <span>{formatNumber(max)}</span>
          <span>{formatNumber(max / 2)}</span>
          <span>0</span>
        </div>
        <div className="flex min-w-0 grow flex-col gap-2">
          <div className="relative flex h-60 items-end gap-0.5 border-b border-black">
            <div aria-hidden="true" className="absolute inset-x-0 top-0 border-t border-gray-600" />
            <div
              aria-hidden="true"
              className="absolute inset-x-0 top-1/2 border-t border-gray-600"
            />
            {buckets.map((b, i) => {
              const on = active === i;
              const height = (values[i] / max) * 100;
              const label = savedChartCopy.bar(bucket, b.start, values[i]);
              return (
                <div key={b.start} className="relative flex h-full min-w-0 flex-1 justify-center">
                  {on && (
                    <span
                      aria-hidden="true"
                      style={{ bottom: `calc(${height}% + 8px)` }}
                      className={cx(
                        "pointer-events-none absolute z-10 rounded-s bg-black px-2 py-1 text-body-xss font-medium whitespace-nowrap text-white",
                        i < buckets.length / 2 ? "left-0" : "right-0",
                      )}
                    >
                      {label}
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label={label}
                    data-bar
                    onMouseEnter={() => setActive(i)}
                    onMouseLeave={() => setActive(null)}
                    onFocus={() => setActive(i)}
                    onBlur={() => setActive(null)}
                    className="flex h-full w-full max-w-14 cursor-default items-end"
                  >
                    <span
                      style={{ height: `${height}%` }}
                      className={cx(
                        "block w-full rounded-t-[4px] transition-colors duration-200",
                        on ? "bg-secondary" : "bg-black",
                      )}
                    />
                  </button>
                </div>
              );
            })}
          </div>
          <div aria-hidden="true" className="flex gap-0.5">
            {buckets.map((b, i) => (
              <span
                key={b.start}
                className="min-w-0 flex-1 text-center text-body-xss whitespace-nowrap"
              >
                {showsBarLabel(i, buckets.length, every) ? shortLabel(b.start) : ""}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
