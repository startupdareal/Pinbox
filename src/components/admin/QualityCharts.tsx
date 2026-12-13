import { adminCopy } from "@/lib/admin-copy";
import { llmProviderLabel } from "@/lib/copy";
import { formatCount, formatPercent } from "@/lib/admin-format";
import { rejectReasonLabel } from "@/lib/reject";
import type { Quality } from "@/server/admin/quality";
import { BarTip } from "./BarTip";

/** "Motivos das rejeições": one black bar per reason with its share (req. 18). */
export function ReasonBars({ reasons }: { reasons: Quality["reasons"] }) {
  const total = reasons.reduce((sum, r) => sum + r.count, 0);
  return (
    <figure className="m-0 flex flex-[1_1_420px] flex-col gap-4 rounded-m bg-white p-6 shadow-card">
      <figcaption className="font-display text-content-m">{adminCopy.reasons}</figcaption>
      {reasons.map((r) => {
        const label = rejectReasonLabel[r.reason];
        return (
          <div
            key={r.reason}
            className="grid grid-cols-[minmax(0,200px)_minmax(0,1fr)_48px] items-center gap-4"
          >
            <span className="text-body-s font-semibold">{label}</span>
            <BarTip
              tip={adminCopy.reasonTip(label, formatCount(r.count), formatCount(total))}
              className="block h-6 rounded-[4px] bg-gray-400"
            >
              <span
                className="block h-full rounded-[4px] bg-black"
                style={{ width: `${((r.share ?? 0) * 100).toFixed(1)}%` }}
              />
            </BarTip>
            <span className="text-right text-body-s font-bold tabular-nums">
              {formatPercent(r.share, 0)}
            </span>
          </div>
        );
      })}
    </figure>
  );
}

/** "Por provedor de IA", with small providers pooled and hidden under 10 (req. 10, 18). */
export function ProviderTable({ rows }: { rows: Quality["providers"] }) {
  const head = "border-b border-gray-600 p-2 font-bold";
  const cell = "border-b border-gray-600 p-2 text-right tabular-nums";
  return (
    <div className="flex-[1_1_420px] rounded-m bg-white p-6 shadow-card">
      <table className="w-full border-separate border-spacing-0 text-left text-body-s">
        <caption className="pb-4 text-left font-display text-content-m">
          {adminCopy.providers}
        </caption>
        <thead>
          <tr>
            {adminCopy.providerColumns.map((column, i) => (
              <th
                key={column}
                scope="col"
                className={i === 0 ? `${head} pl-0` : `${head} text-right`}
              >
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={4} className="py-2">
                {adminCopy.noProviders}
              </td>
            </tr>
          )}
          {rows.map(({ provider, row }) => {
            const name =
              provider === "OTHERS"
                ? row.hidden
                  ? adminCopy.othersHidden
                  : adminCopy.others
                : llmProviderLabel[provider];
            return (
              <tr key={provider}>
                <th scope="row" className="border-b border-gray-600 py-2 pr-2 font-medium">
                  {name}
                </th>
                {row.hidden ? (
                  [0, 1, 2].map((i) => (
                    <td key={i} className={cell}>
                      {adminCopy.hidden}
                    </td>
                  ))
                ) : (
                  <>
                    <td className={cell}>{formatCount(row.value.users)}</td>
                    <td className={cell}>{formatPercent(row.value.failedRate)}</td>
                    <td className={cell}>{formatPercent(row.value.hitRate)}</td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
