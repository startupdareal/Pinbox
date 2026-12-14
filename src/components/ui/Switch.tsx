"use client";

import { cx } from "@/lib/cx";

type Naming =
  /** id of the visible text that names the switch (preferred). */
  | { labelledBy: string; label?: never }
  /** Accessible name when there is no visible label. */
  | { label: string; labelledBy?: never };

export type SwitchProps = Naming & {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  /**
   * Shown but not changeable (PRD 0010 req. 6, SUPPORT staff): `aria-disabled`, gray, and
   * still in the tab order so the reason next to it can be found.
   */
  readOnly?: boolean;
  /** id of extra help text, e.g. the row's description. */
  describedBy?: string;
  className?: string;
};

/**
 * On/off toggle: <button role="switch" aria-checked> (PRD §6). A native button, so
 * Space and Enter toggle it. Track 56 × 32 px (lime on, gray-700 off) in a 44 px tall
 * button, so the touch target meets the PRD's 44 px.
 */
export function Switch({
  checked,
  onCheckedChange,
  disabled,
  readOnly,
  labelledBy,
  label,
  describedBy,
  className,
}: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      aria-label={label}
      aria-describedby={describedBy}
      disabled={disabled}
      aria-disabled={readOnly || undefined}
      onClick={() => {
        if (!readOnly) onCheckedChange(!checked);
      }}
      // 44 px tall hit area (PRD §6 touch targets); the visible track is the 32 px span.
      className={cx(
        "group inline-flex h-11 w-14 flex-none items-center rounded-full",
        "disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cx(
          "inline-flex h-8 w-14 items-center rounded-full p-1 transition-colors duration-200",
          readOnly ? "bg-gray-500" : checked ? "bg-primary" : "bg-gray-700",
        )}
      >
        <span
          className={cx(
            "size-6 rounded-full bg-black transition-transform duration-200",
            checked ? "translate-x-6" : "translate-x-0",
          )}
        />
      </span>
    </button>
  );
}
