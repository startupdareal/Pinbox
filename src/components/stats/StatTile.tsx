import type { ReactNode } from "react";
import { cx } from "@/lib/cx";

/** A Stats tile (PRD 0002 req. 23, 37; PRD 0004 req. 16): label, big number, one line under it. */
export function StatTile({
  label,
  value,
  note,
  dark = false,
}: {
  label: string;
  value: string;
  note: ReactNode;
  /** The first tile: black with a lime number. */
  dark?: boolean;
}) {
  return (
    <div
      className={cx(
        "flex flex-col gap-1 rounded-m p-6",
        dark ? "surface-dark bg-black text-white" : "bg-gray-300",
      )}
    >
      <span className="text-body-s font-medium">{label}</span>
      <span className={cx("font-display text-heading-h3", dark && "text-primary")}>{value}</span>
      <span className="text-body-s">{note}</span>
    </div>
  );
}
