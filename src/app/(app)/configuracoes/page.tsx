import type { Metadata } from "next";
import { Suspense } from "react";
import { LlmConnectionSection } from "@/components/settings/LlmConnectionSection";
import { requireUser } from "@/server/auth/session";
import { getConnectionView } from "@/server/llm/connection";
import { saveLlmConnection, testLlmConnection } from "./actions";

export const metadata: Metadata = { title: "Configurações" };

/** Loads the saved connection (request-time data, behind Suspense). */
async function LlmSection() {
  const user = await requireUser();
  const view = await getConnectionView(user.id);
  return (
    <LlmConnectionSection
      saved={
        view && {
          provider: view.provider,
          model: view.model,
          baseUrl: view.baseUrl,
          deployment: view.deployment,
          apiKeyLast4: view.apiKeyLast4,
          status: view.status,
          lastErrorMessage: view.lastErrorMessage,
        }
      }
      testAction={testLlmConnection}
      saveAction={saveLlmConnection}
    />
  );
}

// The other Settings sections (account, what becomes a note, sync, language) arrive in 10.1.
export default function SettingsPage() {
  return (
    <div className="flex w-full max-w-[880px] flex-col gap-10">
      <header className="flex flex-col gap-2">
        <h1 className="text-heading-h4">Configurações</h1>
        <p className="text-body-m">
          Escolha o que vira post-it e com que frequência o seu quadro é atualizado.
        </p>
      </header>
      <Suspense fallback={<p className="text-body-s">Carregando a conexão com IA…</p>}>
        <LlmSection />
      </Suspense>
    </div>
  );
}
