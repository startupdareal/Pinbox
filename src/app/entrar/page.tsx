import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { routes } from "@/lib/routes";
import { getCurrentUser } from "@/server/auth/session";
import { LoginCta } from "@/components/auth/LoginCta";
import { LoginView } from "@/components/auth/LoginView";
import { cameFromDisconnect, DISCONNECTED_PARAM, loginProblem } from "@/lib/login-errors";
import { signInWithGoogle } from "./actions";

export const metadata: Metadata = { title: "Entrar com Google" };

/**
 * Sends signed-in users to their board, then reads ?error=… from the URL. Only known
 * codes become fixed copy (src/lib/login-errors.ts). The session is validated against
 * the database, not just the cookie, so a stale cookie can't cause a redirect loop.
 */
async function CtaFromUrl({
  searchParams,
}: {
  searchParams: PageProps<"/entrar">["searchParams"];
}) {
  if (await getCurrentUser()) redirect(routes.board);
  const params = await searchParams;
  return (
    <LoginCta
      action={signInWithGoogle}
      problem={loginProblem(params.error)}
      disconnected={cameFromDisconnect(params[DISCONNECTED_PARAM])}
    />
  );
}

// Outside the (app) group: no sidebar before sign-in. The page is a static shell; only
// the sign-in card waits for the URL (Cache Components), showing the plain form meanwhile.
export default function LoginPage({ searchParams }: PageProps<"/entrar">) {
  return (
    <LoginView
      action={signInWithGoogle}
      cta={
        <Suspense fallback={<LoginCta action={signInWithGoogle} problem={null} />}>
          <CtaFromUrl searchParams={searchParams} />
        </Suspense>
      }
    />
  );
}
