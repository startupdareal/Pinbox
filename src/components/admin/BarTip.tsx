"use client";

import { cx } from "@/lib/cx";
import { Tooltip } from "../ui/Tooltip";

/**
 * A bar or cell that tells its value on hover and on keyboard focus (PRD 0006 req. 23).
 * `className` styles the focusable box; `children` is what's inside it.
 */
export function BarTip({
  tip,
  className,
  style,
  children,
}: {
  tip: string;
  className?: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
}) {
  return (
    <Tooltip label={tip} className="w-full">
      {/* role="img": a labelled graphic, so screen readers read the tip as its name. */}
      <span
        role="img"
        tabIndex={0}
        aria-label={tip}
        className={cx("w-full", className)}
        style={style}
      >
        {children}
      </span>
    </Tooltip>
  );
}
