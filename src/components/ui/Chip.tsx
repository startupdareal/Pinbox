import type { HTMLAttributes } from "react";
import { cx } from "@/lib/cx";

export type ChipProps = HTMLAttributes<HTMLElement> & {
  /** Render as a list item, e.g. inside the skipped strip's <ul>. Default: span. */
  as?: "span" | "li";
};

/** Outlined pill with a count, e.g. "Newsletters · 58". Static; not a control. */
export function Chip({ as: Tag = "span", className, ...props }: ChipProps) {
  return (
    <Tag
      className={cx(
        "inline-flex items-center rounded-full border border-gray-700 bg-white px-3 py-1 text-body-s",
        className,
      )}
      {...props}
    />
  );
}
