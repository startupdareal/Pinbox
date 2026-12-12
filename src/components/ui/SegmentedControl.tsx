"use client";

// A single choice among a few options, shown side by side (PRD 0002 req. 6–7). It is a
// radio group: Tab reaches the chosen option, the arrow keys move and choose, Home and End
// jump to the ends. The chosen option is black with white text; the others are #F3F3F3.

import { useId, useRef, type KeyboardEvent } from "react";
import { cx } from "@/lib/cx";

export type SegmentedOption<T extends string | number> = { value: T; label: string };

export function SegmentedControl<T extends string | number>({
  label,
  options,
  value,
  onChange,
  size = "m",
  hideLabel = false,
  hint,
  className,
}: {
  /** Names the group: "Ler e-mails dos últimos". */
  label: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** "s" is the board's compact version: smaller text, same 44 px height. */
  size?: "s" | "m";
  /** Keep the label for screen readers only. */
  hideLabel?: boolean;
  /** Help text below the options, read with the group. */
  hint?: string;
  className?: string;
}) {
  const labelId = useId();
  const hintId = useId();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const current = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );

  const choose = (index: number) => {
    const option = options[index];
    buttons.current[index]?.focus();
    if (option.value !== value) onChange(option.value);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = options.length - 1;
    const next = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowDown: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      ArrowUp: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    choose(next);
  };

  return (
    <div className={cx("flex flex-col gap-2", className)}>
      <span
        id={labelId}
        className={cx("text-body-s", hideLabel ? "sr-only" : size === "m" && "font-bold")}
      >
        {label}
      </span>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        aria-describedby={hint ? hintId : undefined}
        className="inline-flex w-fit max-w-full flex-wrap gap-1 rounded-m bg-gray-400 p-1"
      >
        {options.map((option, index) => {
          const checked = index === current;
          return (
            <button
              key={String(option.value)}
              ref={(element) => {
                buttons.current[index] = element;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={checked ? 0 : -1}
              onClick={() => choose(index)}
              onKeyDown={(event) => onKeyDown(event, index)}
              className={cx(
                "min-h-11 rounded-s px-4 whitespace-nowrap",
                size === "s" ? "text-button-s" : "text-button-m",
                checked ? "bg-black text-white" : "bg-gray-400 text-black hover:bg-gray-500",
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>
      {hint && (
        <p id={hintId} className="text-body-xss">
          {hint}
        </p>
      )}
    </div>
  );
}
