// One adapter for every server that speaks OpenAI's Chat Completions API (PRD req. 56):
// OpenAI, Azure OpenAI, Ollama and any "OpenAI-compatible" address the user enters.
// Plain fetch rather than a vendor SDK: these servers differ in auth, paths and features.
//
// Structured output: `response_format: json_schema` (not strict: strict mode rejects some
// schema keywords, and the gateway validates with Zod anyway). A local or custom server
// that doesn't support it gets one more try in JSON mode, with the schema in the prompt.
//
// User-supplied addresses go through the URL guard (url-guard.ts): no private, loopback
// or link-local hosts unless LLM_ALLOW_PRIVATE_HOSTS=true. Redirects are refused so a
// server can't bounce the request somewhere else.

import { getEnv } from "@/env";
import type { LlmProvider } from "@/generated/prisma/enums";
import { kindFromStatus, LlmError } from "../errors";
import { createGuardedFetch, isBlockedAddressError } from "../url-guard";
import type { AdapterRequest, AdapterResult, LlmAdapter, LlmConnectionConfig } from "../types";

export const OPENAI_BASE_URL = "https://api.openai.com/v1";
export const OLLAMA_DEFAULT_BASE_URL = "http://localhost:11434";
/**
 * Room for reasoning on top of the answer's own budget. Reasoning models (OpenAI's o and
 * GPT-5 series, and local ones such as gemma4 or qwen3 on Ollama) count their thinking
 * toward the token limit; without headroom they can spend it all and answer nothing.
 * It's a cap, so models that don't think don't use it.
 */
export const COMPAT_THINKING_HEADROOM_TOKENS = 4096;
/** Azure OpenAI GA API version with json_schema support. */
export const AZURE_API_VERSION = "2024-10-21";

type CompatProvider = Extract<
  LlmProvider,
  "OPENAI" | "AZURE_OPENAI" | "OLLAMA" | "OPENAI_COMPATIBLE"
>;

type Endpoint = { url: string; headers: Record<string, string>; model?: string };

type ChatResponse = {
  model?: string;
  choices?: {
    finish_reason?: string | null;
    message?: { content?: string | null; refusal?: string | null };
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};

function parseBaseUrl(value: string | undefined, label: string): URL {
  let url: URL;
  try {
    url = new URL(value ?? "");
  } catch {
    throw new LlmError("UNREACHABLE", `The ${label} address is missing or invalid.`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new LlmError("UNREACHABLE", `The ${label} address must start with http:// or https://.`);
  }
  if (url.username || url.password) {
    throw new LlmError("UNREACHABLE", `The ${label} address must not contain a user or password.`);
  }
  return url;
}

/** Joins a base URL and a path without doubling or dropping slashes. */
function join(base: URL, path: string): string {
  return `${base.origin}${base.pathname.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}${base.search}`;
}

function requireModel(config: LlmConnectionConfig): string {
  if (!config.model?.trim()) throw new LlmError("MODEL_NOT_FOUND", "No model name configured.");
  return config.model.trim();
}

/** Where to send the request, and how to authenticate, for each provider. */
export function endpointFor(provider: CompatProvider, config: LlmConnectionConfig): Endpoint {
  const bearer: Record<string, string> = config.apiKey
    ? { authorization: `Bearer ${config.apiKey}` }
    : {};
  switch (provider) {
    case "OPENAI":
      if (!config.apiKey) throw new LlmError("AUTH", "No OpenAI API key configured.");
      return {
        url: join(new URL(OPENAI_BASE_URL), "chat/completions"),
        headers: bearer,
        model: requireModel(config),
      };
    case "AZURE_OPENAI": {
      if (!config.apiKey) throw new LlmError("AUTH", "No Azure OpenAI API key configured.");
      const base = parseBaseUrl(config.baseUrl, "Azure OpenAI");
      const deployment = config.deployment?.trim();
      if (!deployment)
        throw new LlmError("MODEL_NOT_FOUND", "No Azure OpenAI deployment configured.");
      const url = new URL(
        `${base.origin}/openai/deployments/${encodeURIComponent(deployment)}/chat/completions`,
      );
      url.searchParams.set("api-version", AZURE_API_VERSION);
      // Azure's key header; the deployment decides the model, so none is sent.
      return { url: url.toString(), headers: { "api-key": config.apiKey } };
    }
    case "OLLAMA": {
      const base = parseBaseUrl(config.baseUrl || OLLAMA_DEFAULT_BASE_URL, "Ollama");
      // Ollama serves the OpenAI-compatible API under /v1; accept addresses with or without it.
      const path = /\/v1\/?$/.test(base.pathname) ? "chat/completions" : "v1/chat/completions";
      return { url: join(base, path), headers: bearer, model: requireModel(config) };
    }
    case "OPENAI_COMPATIBLE": {
      // The user gives the API root (usually ending in /v1), as these servers document it.
      const base = parseBaseUrl(config.baseUrl, "server");
      return { url: join(base, "chat/completions"), headers: bearer, model: requireModel(config) };
    }
  }
}

/** True when a 400/422 says the server doesn't support json_schema response formats. */
function rejectsJsonSchema(status: number, body: string): boolean {
  return (status === 400 || status === 422) && /response_format|json_schema/i.test(body);
}

function retryAfterMs(headers: Headers): number | undefined {
  const seconds = Number(headers.get("retry-after"));
  return headers.get("retry-after") && Number.isFinite(seconds) ? seconds * 1000 : undefined;
}

function errorFor(
  provider: CompatProvider,
  status: number,
  headers: Headers,
  body: string,
): LlmError {
  let kind = kindFromStatus(status);
  // A 404 from a self-hosted or custom server usually means a wrong address, unless it
  // talks about the model (Ollama: `model "x" not found`; OpenAI: code model_not_found).
  if (status === 404 && provider !== "OPENAI" && !/model/i.test(body)) kind = "UNREACHABLE";
  if (status === 404 && provider === "AZURE_OPENAI" && /deployment/i.test(body)) {
    kind = "MODEL_NOT_FOUND";
  }
  // Only the status goes into the error: bodies can echo the prompt.
  return new LlmError(kind, `${provider} server answered ${status}.`, {
    status,
    retryAfterMs: retryAfterMs(headers),
  });
}

function jsonModeSystem(system: string | undefined, request: AdapterRequest): string {
  return [
    system,
    "Answer with only a JSON object that matches this JSON Schema, with no other text:",
    JSON.stringify(request.jsonSchema),
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function createOpenAiCompatibleAdapter(
  provider: CompatProvider,
  options: { fetch?: typeof fetch } = {},
): LlmAdapter {
  // OpenAI's own address is fixed; every other server's address comes from the user, so
  // it goes through the URL guard (private addresses only with LLM_ALLOW_PRIVATE_HOSTS).
  const doFetch =
    options.fetch ??
    (provider === "OPENAI"
      ? globalThis.fetch
      : createGuardedFetch(() => getEnv().LLM_ALLOW_PRIVATE_HOSTS));
  // OpenAI and Azure host reasoning models that reject a custom temperature and the old
  // max_tokens field. Self-hosted servers take the classic fields.
  const hosted = provider === "OPENAI" || provider === "AZURE_OPENAI";

  async function call(
    endpoint: Endpoint,
    request: AdapterRequest,
    mode: "json_schema" | "json_object",
  ) {
    const system =
      mode === "json_object" ? jsonModeSystem(request.system, request) : request.system;
    const body = {
      ...(endpoint.model ? { model: endpoint.model } : {}),
      messages: [
        ...(system ? [{ role: "system", content: system }] : []),
        { role: "user", content: request.prompt },
      ],
      ...(hosted
        ? { max_completion_tokens: request.maxOutputTokens + COMPAT_THINKING_HEADROOM_TOKENS }
        : {
            max_tokens: request.maxOutputTokens + COMPAT_THINKING_HEADROOM_TOKENS,
            temperature: request.temperature,
          }),
      response_format:
        mode === "json_schema"
          ? {
              type: "json_schema",
              json_schema: { name: request.schemaName, schema: request.jsonSchema, strict: false },
            }
          : { type: "json_object" },
    };
    try {
      return await doFetch(endpoint.url, {
        method: "POST",
        headers: { "content-type": "application/json", ...endpoint.headers },
        body: JSON.stringify(body),
        signal: request.signal,
        redirect: "error",
      });
    } catch (error) {
      if (isBlockedAddressError(error)) {
        throw new LlmError(
          "UNREACHABLE",
          `The ${provider} address is not allowed (${error.reason}).`,
        );
      }
      // Network failure, refused redirect, timeout or abort. The cause's code (e.g.
      // ECONNREFUSED, UND_ERR_HEADERS_TIMEOUT) goes in the message: it's safe to log.
      const code = networkErrorCode(error);
      throw new LlmError(
        "UNREACHABLE",
        `Could not reach the ${provider} server${code ? ` (${code})` : ""}.`,
      );
    }
  }

  return {
    async generate(config: LlmConnectionConfig, request: AdapterRequest): Promise<AdapterResult> {
      const endpoint = endpointFor(provider, config);

      let response = await call(endpoint, request, "json_schema");
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        if (!hosted && rejectsJsonSchema(response.status, text)) {
          response = await call(endpoint, request, "json_object");
        } else {
          throw errorFor(provider, response.status, response.headers, text);
        }
        if (!response.ok) {
          const retryText = await response.text().catch(() => "");
          throw errorFor(provider, response.status, response.headers, retryText);
        }
      }

      let data: ChatResponse;
      try {
        data = (await response.json()) as ChatResponse;
      } catch {
        throw new LlmError("UNKNOWN", `The ${provider} server's answer was not JSON.`);
      }
      const choice = data.choices?.[0];
      if (!choice?.message) throw new LlmError("UNKNOWN", `The ${provider} server sent no answer.`);
      if (choice.message.refusal || choice.finish_reason === "content_filter") {
        throw new LlmError("UNKNOWN", `The ${provider} model declined the request.`);
      }

      // Truncated output (finish_reason "length") is left to the gateway's validation.
      return {
        text: choice.message.content ?? "",
        model: data.model ?? endpoint.model ?? config.deployment ?? provider,
        usage: {
          inputTokens: data.usage?.prompt_tokens,
          outputTokens: data.usage?.completion_tokens,
        },
      };
    },
  };
}

/** The low-level code of a fetch failure, from the error or its cause; never a message. */
export function networkErrorCode(error: unknown): string | undefined {
  for (let e: unknown = error, depth = 0; e && depth < 4; depth++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string" && /^[A-Z0-9_]{2,40}$/.test(code)) return code;
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
}
