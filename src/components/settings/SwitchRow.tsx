"use client";

import { useId, type ReactNode } from "react";
import { Switch } from "../ui/Switch";

/** A label, its description and a switch, as in the design's "O que vira post-it" list. */
export function SwitchRow({
  label,
  description,
  checked,
  onCheckedChange,
  swatch,
}: {
  label: string;
  description: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** Optional colour square before the label (note categories). */
  swatch?: ReactNode;
}) {
  const labelId = useId();
  const descriptionId = useId();
  return (
    <li className="flex items-center gap-4 border-b border-gray-600 py-4 last:border-b-0">
      {swatch}
      <div className="flex min-w-0 grow flex-col">
        <span id={labelId} className="text-body-m font-bold">
          {label}
        </span>
        <span id={descriptionId} className="text-body-s">
          {description}
        </span>
      </div>
      <Switch
        labelledBy={labelId}
        describedBy={descriptionId}
        checked={checked}
        onCheckedChange={onCheckedChange}
      />
    </li>
  );
}
