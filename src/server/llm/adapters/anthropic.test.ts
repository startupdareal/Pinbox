import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createLogger } from "../../log";
import { generateJson } from "../gateway";
import type { AdapterRequest, LlmConnectionConfig } from "../types";
import { createAnthropicAdapter, THINKING_HEADROOM_TOKENS } from "./anthropic";

const API_KEY = "sk-ant-api03-FAKEkeyVALUE1234567890";
const connection: LlmConnectionConfig = {
  provider: "ANTHROPIC",
  model: "claude-sonnet-5-5",
  apiKey: API_KEY,
};

const jsonSchema = {
  type: "object",
  properties: { title: { type: "string" } },
  required: ["title"],
  additionalProperties: false,
};

function request(overrides: Partial<AdapterRequest> = {}): AdapterRequest {
  return {
    system: "Você classifica e-mails.",
    prompt: "E-mail: Oi Ana",
    schemaName: "thread_analysis",
    jsonSchema,
    maxOutputTokens: 800,
    temperature: 0,
    signal: new AbortController().signal,
    ...overrides,
  };
}

function message(overrides: Record<string, unknown> = {}) {
  return {
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: "claude-sonnet-5-5",
    content: [{ type: "text", text: '{"title":"Renovação"}' }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 120, output_tokens: 15 },
    ...overrides,
  };
}

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function fakeFetch(response: () => Response | Promise<Response>) {
  return vi.fn<typeof fetch>(async () => response());
}

function apiError(type: string) {
  return { type: "error", error: { type, message: "echoed input: Oi Ana" } };
}

describe("Anthropic adapter request", () => {
  it("calls the Messages API with the key, schema, system and prompt", async () => {
    const fetch = fakeFetch(() => json(200, message()));
    const result = await createAnthropicAdapter({ fetch }).generate(connection, request());

    const [url, init] = fetch.mock.calls[0];
    expect(String(url)).toBe("https://api.anthropic.com/v1/messages");
    const headers = new Headers(init!.headers);
    // SDK 1.x sends the key as "Authorization: Bearer"; older ones used x-api-key.
    const sentKey =
      headers.get("x-api-key") ?? headers.get("authorization")?.replace(/^Bearer /, "");
    expect(sentKey).toBe(API_KEY);
    expect(headers.get("anthropic-version")).toBeTruthy();

    const body = JSON.parse(String(init!.body));
    expect(body).toEqual({
      model: "claude-sonnet-5-5",
      max_tokens: 800 + THINKING_HEADROOM_TOKENS,
      system: "Você classifica e-mails.",
      messages: [{ role: "user", content: "E-mail: Oi Ana" }],
      output_config: { format: { type: "json_schema", schema: jsonSchema } },
    });
    expect(body).not.toHaveProperty("temperature");

    expect(result).toEqual({
      text: '{"title":"Renovação"}',
      model: "claude-sonnet-5-5",
      usage: { inputTokens: 120, outputTokens: 15 },
    });
  });

  it("defaults to Claude Opus 5.5 when no model is set", async () => {
    const fetch = fakeFetch(() => json(200, message()));
    await createAnthropicAdapter({ fetch }).generate(
      { ...connection, model: undefined },
      request(),
    );
    expect(JSON.parse(String(fetch.mock.calls[0][1]!.body)).model).toBe("claude-opus-5-5");
  });

  it("joins text blocks and skips thinking blocks", async () => {
    const fetch = fakeFetch(() =>
      json(
        200,
        message({
          content: [
            { type: "thinking", thinking: "", signature: "sig" },
            { type: "text", text: '{"title":' },
            { type: "text", text: '"x"}' },
          ],
        }),
      ),
    );
    const result = await createAnthropicAdapter({ fetch }).generate(connection, request());
    expect(result.text).toBe('{"title":"x"}');
  });

  it("requires an API key, without calling the API", async () => {
    const fetch = fakeFetch(() => json(200, message()));
    await expect(
      createAnthropicAdapter({ fetch }).generate({ ...connection, apiKey: undefined }, request()),
    ).rejects.toMatchObject({ kind: "AUTH" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("makes exactly one HTTP call, even on a retryable error (the queue retries)", async () => {
    const fetch = fakeFetch(() => json(500, apiError("api_error")));
    await expect(
      createAnthropicAdapter({ fetch }).generate(connection, request()),
    ).rejects.toThrow();
    expect(fetch).toHaveBeenCalledOnce();
  });
});

describe("Anthropic adapter errors", () => {
  it.each([
    [401, "authentication_error", "AUTH"],
    [403, "permission_error", "AUTH"],
    [404, "not_found_error", "MODEL_NOT_FOUND"],
    [429, "rate_limit_error", "RATE_LIMITED"],
    [529, "overloaded_error", "RATE_LIMITED"],
    [500, "api_error", "UNREACHABLE"],
    [400, "invalid_request_error", "UNKNOWN"],
  ] as const)("HTTP %i (%s) → %s", async (status, type, kind) => {
    const fetch = fakeFetch(() => json(status, apiError(type)));
    const error = await createAnthropicAdapter({ fetch })
      .generate(connection, request())
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ name: "LlmError", kind, options: { status } });
    // The provider's message can echo the prompt: it must not be copied into the
    // error's message. It is kept apart, for the connection test only.
    expect((error as Error).message).not.toContain("Oi Ana");
    expect((error as { options: { providerReason?: string } }).options.providerReason).toBe(
      `${type}: echoed input: Oi Ana`,
    );
  });

  it("passes retry-after on as milliseconds", async () => {
    const fetch = fakeFetch(() => json(429, apiError("rate_limit_error"), { "retry-after": "12" }));
    const error = await createAnthropicAdapter({ fetch })
      .generate(connection, request())
      .catch((e: unknown) => e);
    expect(error).toMatchObject({
      kind: "RATE_LIMITED",
      retryable: true,
      options: { retryAfterMs: 12_000 },
    });
  });

  it("reports a network failure as UNREACHABLE", async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(
      createAnthropicAdapter({ fetch }).generate(connection, request()),
    ).rejects.toMatchObject({
      kind: "UNREACHABLE",
    });
  });

  it("reports an aborted request as UNREACHABLE", async () => {
    const controller = new AbortController();
    const fetch = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_, reject) =>
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          ),
        ),
    );
    const pending = createAnthropicAdapter({ fetch }).generate(
      connection,
      request({ signal: controller.signal }),
    );
    controller.abort();
    await expect(pending).rejects.toMatchObject({ kind: "UNREACHABLE" });
  });

  it("treats a refusal as a non-retryable error", async () => {
    const fetch = fakeFetch(() => json(200, message({ stop_reason: "refusal", content: [] })));
    await expect(
      createAnthropicAdapter({ fetch }).generate(connection, request()),
    ).rejects.toMatchObject({
      kind: "UNKNOWN",
      retryable: false,
    });
  });
});

describe("through the gateway", () => {
  it("returns validated data, and retries once after a truncated answer", async () => {
    const replies = [
      message({ stop_reason: "max_tokens", content: [{ type: "text", text: '{"tit' }] }),
      message(),
    ];
    const fetch = fakeFetch(() => json(200, replies.shift()));
    const result = await generateJson(
      {
        connection,
        schema: z.object({ title: z.string() }).strict(),
        schemaName: "thread_analysis",
        prompt: "E-mail: Oi Ana",
        maxOutputTokens: 800,
      },
      {
        adapters: { ANTHROPIC: createAnthropicAdapter({ fetch }) },
        log: createLogger({ sink: () => {} }),
      },
    );
    expect(result).toMatchObject({ data: { title: "Renovação" }, attempts: 2 });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
