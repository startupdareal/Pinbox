import Link from "next/link";
import { calendarDaysBetween, formatDayMonth, formatHourShort, formatNumber } from "@/lib/format";
import { routes } from "@/lib/routes";
import type { BoardWeek } from "@/lib/stats";
import { formatSavedTotal } from "@/lib/time-saved";

// The daily summary card at the top of the board (PRD req. 22; task 6.4), as in the
// design: a black card, a lime heading with the period ("Desde ontem, 18h"), the
// paragraph, and two big counts, "No seu quadro" and "Ignorados". Under them, the last 7
// days from Stats (PRD 0004 req. 29): always 7 days, whatever the board's `?dias=`.

export const summaryCopy = {
  onBoard: "No seu quadro",
  skipped: "Ignorados",
  firstHeading: "Resumo do dia",
  firstText: (when: string) => `Seu primeiro resumo chega ${when}.`,
  weekLead: "Nos últimos 7 dias: ",
  weekTime: (time: string) => `${time} de volta`,
  weekCounts: (postIts: number, rejected: number) =>
    ` · ${formatNumber(postIts)} ${postIts === 1 ? "post-it" : "post-its"}, ${
      rejected === 0
        ? "nenhum rejeitado"
        : `${formatNumber(rejected)} ${rejected === 1 ? "rejeitado" : "rejeitados"}`
    } · `,
  weekLink: "Ver stats",
} as const;

/** "Desde ontem, 18h", "Desde hoje, 8h", "Desde 07/12, 8h30". */
export function periodHeading(periodStart: Date, now: Date, timeZone: string): string {
  const days = calendarDaysBetween(periodStart, now, timeZone);
  const day =
    days <= 0 ? "hoje" : days === 1 ? "ontem" : formatDayMonth(periodStart, timeZone, now);
  return `Desde ${day}, ${formatHourShort(periodStart, timeZone)}`;
}

/** "hoje às 08:00" while the time is still ahead today, "amanhã às 08:00" after it. */
export function nextSummaryAt(summaryTime: string, now: Date, timeZone: string): string {
  const current = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(now);
  return `${current < summaryTime ? "hoje" : "amanhã"} às ${summaryTime}`;
}

export type DailySummaryCardProps = {
  summary: { text: string; periodStart: string } | null;
  /** Live counts (D24): open notes on the board, and open skipped notes. */
  onBoard: number;
  skipped: number;
  summaryTime: string;
  now: Date;
  timeZone: string;
  /** Stats' "7 dias"; null hides the line (no post-its in the 7 days). */
  week: BoardWeek | null;
};

export function DailySummaryCard({
  summary,
  onBoard,
  skipped,
  summaryTime,
  now,
  timeZone,
  week,
}: DailySummaryCardProps) {
  const heading = summary
    ? periodHeading(new Date(summary.periodStart), now, timeZone)
    : summaryCopy.firstHeading;
  const text = summary
    ? summary.text
    : summaryCopy.firstText(nextSummaryAt(summaryTime, now, timeZone));

  return (
    <section
      aria-labelledby="daily-summary-heading"
      className="flex flex-wrap items-center gap-10 rounded-m bg-black p-8 text-white"
    >
      <div className="flex min-w-0 flex-[999_1_480px] flex-col gap-2">
        <h2 id="daily-summary-heading" className="text-body-s font-bold text-primary">
          {heading}
        </h2>
        <p className="text-body-l">{text}</p>
      </div>
      <dl className="flex flex-[1_1_240px] gap-10">
        <div className="flex flex-col">
          <dt className="text-body-s font-medium">{summaryCopy.onBoard}</dt>
          <dd className="font-display text-heading-h2 text-primary">{formatNumber(onBoard)}</dd>
        </div>
        <div className="flex flex-col">
          <dt className="text-body-s font-medium">{summaryCopy.skipped}</dt>
          <dd className="font-display text-heading-h2">{formatNumber(skipped)}</dd>
        </div>
      </dl>
      {week && (
        <p className="-mt-4 flex-[1_1_100%] border-t border-white/20 pt-4 text-body-s font-medium">
          {summaryCopy.weekLead}
          <strong className="text-primary">
            {summaryCopy.weekTime(formatSavedTotal(week.minutes))}
          </strong>
          {summaryCopy.weekCounts(week.postIts, week.rejected)}
          <Link href={routes.stats} className="text-white underline decoration-secondary">
            {summaryCopy.weekLink}
          </Link>
        </p>
      )}
    </section>
  );
}
