"use client";

import { useId, useState, type ReactElement } from "react";
import { cloneElement } from "react";
import { cx } from "@/lib/cx";

export type TooltipProps = {
  /** The text shown: short, e.g. "Resolvido". */
  label: string;
  /**
   * The control it describes: one element that takes focus. It gets aria-describedby, so
   * give it its own accessible name too (an icon button's aria-label).
   */
  children: ReactElement<{ "aria-describedby"?: string }>;
  className?: string;
  /** Above the control (default), or below it where there's no room above. */
  side?: "top" | "bottom";
};

/**
 * A small black label above a control, on hover and on keyboard focus (PRD 0002 req. 11).
 * It stays while the pointer is over it, and Esc hides it (WCAG 1.4.13).
 */
export function Tooltip({ label, children, className, side = "top" }: TooltipProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <span
      className={cx("relative inline-flex", className)}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          // Esc closes the tooltip only, not a dialog around it.
          event.stopPropagation();
          setOpen(false);
        }
      }}
    >
      {cloneElement(children, { "aria-describedby": id })}
      <span
        id={id}
        role="tooltip"
        className={cx(
          "absolute left-1/2 z-20 -translate-x-1/2 rounded-s bg-black px-2 py-1",
          side === "top" ? "bottom-full mb-2" : "top-full mt-2",
          "text-[12px] leading-4 font-medium whitespace-nowrap text-white",
          open ? "block" : "hidden",
        )}
      >
        {label}
      </span>
    </span>
  );
}
