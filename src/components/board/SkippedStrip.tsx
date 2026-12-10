import Link from "next/link";
import type { SkipReason } from "@/generated/prisma/enums";
import { actions, filterLabel, skippedHeading, skipReasonPlural } from "@/lib/copy";
import { routes } from "@/lib/routes";
import { buttonClasses } from "../ui/Button";
import { Chip } from "../ui/Chip";

// The skipped strip at the bottom of the board (PRD req. 28; task 6.7), as in the design:
// the total, a chip per reason with its count, and "Ver ignorados".

/** Reasons in the design's order. */
export const SKIP_REASON_ORDER: SkipReason[] = [
  "NEWSLETTER",
  "NOTIFICATION",
  "RECEIPT",
  "PROMOTION",
  "OTHER",
];

export function SkippedStrip({ byReason }: { byReason: Record<SkipReason, number> }) {
  const total = SKIP_REASON_ORDER.reduce((sum, reason) => sum + byReason[reason], 0);
  if (total === 0) return null;
  return (
    <section
      aria-labelledby="skipped-strip-heading"
      className="flex flex-wrap items-center justify-between gap-6 rounded-m bg-gray-300 p-6"
    >
      <div className="flex min-w-0 flex-col gap-2">
        <h2 id="skipped-strip-heading" className="font-display text-content-s">
          {skippedHeading(total)}
        </h2>
        <ul className="flex flex-wrap gap-2">
          {SKIP_REASON_ORDER.filter((reason) => byReason[reason] > 0).map((reason) => (
            <Chip as="li" key={reason}>
              {filterLabel(skipReasonPlural[reason], byReason[reason])}
            </Chip>
          ))}
        </ul>
      </div>
      <Link href={routes.skipped} className={buttonClasses()}>
        {actions.seeSkipped}
      </Link>
    </section>
  );
}
