import type { ComponentProps } from "react";
import { cx } from "@/lib/cx";

/**
 * Google's standard full-color "G" (PRD req. 7). Don't recolor, crop or restyle it.
 * Before Google's OAuth verification, compare it with the file in Google's branding kit.
 */
export function GoogleGLogo({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

function ArrowIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

/**
 * Where a Google button sits, which decides its look:
 * - `login`: the current sign-in card (dark, 72 px, the "G" on a white tile, an arrow);
 * - `hero`: the landing page's hero (dark, 64 px, the "G" on a white tile);
 * - `light`: the landing page's final black band (white, 64 px, the "G" on a gray tile);
 * - `header`: the landing page's header (small and black, 44 px, no "G": D63).
 */
export type GoogleButtonVariant = "login" | "hero" | "light" | "header";

const variantClasses: Record<GoogleButtonVariant, string> = {
  login: cx(
    "h-18 w-full gap-4 bg-black pr-8 pl-4 text-subtitle-s font-bold text-white shadow-card-hover",
    "hover:bg-black/85",
    // The button sits on lime: a white ring is invisible there, so keep it black.
    "focus-visible:outline-black",
  ),
  hero: cx(
    "h-16 gap-4 bg-black pr-7 pl-3 text-body-l font-bold text-white shadow-card-hover",
    "hover:bg-black/85",
  ),
  light: cx("h-16 gap-4 bg-white pr-7 pl-3 text-body-l font-bold text-black", "hover:bg-gray-300"),
  header: cx("h-11 px-4 text-button-l text-white bg-black", "hover:bg-black/85"),
};

const tileClasses: Partial<Record<GoogleButtonVariant, string>> = {
  login: "size-11 bg-white",
  hero: "size-10 bg-white",
  light: "size-10 bg-gray-400",
};

/**
 * A submit button for the Google sign-in form. Kept in one component so it can be
 * adjusted in one place if Google's branding review asks for its standard button. Every
 * variant but `header` shows Google's full-color "G" (PRD 0001 req. 7).
 */
export function GoogleSignInButton({
  className,
  children = "Entrar com Google",
  variant = "login",
  ...props
}: Omit<ComponentProps<"button">, "type"> & { variant?: GoogleButtonVariant }) {
  const tile = tileClasses[variant];
  return (
    <button
      type="submit"
      className={cx(
        "flex items-center justify-center rounded-m transition-colors duration-200",
        "disabled:cursor-wait disabled:opacity-80",
        variantClasses[variant],
        className,
      )}
      {...props}
    >
      {tile && (
        <span className={cx("flex flex-none items-center justify-center rounded-s", tile)}>
          <GoogleGLogo size={variant === "login" ? 24 : 22} />
        </span>
      )}
      <span className="min-w-0">{children}</span>
      {variant === "login" && <ArrowIcon />}
    </button>
  );
}
