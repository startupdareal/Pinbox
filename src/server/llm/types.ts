// Shapes shared by the LLM gateway and its provider adapters (PRD req. 64).

import type { LlmProvider } from "@/generated/prisma/enums";

/** A user's LLM connection, decrypted for one call. Never logged, never sent to the browser. */
export type LlmConnectionConfig = {
  provider: LlmProvider;
  /** Model name. Unused by Azure OpenAI, where the deployment picks the model. */
  model?: string;
  /** Server address: Azure OpenAI, Ollama and OpenAI-compatible servers. */
  baseUrl?: string;
  /** Azure OpenAI deployment name. */
  deployment?: string;
  /** Optional for Ollama. */
  apiKey?: string;
};

/** One request to a provider, already turned into JSON Schema by the gateway. */
export type AdapterRequest = {
  system?: string;
  prompt: string;
  /** A short name for the output, e.g. "thread_analysis". Some providers require one. */
  schemaName: string;
  /** JSON Schema (draft 2020-12) the answer must match. */
  jsonSchema: Record<string, unknown>;
  maxOutputTokens: number;
  temperature: number;
  signal: AbortSignal;
};

/** What an adapter returns: the model's text, expected to be JSON, and usage numbers. */
export type AdapterResult = {
  text: string;
  /** The model that answered, as the provider reports it. */
  model: string;
  usage?: { inputTokens?: number; outputTokens?: number };
};

/**
 * One provider. Each adapter translates an AdapterRequest into its provider's API and
 * maps that provider's errors to LlmError kinds. Nothing outside its file knows the API.
 */
export interface LlmAdapter {
  generate(config: LlmConnectionConfig, request: AdapterRequest): Promise<AdapterResult>;
}

/** The registry: one adapter per provider (src/server/llm/registry.ts). */
export type LlmAdapters = Partial<Record<LlmProvider, LlmAdapter>>;
