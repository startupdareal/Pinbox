import { adminCopy } from "@/lib/admin-copy";
import { formatCount, formatDayMonth, formatPercent } from "@/lib/admin-format";
import { COHORT_WEEKS } from "@/lib/admin-cohorts";
import type { CohortRow } from "@/server/admin/retention";
import { BarTip } from "./BarTip";

/** A cell's shade: black at 10–90% opacity (req. 17). */
export function cellAlpha(share: number): number {
  return 0.1 + 0.8 * share;
}

/**
 * D141: white or black text, whichever contrasts more with the cell (black at `alpha`
 * over white), by WCAG contrast. White wins from about 62% black.
 */
export function cellTextColor(alpha: number): "#FFFFFF" | "#000000" {
  const channel = 1 - alpha;
  const linear = channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  const withWhite = 1.05 / (linear + 0.05);
  const withBlack = (linear + 0.05) / 0.05;
  return withWhite > withBlack ? "#FFFFFF" : "#000000";
}

/** "Ativos depois de N semanas": signup weeks × weeks after (req. 17, D140). */
export function CohortTable({ rows }: { rows: CohortRow[] }) {
  const cell = "flex h-9 items-center justify-center rounded-s tabular-nums";
  return (
    <div className="flex-[2_1_560px] overflow-x-auto rounded-m bg-white p-6 shadow-card">
      <table className="w-full border-separate border-spacing-0 text-center text-body-s">
        <caption className="pb-4 text-left font-display text-content-m">
          {adminCopy.cohortCaption}
        </caption>
        <thead>
          <tr>
            <th scope="col" className="border-b border-gray-600 p-2 text-left font-bold">
              {adminCopy.cohortWeek}
            </th>
            <th scope="col" className="border-b border-gray-600 p-2 font-bold">
              {adminCopy.cohortPeople}
            </th>
            {COHORT_WEEKS.map((n) => (
              <th key={n} scope="col" className="border-b border-gray-600 p-2 font-bold">
                {adminCopy.cohortColumn(n)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const day = formatDayMonth(row.week);
            return (
              <tr key={row.week}>
                <th scope="row" className="px-2 py-1 text-left font-medium whitespace-nowrap">
                  {adminCopy.cohortRow(day)}
                </th>
                <td className="px-2 py-1 tabular-nums">
                  {row.cohort.hidden ? adminCopy.underTen : formatCount(row.cohort.value.people)}
                </td>
                {COHORT_WEEKS.map((n, i) => {
                  if (row.cohort.hidden) {
                    return (
                      <td key={n} className="p-1">
                        <BarTip
                          tip={adminCopy.hiddenTip}
                          className={`${cell} bg-gray-300 text-body-xss`}
                        >
                          {adminCopy.hidden}
                        </BarTip>
                      </td>
                    );
                  }
                  const value = row.cohort.value.cells[i];
                  if (value.future) {
                    return (
                      <td key={n} className="p-1">
                        <BarTip tip={adminCopy.futureTip(n)} className={`${cell} bg-gray-300`}>
                          {adminCopy.future}
                        </BarTip>
                      </td>
                    );
                  }
                  const share = formatPercent(value.share, 0);
                  const alpha = cellAlpha(value.share);
                  return (
                    <td key={n} className="p-1">
                      <BarTip
                        tip={adminCopy.cellTip(day, n, share)}
                        className={`${cell} font-bold`}
                        style={{
                          background: `rgba(0, 0, 0, ${alpha.toFixed(2)})`,
                          color: cellTextColor(alpha),
                        }}
                      >
                        {share}
                      </BarTip>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
