import type { ComponentProps, ReactNode } from "react";
import { cx } from "@/lib/cx";

export type IconButtonVariant = "white" | "gray" | "lime" | "ghost";

const variants: Record<IconButtonVariant, string> = {
  /** On gray surfaces, e.g. the sidebar gear. */
  white: "bg-white hover:bg-gray-400",
  /** On white surfaces, beside a secondary button, e.g. a custom board's "⋯". */
  gray: "bg-gray-400 hover:bg-gray-500",
  /** The "+ Criar quadro personalizado" button. */
  lime: "bg-primary hover:bg-primary/85",
  /** No fill until hovered, e.g. the "⋯" on a note. */
  ghost: "bg-transparent hover:bg-black/10",
};

/** 44 × 44 px square: the minimum touch target (PRD §6). */
export function iconButtonClasses(variant: IconButtonVariant = "white"): string {
  return cx(
    "inline-flex size-11 flex-none items-center justify-center rounded-m text-black",
    "transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-50",
    variants[variant],
  );
}

// ComponentProps<"button"> includes `ref` (a plain prop in React 19).
export type IconButtonProps = Omit<ComponentProps<"button">, "aria-label" | "children"> & {
  /** Required: the accessible name, also shown as a tooltip. Icon-only buttons need one. */
  label: string;
  /** The icon. It is hidden from screen readers; `label` speaks for it. */
  icon: ReactNode;
  variant?: IconButtonVariant;
};

export function IconButton({
  label,
  icon,
  variant,
  type = "button",
  className,
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cx(iconButtonClasses(variant), className)}
      {...props}
    >
      {icon}
    </button>
  );
}
