// The user's LLM connection (PRD §4.9, req. 56–60; task 3.6).
//
// - testConnection(): one tiny structured call through the real gateway and adapter.
// - saveConnection(): tests first and saves only if the test passes. The API key is
//   encrypted (bound to this user and column); only its last 4 characters are kept in
//   clear, for display. Leaving the key empty keeps the stored one (same provider).
// - getConnectionView(): what the Settings page may see. Never the key.
// - loadConnectionConfig(): the decrypted config, for the worker's LLM calls.
//
// Failures come back as an LlmErrorKind plus a plain pt-BR sentence (D8), or as field
// errors for missing inputs. Nothing secret is ever returned or logged.

import { z } from "zod";
import { getEnv } from "@/env";
import type { PrismaClient } from "@/generated/prisma/client";
import type { LlmConnectionStatus, LlmErrorKind, LlmProvider } from "@/generated/prisma/enums";
import { LlmProvider as Providers } from "@/generated/prisma/enums";
import { llmAddressMessage, llmErrorMessage, llmFieldMessage, llmTimeoutMessage } from "@/lib/copy";
import { DecryptionError, secrets, type SecretBox } from "../crypto/encryption";
import { getDb } from "../db";
import { recordOnce } from "../funnel/server-events";
import { log as rootLog, type Logger } from "../log";
import { LlmError } from "./errors";
import { generateJson, LOCAL_PROVIDERS } from "./gateway";
import type { LlmConnectionConfig } from "./types";
import { assertAllowedUrl, BlockedAddressError } from "./url-guard";

export const apiKeyContext = (userId: string) => `llm_connections.api_key:${userId}`;

/** Providers whose address the user types in: checked by the URL guard. */
const USER_ADDRESS: ReadonlySet<LlmProvider> = new Set([
  "AZURE_OPENAI",
  "OLLAMA",
  "OPENAI_COMPATIBLE",
]);
/** Providers that can't work without an API key. */
const KEY_REQUIRED: ReadonlySet<LlmProvider> = new Set([
  "ANTHROPIC",
  "OPENAI",
  "GEMINI",
  "AZURE_OPENAI",
]);

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

/** What the Settings form sends. Lengths are generous but bounded. */
export const connectionInputSchema = z.object({
  provider: z.enum(Object.values(Providers) as [LlmProvider, ...LlmProvider[]]),
  model: optionalText(200),
  baseUrl: optionalText(2000),
  deployment: optionalText(200),
  /** A new key. Empty = keep the stored one. */
  apiKey: optionalText(500),
});
export type ConnectionInput = z.input<typeof connectionInputSchema>;

export type ConnectionField = "provider" | "model" | "baseUrl" | "deployment" | "apiKey";

export type ConnectionResult =
  | { ok: true; model: string }
  | { ok: false; fieldErrors: Partial<Record<ConnectionField, string>> }
  | { ok: false; kind: LlmErrorKind; message: string };

/** The connection as the Settings page sees it. */
export type ConnectionView = {
  provider: LlmProvider;
  model: string | null;
  baseUrl: string | null;
  deployment: string | null;
  /** "a1b2", shown as ••••••••a1b2. Null when no key is stored. */
  apiKeyLast4: string | null;
  status: LlmConnectionStatus;
  lastError: LlmErrorKind | null;
  /** pt-BR reason for the "Erro" chip, or null. */
  lastErrorMessage: string | null;
  lastCheckedAt: Date | null;
};

// funnelEvent is optional so callers that only manage the connection needn't pass it.
type Db = Pick<PrismaClient, "llmConnection"> & Partial<Pick<PrismaClient, "funnelEvent">>;

export type ConnectionDeps = {
  db: Db;
  box: SecretBox;
  /** The gateway; tests pass one wired to fake adapters. */
  generate: typeof generateJson;
  allowPrivateHosts: boolean;
  resolve?: Parameters<typeof assertAllowedUrl>[1]["resolve"];
  now: () => Date;
  log: Logger;
};

function defaultDeps(): ConnectionDeps {
  return {
    db: getDb(),
    box: secrets(),
    generate: generateJson,
    allowPrivateHosts: getEnv().LLM_ALLOW_PRIVATE_HOSTS,
    now: () => new Date(),
    log: rootLog.child({ module: "llm-connection" }),
  };
}

const testSchema = z.object({ ok: z.literal(true) }).strict();

function fieldErrors(input: z.output<typeof connectionInputSchema>, hasStoredKey: boolean) {
  const errors: Partial<Record<ConnectionField, string>> = {};
  const { provider } = input;
  if (provider !== "AZURE_OPENAI" && !input.model) errors.model = llmFieldMessage.model;
  if ((provider === "AZURE_OPENAI" || provider === "OPENAI_COMPATIBLE") && !input.baseUrl) {
    errors.baseUrl = llmFieldMessage.baseUrl;
  }
  if (provider === "AZURE_OPENAI" && !input.deployment) {
    errors.deployment = llmFieldMessage.deployment;
  }
  if (KEY_REQUIRED.has(provider) && !input.apiKey && !hasStoredKey) {
    errors.apiKey = llmFieldMessage.apiKey;
  }
  return errors;
}

/** Only the fields this provider uses; the rest are dropped rather than stored. */
function toConfig(
  input: z.output<typeof connectionInputSchema>,
  apiKey: string | undefined,
): LlmConnectionConfig {
  const { provider } = input;
  return {
    provider,
    model: provider === "AZURE_OPENAI" ? undefined : input.model,
    baseUrl: USER_ADDRESS.has(provider) ? input.baseUrl : undefined,
    deployment: provider === "AZURE_OPENAI" ? input.deployment : undefined,
    apiKey,
  };
}

async function storedKey(deps: ConnectionDeps, userId: string, provider: LlmProvider) {
  const row = await deps.db.llmConnection.findUnique({
    where: { userId },
    select: { provider: true, apiKeyEnc: true },
  });
  // A stored key only carries over within the same provider.
  if (!row?.apiKeyEnc || row.provider !== provider) return undefined;
  try {
    return await deps.box.decrypt(row.apiKeyEnc, apiKeyContext(userId));
  } catch (error) {
    if (error instanceof DecryptionError) return undefined; // ask for the key again
    throw error;
  }
}

async function runTest(
  userId: string,
  config: LlmConnectionConfig,
  deps: ConnectionDeps,
): Promise<ConnectionResult> {
  if (config.baseUrl && USER_ADDRESS.has(config.provider)) {
    try {
      await assertAllowedUrl(config.baseUrl, {
        allowPrivate: deps.allowPrivateHosts,
        resolve: deps.resolve,
      });
    } catch (error) {
      if (error instanceof BlockedAddressError) {
        return { ok: false, kind: "UNREACHABLE", message: llmAddressMessage[error.reason] };
      }
      throw error;
    }
  }
  try {
    const result = await deps.generate({
      connection: config,
      schema: testSchema,
      schemaName: "connection_test",
      system: "You are a connection test. Follow the instruction exactly.",
      prompt: 'Reply with exactly this JSON object: {"ok": true}',
      maxOutputTokens: 50,
      // Long enough for a local model to load on first use (see LOCAL_PROVIDERS).
      timeoutMs: LOCAL_PROVIDERS.has(config.provider) ? 180_000 : 30_000,
      record: { userId, purpose: "TEST" },
    });
    return { ok: true, model: result.model };
  } catch (error) {
    const kind = error instanceof LlmError ? error.kind : "UNKNOWN";
    // The test prompt is fixed, so the provider's reason can't echo anyone's email.
    const reason = error instanceof LlmError ? error.options.providerReason : undefined;
    const timedOut = error instanceof LlmError && error.options.timedOut === true;
    deps.log.warn("llm connection test failed", {
      provider: config.provider,
      kind,
      reason,
      timedOut,
    });
    return { ok: false, kind, message: timedOut ? llmTimeoutMessage : llmErrorMessage[kind] };
  }
}

/** Tests a connection without saving it ("Testar conexão"). */
export async function testConnection(
  userId: string,
  raw: unknown,
  deps: ConnectionDeps = defaultDeps(),
): Promise<ConnectionResult> {
  const parsed = connectionInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: { provider: llmFieldMessage.invalid } };
  const input = parsed.data;
  const apiKey = input.apiKey ?? (await storedKey(deps, userId, input.provider));
  const errors = fieldErrors(input, apiKey !== undefined);
  if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };
  return runTest(userId, toConfig(input, apiKey), deps);
}

/** Tests, then saves only if the test passed ("Salvar conexão"). */
export async function saveConnection(
  userId: string,
  raw: unknown,
  deps: ConnectionDeps = defaultDeps(),
): Promise<ConnectionResult> {
  const parsed = connectionInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: { provider: llmFieldMessage.invalid } };
  const input = parsed.data;
  const apiKey = input.apiKey ?? (await storedKey(deps, userId, input.provider));
  const errors = fieldErrors(input, apiKey !== undefined);
  if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };

  const config = toConfig(input, apiKey);
  const result = await runTest(userId, config, deps);
  if (!result.ok) return result; // nothing saved

  const keyFields = apiKey
    ? {
        apiKeyEnc: await deps.box.encrypt(apiKey, apiKeyContext(userId)),
        apiKeyLast4: apiKey.slice(-4),
      }
    : { apiKeyEnc: null, apiKeyLast4: null };
  const fields = {
    provider: config.provider,
    model: config.model ?? null,
    baseUrl: config.baseUrl ?? null,
    deployment: config.deployment ?? null,
    ...keyFields,
    status: "CONNECTED" as const,
    lastError: null,
    lastCheckedAt: deps.now(),
  };
  await deps.db.llmConnection.upsert({
    where: { userId },
    create: { userId, ...fields },
    update: fields,
  });
  deps.log.info("llm connection saved", { userId, provider: config.provider });
  // The admin funnel's "Conectaram uma IA" (PRD 0006 req. 16, D134): the first time only.
  const { funnelEvent } = deps.db;
  if (funnelEvent) {
    await recordOnce({ funnelEvent }, userId, "AI_CONNECTED", deps.now()).catch((error: unknown) =>
      deps.log.warn("could not record AI_CONNECTED", { userId, err: error }),
    );
  }
  return result;
}

/** The connection for the Settings page: no key, only its last 4 characters. */
export async function getConnectionView(
  userId: string,
  deps: Pick<ConnectionDeps, "db"> = { db: getDb() },
): Promise<ConnectionView | null> {
  const row = await deps.db.llmConnection.findUnique({
    where: { userId },
    select: {
      provider: true,
      model: true,
      baseUrl: true,
      deployment: true,
      apiKeyLast4: true,
      status: true,
      lastError: true,
      lastCheckedAt: true,
    },
  });
  if (!row) return null;
  return {
    ...row,
    lastErrorMessage:
      row.status === "ERROR" && row.lastError ? llmErrorMessage[row.lastError] : null,
  };
}

/**
 * The decrypted connection for an LLM call in the worker, or null when there is none or
 * it isn't usable (not connected, or its key can no longer be decrypted).
 */
export async function loadConnectionConfig(
  userId: string,
  deps: Pick<ConnectionDeps, "db" | "box"> = { db: getDb(), box: secrets() },
): Promise<LlmConnectionConfig | null> {
  const row = await deps.db.llmConnection.findUnique({ where: { userId } });
  if (!row || row.status !== "CONNECTED") return null;
  let apiKey: string | undefined;
  if (row.apiKeyEnc) {
    try {
      apiKey = await deps.box.decrypt(row.apiKeyEnc, apiKeyContext(userId));
    } catch (error) {
      if (error instanceof DecryptionError) return null;
      throw error;
    }
  }
  return {
    provider: row.provider,
    model: row.model ?? undefined,
    baseUrl: row.baseUrl ?? undefined,
    deployment: row.deployment ?? undefined,
    apiKey,
  };
}
