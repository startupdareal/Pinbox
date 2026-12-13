import { adminCopy } from "@/lib/admin-copy";
import { formatCount } from "@/lib/admin-format";
import { cx } from "@/lib/cx";

/** The share of the cap where the bar turns orange (req. 20: 80 of 100). */
export const CAP_WARNING = 0.8;

/**
 * Google's lifetime user cap while the app is unverified (req. 20, D131). Hidden when
 * GOOGLE_USER_CAP is 0, after verification.
 */
export function CapMeter({ grants, cap }: { grants: number; cap: number }) {
  if (cap <= 0) return null;
  const n = formatCount(grants);
  const max = formatCount(cap);
  const share = Math.min(1, grants / cap);
  return (
    <div className="flex flex-col gap-2 rounded-m bg-gray-300 p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <span className="text-body-s font-medium">{adminCopy.capLabel}</span>
        <span className="text-body-s">
          <strong className="font-display text-[28px]">{adminCopy.capValue(n, max)}</strong> ·{" "}
          {adminCopy.capUntil}
        </span>
      </div>
      <span
        role="meter"
        aria-label={adminCopy.capAria(n, max)}
        aria-valuemin={0}
        aria-valuemax={cap}
        aria-valuenow={Math.min(grants, cap)}
        className="block h-4 overflow-hidden rounded-[8px] bg-gray-500"
      >
        <span
          className={cx(
            "block h-full rounded-[8px]",
            grants / cap >= CAP_WARNING ? "bg-secondary" : "bg-black",
          )}
          style={{ width: `${(share * 100).toFixed(1)}%` }}
        />
      </span>
      <span className="text-body-s">{adminCopy.capRule}</span>
    </div>
  );
}
