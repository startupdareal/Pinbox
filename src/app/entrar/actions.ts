"use server";

import { routes } from "@/lib/routes";
import { signIn } from "@/server/auth/config";

/** Starts Google sign-in. Auth.js redirects to Google, then back to the board. */
export async function signInWithGoogle(): Promise<void> {
  await signIn("google", { redirectTo: routes.board });
}
