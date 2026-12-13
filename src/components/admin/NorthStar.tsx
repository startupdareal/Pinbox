import { adminCopy } from "@/lib/admin-copy";
import { formatChange, formatPeople, formatPercent } from "@/lib/admin-format";
import type { NorthStar as NorthStarData } from "@/server/admin/weekly";

const W = 260;
const H = 88;

/** The 12 weeks as polyline points, scaled to the highest week. */
export function sparkPoints(weeks: readonly number[]): [number, number][] {
  const max = Math.max(1, ...weeks);
  const plot = 76;
  return weeks.map((value, i) => [
    Math.round((i / Math.max(1, weeks.length - 1)) * (W - 12)) + 6,
    Math.round(6 + plot - (value / max) * plot),
  ]);
}

/** The black North Star card (req. 14, D142). */
export function NorthStar({ data }: { data: NorthStarData }) {
  const points = sparkPoints(data.weeks);
  const [lastX, lastY] = points[points.length - 1];
  const line = [
    adminCopy.northStarChange(formatChange(data.change)),
    data.shareOfActives === null
      ? null
      : adminCopy.northStarShare(formatPercent(data.shareOfActives, 0)),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="surface-dark flex flex-[1_1_420px] flex-wrap items-end justify-between gap-6 rounded-m p-8">
      <div className="flex flex-col gap-1">
        <h2 id="ns-h" className="text-body-s font-bold">
          {adminCopy.northStarLabel}
        </h2>
        <span className="font-display text-[64px] leading-[1.1] font-bold text-primary">
          {formatPeople(data.thisWeek)}
        </span>
        <span className="text-body-m">{adminCopy.northStarText}</span>
        <span className="text-body-s font-bold">{line}</span>
      </div>
      <figure className="m-0 flex flex-col gap-1">
        <svg
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={adminCopy.sparkAria(data.weeks[0], data.weeks[data.weeks.length - 1])}
        >
          <line x1="0" y1="84" x2={W} y2="84" stroke="#595959" strokeWidth="1" />
          <polyline
            points={points.map((p) => p.join(",")).join(" ")}
            fill="none"
            stroke="#E0FF00"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <circle cx={lastX} cy={lastY} r="5" fill="#E0FF00" stroke="#000000" strokeWidth="2" />
        </svg>
        <figcaption className="text-body-xss text-gray-700">{adminCopy.sparkCaption}</figcaption>
      </figure>
    </div>
  );
}
