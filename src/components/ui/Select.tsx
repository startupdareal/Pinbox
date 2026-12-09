import type { SelectHTMLAttributes } from "react";
import { cx } from "@/lib/cx";
import { ChevronDownIcon } from "../icons";
import { Field, fieldControlClasses, type FieldBaseProps } from "./Field";

export type SelectOption = { value: string; label: string };

export type SelectProps = FieldBaseProps &
  Omit<SelectHTMLAttributes<HTMLSelectElement>, "id" | "className" | "children"> & {
    options: SelectOption[];
  };

/**
 * Labelled native <select>: keyboard, screen reader and mobile pickers work for free.
 * Only the arrow is custom.
 */
export function Select({
  label,
  hint,
  error,
  surface,
  id,
  className,
  options,
  ...selectProps
}: SelectProps) {
  return (
    <Field label={label} hint={hint} error={error} id={id} className={className}>
      {(a11y) => (
        <div className="relative">
          <select
            className={cx(fieldControlClasses(surface), "h-12 appearance-none pr-12")}
            {...selectProps}
            {...a11y}
          >
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <ChevronDownIcon className="pointer-events-none absolute top-3.5 right-4" />
        </div>
      )}
    </Field>
  );
}
