"use client";

// "Conexão com IA (LLM)" section of Settings (PRD §4.9, req. 56–61; task 3.7).
// Copy and layout follow the design's Settings screen.

import {
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type FormEvent,
} from "react";
import type { LlmConnectionStatus, LlmProvider } from "@/generated/prisma/enums";
import {
  llmFeatures,
  llmFeatureState,
  llmLocalWaitHint,
  llmProviderLabel,
  llmStatusLabel,
} from "@/lib/copy";
import type { ConnectionField, ConnectionResult } from "@/server/llm/connection";
import { Button } from "../ui/Button";
import { Select } from "../ui/Select";
import { Tag, type TagTone } from "../ui/Tag";
import { TextField } from "../ui/TextField";
import { LLM_SECTION_ID } from "@/lib/routes";

/** The saved connection, as the server sends it. Never the key. */
export type SavedConnection = {
  provider: LlmProvider;
  model: string | null;
  baseUrl: string | null;
  deployment: string | null;
  apiKeyLast4: string | null;
  status: LlmConnectionStatus;
  lastErrorMessage: string | null;
};

export type ConnectionAction = (formData: FormData) => Promise<ConnectionResult>;

type ProviderForm = {
  modelHint?: string;
  /** Azure: the deployment replaces the model field. */
  deployment?: boolean;
  urlHint?: string;
  keyHint: string;
  keyOptional?: boolean;
};

/** Which fields each provider shows, with the design's placeholders. */
export const providerForms: Record<LlmProvider, ProviderForm> = {
  ANTHROPIC: { modelHint: "Ex.: claude-opus-5-5", keyHint: "sk-ant-…" },
  OPENAI: { modelHint: "Nome do modelo", keyHint: "sk-…" },
  GEMINI: { modelHint: "Nome do modelo", keyHint: "Chave do Google AI Studio" },
  AZURE_OPENAI: {
    deployment: true,
    urlHint: "https://seu-recurso.openai.azure.com",
    keyHint: "Chave do recurso no Azure",
  },
  OLLAMA: {
    modelHint: "Nome do modelo instalado",
    urlHint: "http://localhost:11434",
    keyHint: "Não precisa de chave",
    keyOptional: true,
  },
  OPENAI_COMPATIBLE: {
    modelHint: "Nome do modelo",
    urlHint: "https://sua-api.exemplo.com/v1",
    keyHint: "Chave do seu servidor",
    keyOptional: true,
  },
};

const providerOrder: LlmProvider[] = [
  "ANTHROPIC",
  "OPENAI",
  "GEMINI",
  "AZURE_OPENAI",
  "OLLAMA",
  "OPENAI_COMPATIBLE",
];

const statusTone: Record<LlmConnectionStatus | "testing", TagTone> = {
  NOT_CONFIGURED: "black",
  testing: "cream",
  CONNECTED: "lime",
  ERROR: "error", // D8: red fill, black text
};

type Message = { tone: "ok" | "error"; text: string };

/** "Local (Ollama) · qwen3.8": the connection that stays in use after a failed save. */
export function savedConnectionLabel(saved: SavedConnection): string {
  const name = saved.provider === "AZURE_OPENAI" ? saved.deployment : saved.model;
  return name ? `${llmProviderLabel[saved.provider]} · ${name}` : llmProviderLabel[saved.provider];
}

function messageFor(
  result: ConnectionResult,
  action: "test" | "save",
  saved: SavedConnection | null,
): Message {
  if (result.ok) {
    return {
      tone: "ok",
      text:
        action === "save"
          ? "Conexão salva: o modelo respondeu e os recursos de IA estão ativos."
          : "Tudo certo: o modelo respondeu. Salve para ativar os recursos de IA.",
    };
  }
  if ("fieldErrors" in result) return { tone: "error", text: "Confira os campos destacados." };
  return {
    tone: "error",
    text:
      action !== "save"
        ? result.message
        : saved
          ? // Without this the "Conectado" tag and the edited fields read as if it saved.
            `${result.message} A conexão não foi salva: continua valendo a anterior (${savedConnectionLabel(saved)}).`
          : `${result.message} A conexão não foi salva.`,
  };
}

const noSubscribe = () => () => {};

/** False in the server HTML and until hydration, true once React handles events. */
function useHydrated(): boolean {
  return useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
}

/**
 * Keeps password managers out of the connection fields. The API key is a password field,
 * so Chrome treated the form as a login: it saved the model as a "username" with the key
 * and later filled them into "Endereço do servidor" and "Chave de API", where a save would
 * send them. Chrome ignores autocomplete="off" on password fields but not "new-password";
 * the data attributes are the opt-outs of 1Password, LastPass and Bitwarden.
 */
const noAutofill = {
  autoComplete: "off",
  "data-1p-ignore": "true",
  "data-lpignore": "true",
  "data-bwignore": "true",
} as const;

export function LlmConnectionSection({
  saved,
  testAction,
  saveAction,
}: {
  saved: SavedConnection | null;
  testAction: ConnectionAction;
  saveAction: ConnectionAction;
}) {
  const headingId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  // Before hydration a click would submit the form natively, so the buttons wait for it.
  const hydrated = useHydrated();
  const [provider, setProvider] = useState<LlmProvider>(saved?.provider ?? "ANTHROPIC");
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<Message | null>(
    saved?.status === "ERROR" && saved.lastErrorMessage
      ? { tone: "error", text: saved.lastErrorMessage }
      : null,
  );
  const [errors, setErrors] = useState<Partial<Record<ConnectionField, string>>>({});

  const form = providerForms[provider];
  const sameProvider = saved?.provider === provider;
  // Same set as LOCAL_PROVIDERS on the server: slow first answers, longer time limits.
  const localModel = provider === "OLLAMA" || provider === "OPENAI_COMPATIBLE";
  const status: LlmConnectionStatus | "testing" = pending
    ? "testing"
    : (saved?.status ?? "NOT_CONFIGURED");
  const connected = saved?.status === "CONNECTED";
  const storedKeyHint =
    sameProvider && saved?.apiKeyLast4
      ? `••••••••${saved.apiKeyLast4} (deixe em branco para manter)`
      : form.keyHint;

  function run(action: "test" | "save") {
    const element = formRef.current;
    if (!element) return;
    const data = new FormData(element);
    setMessage(null);
    setErrors({});
    startTransition(async () => {
      const result = await (action === "save" ? saveAction : testAction)(data);
      setErrors(!result.ok && "fieldErrors" in result ? result.fieldErrors : {});
      setMessage(messageFor(result, action, saved));
      // A saved key never comes back to the browser: clear the field after saving.
      if (result.ok && action === "save") {
        const key = element.elements.namedItem("apiKey");
        if (key instanceof HTMLInputElement) key.value = "";
      }
    });
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    run("save");
  }

  return (
    <section
      id={LLM_SECTION_ID}
      aria-labelledby={headingId}
      className="flex scroll-mt-10 flex-col gap-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-1">
          <h2 id={headingId} className="text-content-l">
            Conexão com IA (LLM)
          </h2>
          <p className="text-body-s">
            O Pinbox usa um modelo de linguagem para ler os e-mails, decidir o que é importante,
            escrever os resumos e montar os quadros personalizados. Conecte o provedor que você quer
            usar.
          </p>
        </div>
        <Tag role="status" tone={statusTone[status]} className="flex-none">
          {llmStatusLabel[status]}
        </Tag>
      </div>

      <div className="flex flex-col gap-6 rounded-m bg-gray-300 p-6">
        <form
          ref={formRef}
          onSubmit={onSubmit}
          // Never GET: a native submit would put the API key in the URL and the history.
          method="post"
          autoComplete="off"
          noValidate
          className="flex flex-col gap-6"
        >
          <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-6">
            <Select
              label="Provedor"
              name="provider"
              surface="white"
              value={provider}
              onChange={(event) => {
                setProvider(event.target.value as LlmProvider);
                setMessage(null);
                setErrors({});
              }}
              options={providerOrder.map((value) => ({ value, label: llmProviderLabel[value] }))}
              error={errors.provider}
            />
            {form.deployment ? (
              <TextField
                key={`${provider}-deployment`}
                label="Implantação (deployment)"
                name="deployment"
                surface="white"
                placeholder="Nome da implantação"
                defaultValue={sameProvider ? (saved?.deployment ?? "") : ""}
                {...noAutofill}
                error={errors.deployment}
              />
            ) : (
              <TextField
                key={`${provider}-model`}
                label="Modelo"
                name="model"
                surface="white"
                placeholder={form.modelHint}
                defaultValue={sameProvider ? (saved?.model ?? "") : ""}
                {...noAutofill}
                error={errors.model}
              />
            )}
          </div>

          {form.urlHint && (
            <TextField
              key={`${provider}-url`}
              label="Endereço do servidor"
              name="baseUrl"
              type="url"
              surface="white"
              placeholder={form.urlHint}
              defaultValue={sameProvider ? (saved?.baseUrl ?? "") : ""}
              {...noAutofill}
              error={errors.baseUrl}
            />
          )}

          <TextField
            key={`${provider}-key`}
            label={form.keyOptional ? "Chave de API (opcional)" : "Chave de API"}
            name="apiKey"
            type="password"
            surface="white"
            {...noAutofill}
            autoComplete="new-password"
            placeholder={storedKeyHint}
            hint="A chave fica guardada com criptografia e não aparece de novo depois de salva. Você pode trocá-la quando quiser."
            error={errors.apiKey}
          />

          <div className="flex flex-wrap items-center gap-4">
            <Button variant="secondary" disabled={pending || !hydrated} onClick={() => run("test")}>
              Testar conexão
            </Button>
            <Button type="submit" variant="primary" disabled={pending || !hydrated}>
              Salvar conexão
            </Button>
            <p aria-live="polite" className="text-body-s font-medium">
              {pending
                ? `Testando a conexão…${localModel ? ` ${llmLocalWaitHint}` : ""}`
                : message?.text}
            </p>
          </div>
        </form>

        <div className="flex flex-col gap-2 border-t border-gray-600 pt-6">
          <h3 className="font-sans text-body-s font-bold">Recursos que usam esta conexão</h3>
          <ul className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-x-6 gap-y-2">
            {llmFeatures.map((feature) => (
              <li key={feature} className="flex min-h-10 items-center justify-between gap-3">
                <span className="text-body-s">{feature}</span>
                <Tag tone={connected ? "lime" : "gray"}>
                  {connected ? llmFeatureState.active : llmFeatureState.waiting}
                </Tag>
              </li>
            ))}
          </ul>
        </div>

        <p className="rounded-m bg-tertiary p-4 text-body-s">
          Para gerar os resumos, o texto dos e-mails é enviado ao provedor escolhido. Se preferir
          que nada saia da sua infraestrutura, use um modelo local.
        </p>
      </div>
    </section>
  );
}
