"use client";

import { useFormStatus } from "react-dom";
import { sendFunnelEvent } from "@/lib/funnel-client";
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
      // The funnel's first step (PRD 0006 req. 16). sendBeacon survives the trip to Google.
      onClick={() => sendFunnelEvent("GOOGLE_CLICK")}
      variant={variant}
      className={className}
    >
      {pending ? "Abrindo o Google…" : label}
    </GoogleSignInButton>
  );
}
