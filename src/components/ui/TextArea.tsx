"use client";

import { useState, type TextareaHTMLAttributes } from "react";
import { cx } from "@/lib/cx";
import { Field, fieldControlClasses, type FieldBaseProps } from "./Field";

export type TextAreaProps = FieldBaseProps &
  Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id" | "className"> & {
    /** Shows "120/500" under the box. Needs maxLength. */
    showCount?: boolean;
  };

/** Labelled multi-line input, e.g. the custom board goal (10–500 characters). */
export function TextArea({
  label,
  hint,
  error,
  surface,
  id,
  className,
  showCount,
  rows = 4,
  ...textareaProps
}: TextAreaProps) {
  const { value, defaultValue, onChange, maxLength } = textareaProps;
  // Counts the controlled value when there is one, otherwise what the user typed.
  const [typed, setTyped] = useState(String(defaultValue ?? "").length);
  const length = value !== undefined ? String(value).length : typed;

  const counter =
    showCount && maxLength !== undefined ? (
      // Not announced on every keystroke; the limit itself is in the hint or maxLength.
      <span aria-hidden="true" className="ml-auto tabular-nums">
        {length}/{maxLength}
      </span>
    ) : undefined;

  return (
    <Field label={label} hint={hint} error={error} id={id} className={className} extra={counter}>
      {(a11y) => (
        <textarea
          rows={rows}
          className={cx(fieldControlClasses(surface), "resize-y py-3")}
          {...textareaProps}
          onChange={(event) => {
            setTyped(event.target.value.length);
            onChange?.(event);
          }}
          {...a11y}
        />
      )}
    </Field>
  );
}
