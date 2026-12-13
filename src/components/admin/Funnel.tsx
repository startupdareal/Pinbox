import { adminCopy } from "@/lib/admin-copy";
import { formatCount, formatPeople, formatPercent } from "@/lib/admin-format";
import { cx } from "@/lib/cx";
import type { Acquisition } from "@/server/admin/acquisition";
import { BarTip } from "./BarTip";

/** "Funil de entrada" (req. 16): black bars scaled to the first step, the worst step in orange. */
export function Funnel({ data }: { data: Acquisition }) {
  // Scaled to the first step (req. 16), or to a larger later one: signups from before the
  // funnel existed have no click.
  const scale = Math.max(1, ...data.bars.map((bar) => bar.count));
  const names = adminCopy.funnelSteps;
  const worst = data.biggestDrop;
  const worstIndex = data.bars.findIndex((bar) => bar.step === worst);
  return (
    <figure className="m-0 flex flex-[2_1_560px] flex-col gap-4 rounded-m bg-white p-6 shadow-card">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <span className="font-display text-content-m">{adminCopy.funnel}</span>
        <span className="text-body-s">
          {adminCopy.funnelHeader(formatCount(data.visits), formatPercent(data.bars[0].rate))}
        </span>
      </figcaption>
      <ol className="m-0 flex list-none flex-col gap-3 p-0">
        {data.bars.map((bar, i) => {
          const name = names[bar.step];
          const rate = formatPercent(bar.rate);
          return (
            <li
              key={bar.step}
              className="grid grid-cols-[minmax(0,200px)_minmax(0,1fr)_minmax(0,170px)] items-center gap-4"
            >
              <span className="text-body-s font-semibold">{name}</span>
              <BarTip
                tip={adminCopy.stepTip(name, formatPeople(bar.count))}
                className="block h-8 rounded-[4px] bg-gray-400"
              >
                <span
                  className="block h-full rounded-[4px] bg-black"
                  style={{ width: `${Math.max(1, (bar.count / scale) * 100).toFixed(1)}%` }}
                />
              </BarTip>
              <span className="flex flex-col text-body-s">
                <strong className="tabular-nums">{formatCount(bar.count)}</strong>
                <span
                  className={cx(
                    bar.step === worst &&
                      "font-bold underline decoration-secondary decoration-2 underline-offset-[3px]",
                  )}
                >
                  {i === 0 ? adminCopy.ofVisits(rate) : adminCopy.ofPrevious(rate)}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="m-0 rounded-m bg-tertiary px-4 py-2 text-body-s">
        <strong>{adminCopy.biggestDrop}</strong>{" "}
        {worstIndex > 0
          ? adminCopy.biggestDropText(
              names[data.bars[worstIndex - 1].step],
              names[data.bars[worstIndex].step],
              formatPercent(data.bars[worstIndex].rate),
            )
          : adminCopy.noDrop}
      </p>
    </figure>
  );
}
