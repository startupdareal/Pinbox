"use client";

import { useFormStatus } from "react-dom";
import { GoogleSignInButton } from "./GoogleSignInButton";

/** The sign-in button, disabled with "Abrindo o Google…" while the form submits. */
export function PendingGoogleButton({ label = "Entrar com Google" }: { label?: string }) {
  const { pending } = useFormStatus();
  return (
    <GoogleSignInButton disabled={pending} aria-busy={pending}>
      {pending ? "Abrindo o Google…" : label}
    </GoogleSignInButton>
  );
}
