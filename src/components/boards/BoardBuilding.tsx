"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { routes } from "@/lib/routes";
import { BUSY_POLL_MS } from "@/lib/sync-status";
import { Button, buttonClasses } from "../ui/Button";

export const buildingCopy = {
  title: "Montando seu quadro…",
  text: "O Pinbox está lendo as notas das suas conversas dos últimos 30 dias e fixando aqui as ligadas ao seu objetivo. Isso pode levar alguns minutos; você pode sair desta página.",
  failedTitle: "Não foi possível montar o quadro",
  failedText:
    "O Pinbox precisa de uma conexão com IA funcionando para montar quadros. Confira a conexão nas Configurações.",
  settings: "Ir para Configurações",
  retry: "Tentar de novo",
  retryFailed: "Não foi possível tentar de novo agora.",
  goal: "Objetivo:",
} as const;

/**
 * A custom board while the build job runs (task 9.2), or when it couldn't run. While
 * building, the page is fetched again every 5 s, as the board does during sync (D18).
 */
export function BoardBuilding({
  boardId,
  goal,
  failed,
  onRetry,
}: {
  boardId: string;
  goal: string;
  failed: boolean;
  /** "Tentar de novo" (9.5): build again, e.g. after reconnecting the AI. */
  onRetry?: (boardId: string) => Promise<{ ok: boolean }>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [retryError, setRetryError] = useState(false);
  useEffect(() => {
    if (failed) return;
    const timer = setInterval(() => router.refresh(), BUSY_POLL_MS);
    return () => clearInterval(timer);
  }, [failed, router]);

  return (
    <section
      aria-busy={!failed}
      className="mx-auto mt-10 flex w-full max-w-[800px] flex-col gap-4 rounded-m bg-tertiary p-6 sm:p-12"
    >
      <div className="flex items-center gap-4">
        {!failed && (
          <span
            aria-hidden="true"
            className="size-6 flex-none animate-spin rounded-full border-[3px] border-black border-t-transparent motion-reduce:animate-none"
          />
        )}
        <h1 className="text-heading-h4">
          {failed ? buildingCopy.failedTitle : buildingCopy.title}
        </h1>
      </div>
      <p role="status" className="text-body-l">
        {failed ? buildingCopy.failedText : buildingCopy.text}
      </p>
      <p className="text-body-m">
        <strong>{buildingCopy.goal}</strong> {goal}
      </p>
      {failed && (
        <div className="flex flex-wrap items-center gap-4">
          {onRetry && (
            <Button
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  setRetryError(false);
                  try {
                    if ((await onRetry(boardId)).ok) router.refresh();
                    else setRetryError(true);
                  } catch {
                    setRetryError(true);
                  }
                })
              }
            >
              {buildingCopy.retry}
            </Button>
          )}
          <Link href={routes.settingsLlm} className={buttonClasses({ variant: "secondary" })}>
            {buildingCopy.settings}
          </Link>
        </div>
      )}
      {retryError && (
        <p role="alert" className="text-body-s font-bold">
          {buildingCopy.retryFailed}
        </p>
      )}
    </section>
  );
}
