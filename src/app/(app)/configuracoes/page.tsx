import type { Metadata } from "next";
import { Suspense } from "react";
import { AccountSection } from "@/components/settings/AccountSection";
import { AppearanceSection } from "@/components/settings/AppearanceSection";
import { LanguageRegionSection } from "@/components/settings/LanguageRegionSection";
import { LlmConnectionSection } from "@/components/settings/LlmConnectionSection";
import { NoteKindsSection } from "@/components/settings/NoteKindsSection";
import { ScheduleSection } from "@/components/settings/ScheduleSection";
import { requireUser } from "@/server/auth/session";
import { getConnectionView } from "@/server/llm/connection";
import { getAccountView } from "@/server/queries/account";
import { getSettingsView } from "@/server/queries/settings";
import { knownTimeZones, timeZoneOptions } from "@/lib/time-zones";
import {
  disconnectGmailAccount,
  saveLlmConnection,
  saveSettings,
  testLlmConnection,
} from "./actions";

export const metadata: Metadata = { title: "Configurações" };

/** "Conta": the connected Gmail address (request-time data, behind Suspense). */
async function AccountCard() {
  const user = await requireUser();
  const account = await getAccountView(user.id);
  if (!account) return null;
  return (
    <AccountSection
      email={account.email}
      status={account.status}
      disconnectAction={disconnectGmailAccount}
    />
  );
}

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

/** The autosaved groups after the connection card (request-time data, behind Suspense). */
async function AutosavedSections() {
  const user = await requireUser();
  const settings = await getSettingsView(user.id);
  return (
    <>
      <NoteKindsSection
        values={{
          showNeedsReply: settings.showNeedsReply,
          showNeedsAction: settings.showNeedsAction,
          showDeadlines: settings.showDeadlines,
          showGoodToKnow: settings.showGoodToKnow,
          showNewsletters: settings.showNewsletters,
        }}
        awaiting={{
          showAwaitingReply: settings.showAwaitingReply,
          followUpAfterBusinessDays: settings.followUpAfterBusinessDays,
        }}
        saveAction={saveSettings}
      />
      <ScheduleSection
        readWindowDays={settings.readWindowDays}
        syncFrequency={settings.syncFrequency}
        dailySummaryTime={settings.dailySummaryTime}
        saveAction={saveSettings}
      />
      <LanguageRegionSection
        aiLanguage={settings.aiLanguage}
        timeZone={settings.timeZone}
        timeZoneOptions={timeZoneOptions(knownTimeZones(), settings.timeZone)}
        saveAction={saveSettings}
      />
      <AppearanceSection tiltNotes={settings.tiltNotes} saveAction={saveSettings} />
    </>
  );
}

// Section order follows the design: Conta (10.2), Conexão com IA, O que vira post-it (10.3),
// Atualização e resumo (10.4), Idioma e região (10.5), Aparência (D14).
export default function SettingsPage() {
  return (
    <div className="flex w-full max-w-[880px] flex-col gap-10">
      <header className="flex flex-col gap-2">
        <h1 className="text-heading-h4">Configurações</h1>
        <p className="text-body-m">
          Escolha o que vira post-it e com que frequência o seu quadro é atualizado.
        </p>
      </header>
      <Suspense fallback={<p className="text-body-s">Carregando a conta…</p>}>
        <AccountCard />
      </Suspense>
      <Suspense fallback={<p className="text-body-s">Carregando a conexão com IA…</p>}>
        <LlmSection />
      </Suspense>
      <Suspense fallback={<p className="text-body-s">Carregando as configurações…</p>}>
        <AutosavedSections />
      </Suspense>
    </div>
  );
}
