"use client";

import { useFormStatus } from "react-dom";
import { GoogleSignInButton, type GoogleButtonVariant } from "./GoogleSignInButton";

/** The sign-in button, disabled with "Abrindo o Google…" while the form submits. */
export function PendingGoogleButton({
  label = "Entrar com Google",
  variant,
  className,
}: {
  label?: string;
  variant?: GoogleButtonVariant;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <GoogleSignInButton
      disabled={pending}
      aria-busy={pending}
      variant={variant}
      className={className}
    >
      {pending ? "Abrindo o Google…" : label}
    </GoogleSignInButton>
  );
}
