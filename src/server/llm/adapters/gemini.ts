// Google Gemini adapter: one Gemini API generateContent call per request, with plain fetch.
//
// - Structured output: responseMimeType "application/json" + responseJsonSchema (the
//   gateway's JSON Schema). The gateway still validates the answer with Zod.
// - Thinking models count their thinking toward maxOutputTokens, so the request adds
//   headroom; thought parts in the answer are skipped.
// - No temperature: Google recommends the default for current Gemini models, and lower
//   values can make them loop.

import { kindFromStatus, LlmError } from "../errors";
import { relaxJsonSchema } from "../json-schema";
import type { AdapterRequest, AdapterResult, LlmAdapter, LlmConnectionConfig } from "../types";

export const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
export const GEMINI_THINKING_HEADROOM_TOKENS = 4096;

type GeminiResponse = {
  candidates?: {
    content?: { parts?: { text?: string; thought?: boolean }[] };
    finishReason?: string;
  }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  modelVersion?: string;
};

/** Finish reasons that mean Google blocked the answer: retrying won't change it. */
const BLOCKED = new Set([
  "SAFETY",
  "RECITATION",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "SPII",
  "IMAGE_SAFETY",
]);

/** "gemini-x" or "models/gemini-x" → "gemini-x". */
function modelId(config: LlmConnectionConfig): string {
  const model = config.model?.trim().replace(/^models\//, "");
  if (!model) throw new LlmError("MODEL_NOT_FOUND", "No Gemini model configured.");
  return model;
}

function retryAfterMs(headers: Headers): number | undefined {
  const value = headers.get("retry-after");
  const seconds = Number(value);
  return value && Number.isFinite(seconds) ? seconds * 1000 : undefined;
}

function errorFor(status: number, headers: Headers, body: string): LlmError {
  let kind = kindFromStatus(status);
  // A wrong key comes back as 400 INVALID_ARGUMENT with reason API_KEY_INVALID.
  if (status === 400 && /API_KEY_INVALID|API key not valid/i.test(body)) kind = "AUTH";
  // Only the status goes into the error: bodies can echo the prompt.
  return new LlmError(kind, `Gemini API answered ${status}.`, {
    status,
    retryAfterMs: retryAfterMs(headers),
  });
}

export function createGeminiAdapter(options: { fetch?: typeof fetch } = {}): LlmAdapter {
  const doFetch = options.fetch ?? globalThis.fetch;

  return {
    async generate(config: LlmConnectionConfig, request: AdapterRequest): Promise<AdapterResult> {
      if (!config.apiKey) throw new LlmError("AUTH", "No Gemini API key configured.");
      const model = modelId(config);
      const url = `${GEMINI_BASE_URL}/models/${encodeURIComponent(model)}:generateContent`;

      const body = {
        ...(request.system ? { systemInstruction: { parts: [{ text: request.system }] } } : {}),
        contents: [{ role: "user", parts: [{ text: request.prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseJsonSchema: relaxJsonSchema(request.jsonSchema),
          maxOutputTokens: request.maxOutputTokens + GEMINI_THINKING_HEADROOM_TOKENS,
        },
      };

      let response: Response;
      try {
        response = await doFetch(url, {
          method: "POST",
          // The key goes in a header, never in the URL, so it can't end up in request logs.
          headers: { "content-type": "application/json", "x-goog-api-key": config.apiKey },
          body: JSON.stringify(body),
          signal: request.signal,
          redirect: "error",
        });
      } catch {
        throw new LlmError("UNREACHABLE", "Could not reach the Gemini API.");
      }

      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw errorFor(response.status, response.headers, text);
      }

      let data: GeminiResponse;
      try {
        data = (await response.json()) as GeminiResponse;
      } catch {
        throw new LlmError("UNKNOWN", "The Gemini API's answer was not JSON.");
      }

      if (data.promptFeedback?.blockReason) {
        throw new LlmError("UNKNOWN", "Gemini blocked the request.");
      }
      const candidate = data.candidates?.[0];
      if (!candidate) throw new LlmError("UNKNOWN", "Gemini sent no answer.");
      if (candidate.finishReason && BLOCKED.has(candidate.finishReason)) {
        throw new LlmError("UNKNOWN", "Gemini blocked the answer.");
      }

      // Truncated output (MAX_TOKENS) is left to the gateway's validation and retry.
      const text = (candidate.content?.parts ?? [])
        .filter((part) => !part.thought)
        .map((part) => part.text ?? "")
        .join("");
      return {
        text,
        model: data.modelVersion ?? model,
        usage: {
          inputTokens: data.usageMetadata?.promptTokenCount,
          outputTokens: data.usageMetadata?.candidatesTokenCount,
        },
      };
    },
  };
}
