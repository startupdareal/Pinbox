import type { ComponentProps } from "react";
import { cx } from "@/lib/cx";

export type ButtonVariant = "primary" | "secondary" | "lime" | "cta";
export type ButtonSize = "m" | "s";

const variants: Record<ButtonVariant, string> = {
  /** Black. The main action in most places ("Salvar conexão", "Ver ignorados"). */
  primary: "bg-black text-white hover:bg-black/85",
  /** Gray-400 fill. Secondary actions ("Testar conexão"), inactive filters. */
  secondary: "bg-gray-400 text-black hover:bg-gray-500",
  /** Lime. Brand highlight; black text only. */
  lime: "bg-primary text-black hover:bg-primary/85",
  /** Purple. At most one per view: the step that moves the user forward. */
  cta: "bg-cta text-white hover:bg-cta/90",
};

const sizes: Record<ButtonSize, string> = {
  /** 48 px: the default. */
  m: "h-12 px-6",
  /** 40 px: filters and compact toolbars. The hit area stays above the 24 px minimum. */
  s: "h-10 px-4",
};

/** Button classes, for links that must look like buttons. */
export function buttonClasses({
  variant = "primary",
  size = "m",
}: { variant?: ButtonVariant; size?: ButtonSize } = {}): string {
  return cx(
    "inline-flex items-center justify-center gap-2 rounded-m text-button-m no-underline",
    "transition-colors duration-200",
    "disabled:cursor-not-allowed disabled:bg-gray-500 disabled:text-black",
    variants[variant],
    sizes[size],
  );
}

export type ButtonProps = ComponentProps<"button"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
};

export function Button({ variant, size, type = "button", className, ...props }: ButtonProps) {
  // type="button" by default, so a button inside a form never submits it by accident.
  return (
    <button type={type} className={cx(buttonClasses({ variant, size }), className)} {...props} />
  );
}
