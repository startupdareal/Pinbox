import { useId, type ReactNode } from "react";
import { cx } from "@/lib/cx";

/** Field fill. Use "white" on gray cards and "gray" on white pages, as in the design. */
export type FieldSurface = "gray" | "white";

export function fieldControlClasses(surface: FieldSurface = "gray"): string {
  return cx(
    "w-full rounded-m border-0 px-4 text-body-s text-black placeholder:text-black/60",
    // A visible outline on an invalid field, on top of the text message.
    "aria-invalid:outline-2 aria-invalid:outline-error",
    "disabled:cursor-not-allowed disabled:bg-gray-500",
    surface === "gray" ? "bg-gray-400" : "bg-white",
  );
}

export type FieldBaseProps = {
  label: ReactNode;
  /** Help text under the control, linked with aria-describedby. */
  hint?: ReactNode;
  /** Error text. Marks the control aria-invalid and is announced with it. */
  error?: ReactNode;
  surface?: FieldSurface;
  /** Overrides the generated id. */
  id?: string;
  className?: string;
};

type ControlA11y = {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
};

/**
 * Label, control, hint and error, wired together. The `children` render prop receives
 * the id and ARIA attributes to spread on the control.
 */
export function Field({
  label,
  hint,
  error,
  id: idProp,
  className,
  extra,
  children,
}: Omit<FieldBaseProps, "surface"> & {
  /** Rendered next to the hint, e.g. a character counter. */
  extra?: ReactNode;
  children: (a11y: ControlA11y) => ReactNode;
}) {
  const generated = useId();
  const id = idProp ?? generated;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={cx("flex flex-col gap-2", className)}>
      <label htmlFor={id} className="text-body-s font-bold">
        {label}
      </label>
      {children({
        id,
        "aria-describedby": describedBy,
        ...(error ? { "aria-invalid": true as const } : {}),
      })}
      {error && (
        <p id={errorId} className="text-body-xss font-bold">
          {error}
        </p>
      )}
      {(hint || extra) && (
        <div className="flex items-start justify-between gap-4 text-body-xss">
          {hint && <p id={hintId}>{hint}</p>}
          {extra}
        </div>
      )}
    </div>
  );
}
