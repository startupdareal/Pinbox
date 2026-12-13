import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { routes } from "@/lib/routes";
import { getCurrentUser } from "@/server/auth/session";
import { FunnelBeacon } from "@/components/auth/FunnelBeacon";
import { LandingHeroCta, LandingView } from "@/components/auth/LandingView";
import { cameFromDisconnect, DISCONNECTED_PARAM, loginProblem } from "@/lib/login-errors";
import { signInWithGoogle } from "./actions";

export const metadata: Metadata = {
  title: "Entrar com Google",
  description:
    "Recupere o controle da sua inbox. O Pinbox lê seu Gmail e mostra só o que precisa de você, em post-its de duas linhas.",
};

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
  const problem = loginProblem(params.error);
  return (
    <>
      {/* Back from Google without the Gmail permission (PRD 0006 req. 16, D132). */}
      {problem === "gmail-declined" && <FunnelBeacon event="CONSENT_DENIED" />}
      <LandingHeroCta
        action={signInWithGoogle}
        problem={problem}
        disconnected={cameFromDisconnect(params[DISCONNECTED_PARAM])}
      />
    </>
  );
}

// Outside the (app) group: no sidebar before sign-in. The landing page is a static shell;
// only the hero's sign-in form waits for the URL (Cache Components), showing the plain
// form meanwhile.
export default function LoginPage({ searchParams }: PageProps<"/entrar">) {
  return (
    <LandingView
      action={signInWithGoogle}
      cta={
        <Suspense fallback={<LandingHeroCta action={signInWithGoogle} problem={null} />}>
          <CtaFromUrl searchParams={searchParams} />
        </Suspense>
      }
    />
  );
}
