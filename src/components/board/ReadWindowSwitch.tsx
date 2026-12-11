"use client";

// The board's "Ler e-mails dos últimos" (PRD 0002 req. 7; task 3.4). It changes what this
// page shows, through `?dias=`, never the saved default (D37). "Mudar o padrão" opens the
// setting. When it shows more days than the AI reads, a line says why older conversations
// may be missing (D38).

import Link from "next/link";
import { READ_WINDOW_DAYS, readWindowShortLabel, type ReadWindowDays } from "@/lib/read-window";
import { routes } from "@/lib/routes";
import { SegmentedControl } from "../ui/SegmentedControl";

export const readWindowCopy = {
  label: "Ler e-mails dos últimos",
  changeDefault: "Mudar o padrão",
  wider: (saved: ReadWindowDays) =>
    `A IA só lê ${saved === 1 ? "o último dia" : `os últimos ${saved} dias`}. Para ver mais, mude o padrão.`,
} as const;

export function ReadWindowSwitch({
  active,
  saved,
  onChange,
}: {
  active: ReadWindowDays;
  saved: ReadWindowDays;
  onChange: (days: ReadWindowDays) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <SegmentedControl
          label={readWindowCopy.label}
          size="s"
          options={READ_WINDOW_DAYS.map((value) => ({ value, label: readWindowShortLabel(value) }))}
          value={active}
          onChange={onChange}
        />
        <Link
          href={routes.settingsReadWindow}
          className="inline-flex min-h-11 items-center text-body-s font-bold"
        >
          {readWindowCopy.changeDefault}
        </Link>
      </div>
      {active > saved && <p className="text-body-xss">{readWindowCopy.wider(saved)}</p>}
    </div>
  );
}
