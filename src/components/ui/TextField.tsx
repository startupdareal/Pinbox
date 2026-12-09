import type { InputHTMLAttributes } from "react";
import { cx } from "@/lib/cx";
import { Field, fieldControlClasses, type FieldBaseProps } from "./Field";

export type TextFieldProps = FieldBaseProps &
  Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "className">;

/** Labelled 48 px text input. Use type="password" for API keys, type="url" for addresses. */
export function TextField({
  label,
  hint,
  error,
  surface,
  id,
  className,
  type = "text",
  ...inputProps
}: TextFieldProps) {
  return (
    <Field label={label} hint={hint} error={error} id={id} className={className}>
      {(a11y) => (
        <input
          type={type}
          className={cx(fieldControlClasses(surface), "h-12")}
          {...inputProps}
          {...a11y}
        />
      )}
    </Field>
  );
}
