"use client";

// "Conta" (PRD req. 51; task 10.2): the connected Gmail address, how it's connected, and
// "Desconectar Gmail" behind a confirmation.

import { useState, useTransition } from "react";
import { isRedirect } from "@/lib/redirect";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { SettingsSection } from "./SettingsSection";

export type DisconnectAction = () => Promise<{ ok: boolean } | void>;

export const accountCopy = {
  title: "Conta",
  connected: "Conectado com Google · somente leitura",
  needsReconnect: "O Google pediu para você entrar de novo · somente leitura",
  disconnect: "Desconectar Gmail",
  confirmTitle: "Desconectar o Gmail?",
  confirmText:
    "O Pinbox para de ler a sua caixa, devolve o acesso ao Google e apaga agora os post-its, resumos, contatos e quadros feitos a partir dos seus e-mails. Suas configurações ficam guardadas, e nada muda no seu Gmail.",
  confirm: "Desconectar e apagar",
  working: "Desconectando…",
  cancel: "Cancelar",
  failed: "Não foi possível desconectar. Tente de novo.",
} as const;

/** "voce@…" → "VO", as in the design's avatar. */
export function initialsFor(email: string): string {
  const letters = email.split("@")[0].replace(/[^\p{L}\p{N}]/gu, "");
  return (letters.slice(0, 2) || "?").toUpperCase();
}

export function AccountSection({
  email,
  status,
  disconnectAction,
}: {
  email: string;
  status: "ACTIVE" | "NEEDS_RECONNECT" | "DISCONNECTED";
  disconnectAction: DisconnectAction;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function disconnect() {
    setError(null);
    startTransition(async () => {
      try {
        const result = await disconnectAction();
        // Success redirects to the login page; reaching here means it didn't.
        if (!result || !result.ok) setError(accountCopy.failed);
      } catch (thrown) {
        if (isRedirect(thrown)) throw thrown;
        setError(accountCopy.failed);
      }
    });
  }

  return (
    <SettingsSection title={accountCopy.title}>
      <div className="flex flex-wrap items-center justify-between gap-6 rounded-m bg-gray-300 p-6">
        <div className="flex min-w-0 items-center gap-4">
          <span
            aria-hidden="true"
            className="flex size-12 flex-none items-center justify-center rounded-full bg-primary text-body-m font-bold"
          >
            {initialsFor(email)}
          </span>
          <div className="flex min-w-0 flex-col">
            <span className="text-body-m font-bold break-all">{email}</span>
            <span className="text-body-s">
              {status === "NEEDS_RECONNECT" ? accountCopy.needsReconnect : accountCopy.connected} (
              <code className="text-body-s">gmail.readonly</code>)
            </span>
          </div>
        </div>
        <Button onClick={() => setOpen(true)} className="h-12">
          {accountCopy.disconnect}
        </Button>
      </div>

      <Dialog
        open={open}
        onClose={() => {
          if (!pending) setOpen(false);
        }}
        title={accountCopy.confirmTitle}
        description={accountCopy.confirmText}
        footer={
          <>
            <Button variant="secondary" disabled={pending} onClick={() => setOpen(false)}>
              {accountCopy.cancel}
            </Button>
            <Button disabled={pending} onClick={disconnect}>
              {pending ? accountCopy.working : accountCopy.confirm}
            </Button>
          </>
        }
      >
        {error && (
          <p role="alert" className="text-body-s font-bold">
            {error}
          </p>
        )}
      </Dialog>
    </SettingsSection>
  );
}
