// Anthropic (Claude) adapter: one Messages API call per request, through the official SDK.
//
// - Structured output: `output_config.format` with the gateway's JSON Schema, so the
//   answer is JSON shaped by the schema; the gateway still validates it with Zod.
// - No temperature: current Claude models reject sampling parameters with a 400.
// - Thinking is on by default on current models and counts toward max_tokens, so the
//   request adds headroom on top of the answer's own budget.
// - No SDK retries: the job queue retries with backoff (gateway.ts).

import Anthropic from "@anthropic-ai/sdk";
import { kindFromStatus, LlmError } from "../errors";
import { relaxJsonSchema } from "../json-schema";
import type { AdapterRequest, AdapterResult, LlmAdapter, LlmConnectionConfig } from "../types";

export const DEFAULT_ANTHROPIC_MODEL = "claude-opus-5-5";
/** Room for the model's thinking on top of the answer itself. */
export const THINKING_HEADROOM_TOKENS = 4096;

type AnthropicAdapterOptions = {
  /** For tests: replaces the HTTP layer. */
  fetch?: typeof fetch;
};

function retryAfterMs(headers: Headers | undefined): number | undefined {
  const value = headers?.get("retry-after");
  if (!value) return undefined;
  const seconds = Number(value);
  return Number.isFinite(seconds) ? seconds * 1000 : undefined;
}

/** "invalid_request_error: Your credit balance is too low…", from the error body. */
function providerReason(error: InstanceType<typeof Anthropic.APIError>): string | undefined {
  const body = error.error as { error?: { type?: unknown; message?: unknown } } | undefined;
  const type = typeof body?.error?.type === "string" ? body.error.type : undefined;
  const message = typeof body?.error?.message === "string" ? body.error.message : undefined;
  const reason = [type, message].filter(Boolean).join(": ");
  return reason ? reason.slice(0, 300) : undefined;
}

/** Turns an SDK error into an LlmError. Never copies the provider's message: it can echo input. */
export function toLlmError(error: unknown): LlmError {
  if (error instanceof LlmError) return error;
  if (
    error instanceof Anthropic.APIConnectionTimeoutError ||
    error instanceof Anthropic.APIUserAbortError
  ) {
    return new LlmError("UNREACHABLE", "Anthropic request timed out or was cancelled.");
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new LlmError("UNREACHABLE", "Could not reach the Anthropic API.");
  }
  if (error instanceof Anthropic.APIError && typeof error.status === "number") {
    const status = error.status;
    // 529 "overloaded" is Anthropic's busy signal: treat it like a rate limit.
    const kind = status === 529 ? "RATE_LIMITED" : kindFromStatus(status);
    return new LlmError(kind, `Anthropic API answered ${status}.`, {
      status,
      retryAfterMs: retryAfterMs(error.headers),
      providerReason: providerReason(error),
    });
  }
  return new LlmError("UNKNOWN", "Unexpected error calling Anthropic.");
}

export function createAnthropicAdapter(options: AnthropicAdapterOptions = {}): LlmAdapter {
  return {
    async generate(config: LlmConnectionConfig, request: AdapterRequest): Promise<AdapterResult> {
      if (!config.apiKey) throw new LlmError("AUTH", "No Anthropic API key configured.");
      const client = new Anthropic({
        apiKey: config.apiKey,
        maxRetries: 0,
        ...(options.fetch ? { fetch: options.fetch } : {}),
      });

      let message: Anthropic.Message;
      try {
        message = await client.messages.create(
          {
            model: config.model || DEFAULT_ANTHROPIC_MODEL,
            max_tokens: request.maxOutputTokens + THINKING_HEADROOM_TOKENS,
            ...(request.system ? { system: request.system } : {}),
            messages: [{ role: "user", content: request.prompt }],
            output_config: {
              format: { type: "json_schema", schema: relaxJsonSchema(request.jsonSchema) },
            },
          },
          { signal: request.signal },
        );
      } catch (error) {
        throw toLlmError(error);
      }

      if (message.stop_reason === "refusal") {
        // A safety decline isn't a broken connection and retrying won't change it.
        throw new LlmError("UNKNOWN", "Anthropic declined the request (refusal).");
      }

      // Truncated or empty text is returned as-is: the gateway's validation catches it
      // and retries once with a note.
      const text = message.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("");
      return {
        text,
        model: message.model,
        usage: {
          inputTokens: message.usage.input_tokens,
          outputTokens: message.usage.output_tokens,
        },
      };
    },
  };
}
