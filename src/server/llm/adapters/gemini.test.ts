import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { LlmProvider } from "@/generated/prisma/enums";
import { createLogger } from "../../log";
import { generateJson } from "../gateway";
import { adapters } from "../registry";
import type { AdapterRequest, LlmConnectionConfig } from "../types";
import { createGeminiAdapter, GEMINI_THINKING_HEADROOM_TOKENS } from "./gemini";

const API_KEY = "AIzaSyFAKEgeminiKEY12345678901234";
const connection: LlmConnectionConfig = {
  provider: "GEMINI",
  model: "gemini-3-flash",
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

function answer(parts: object[] = [{ text: '{"title":"Renovação"}' }], extra: object = {}) {
  return {
    candidates: [{ content: { role: "model", parts }, finishReason: "STOP" }],
    usageMetadata: { promptTokenCount: 90, candidatesTokenCount: 10 },
    modelVersion: "gemini-3-flash-001",
    ...extra,
  };
}

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function fakeFetch(...responses: Response[]) {
  return vi.fn<typeof globalThis.fetch>(async () => {
    const next = responses.shift();
    if (!next) throw new Error("no response left");
    return next;
  });
}

function googleError(code: number, status: string, extra: object = {}) {
  return { error: { code, status, message: "details mention: Oi Ana", ...extra } };
}

describe("Gemini request", () => {
  it("calls generateContent with the key in a header and JSON Schema output", async () => {
    const fetch = fakeFetch(json(200, answer()));
    const result = await createGeminiAdapter({ fetch }).generate(connection, request());

    const [url, init] = fetch.mock.calls[0];
    expect(String(url)).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash:generateContent",
    );
    expect(String(url)).not.toContain(API_KEY);
    expect((init!.headers as Record<string, string>)["x-goog-api-key"]).toBe(API_KEY);
    expect(init!.redirect).toBe("error");
    expect(JSON.parse(String(init!.body))).toEqual({
      systemInstruction: { parts: [{ text: "Você classifica e-mails." }] },
      contents: [{ role: "user", parts: [{ text: "E-mail: Oi Ana" }] }],
      generationConfig: {
        responseMimeType: "application/json",
        responseJsonSchema: jsonSchema,
        maxOutputTokens: 800 + GEMINI_THINKING_HEADROOM_TOKENS,
      },
    });
    expect(result).toEqual({
      text: '{"title":"Renovação"}',
      model: "gemini-3-flash-001",
      usage: { inputTokens: 90, outputTokens: 10 },
    });
  });

  it("accepts a model written as models/…", async () => {
    const fetch = fakeFetch(json(200, answer()));
    await createGeminiAdapter({ fetch }).generate(
      { ...connection, model: "models/gemini-3-pro" },
      request(),
    );
    expect(String(fetch.mock.calls[0][0])).toContain("/models/gemini-3-pro:generateContent");
  });

  it("skips thought parts and joins the rest", async () => {
    const fetch = fakeFetch(
      json(
        200,
        answer([{ text: "pensando…", thought: true }, { text: '{"title":' }, { text: '"x"}' }]),
      ),
    );
    expect((await createGeminiAdapter({ fetch }).generate(connection, request())).text).toBe(
      '{"title":"x"}',
    );
  });

  it.each([
    ["no key", { apiKey: undefined }, "AUTH"],
    ["no model", { model: "" }, "MODEL_NOT_FOUND"],
  ] as const)("fails with %s before any request", async (_, override, kind) => {
    const fetch = fakeFetch(json(200, answer()));
    await expect(
      createGeminiAdapter({ fetch }).generate({ ...connection, ...override }, request()),
    ).rejects.toMatchObject({ kind });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("Gemini errors", () => {
  it.each([
    [
      400,
      googleError(400, "INVALID_ARGUMENT", { details: [{ reason: "API_KEY_INVALID" }] }),
      "AUTH",
    ],
    [403, googleError(403, "PERMISSION_DENIED"), "AUTH"],
    [404, googleError(404, "NOT_FOUND"), "MODEL_NOT_FOUND"],
    [429, googleError(429, "RESOURCE_EXHAUSTED"), "RATE_LIMITED"],
    [503, googleError(503, "UNAVAILABLE"), "UNREACHABLE"],
    [400, googleError(400, "INVALID_ARGUMENT"), "UNKNOWN"],
  ] as const)("HTTP %i → %s, without copying the message", async (status, body, kind) => {
    const fetch = fakeFetch(json(status, body));
    const error = (await createGeminiAdapter({ fetch })
      .generate(connection, request())
      .catch((e: unknown) => e)) as Error;
    expect(error).toMatchObject({ name: "LlmError", kind, options: { status } });
    expect(error.message).not.toContain("Oi Ana");
  });

  it("passes retry-after on as milliseconds", async () => {
    const fetch = fakeFetch(
      json(429, googleError(429, "RESOURCE_EXHAUSTED"), { "retry-after": "30" }),
    );
    await expect(
      createGeminiAdapter({ fetch }).generate(connection, request()),
    ).rejects.toMatchObject({
      options: { retryAfterMs: 30_000 },
    });
  });

  it("reports a network failure or abort as UNREACHABLE", async () => {
    const failing = vi.fn<typeof globalThis.fetch>(async () => {
      throw new DOMException("aborted", "AbortError");
    });
    await expect(
      createGeminiAdapter({ fetch: failing }).generate(connection, request()),
    ).rejects.toMatchObject({ kind: "UNREACHABLE" });
  });

  it.each([
    ["a blocked prompt", { promptFeedback: { blockReason: "SAFETY" } }],
    ["a safety stop", { candidates: [{ finishReason: "SAFETY" }] }],
    ["a recitation stop", { candidates: [{ finishReason: "RECITATION", content: { parts: [] } }] }],
    ["no candidates", { candidates: [] }],
  ])("treats %s as a non-retryable error", async (_, body) => {
    const fetch = fakeFetch(json(200, body));
    await expect(
      createGeminiAdapter({ fetch }).generate(connection, request()),
    ).rejects.toMatchObject({
      kind: "UNKNOWN",
      retryable: false,
    });
  });
});

describe("registry and gateway", () => {
  it("has an adapter for every provider in the database enum", () => {
    for (const provider of Object.values(LlmProvider)) {
      expect(adapters[provider], provider).toBeDefined();
    }
  });

  it("retries once through the gateway after a truncated answer", async () => {
    const fetch = fakeFetch(
      json(200, {
        ...answer([{ text: '{"tit' }]),
        candidates: [{ content: { parts: [{ text: '{"tit' }] }, finishReason: "MAX_TOKENS" }],
      }),
      json(200, answer()),
    );
    const result = await generateJson(
      {
        connection,
        schema: z.object({ title: z.string() }).strict(),
        schemaName: "thread_analysis",
        prompt: "E-mail: Oi Ana",
        maxOutputTokens: 800,
      },
      {
        adapters: { GEMINI: createGeminiAdapter({ fetch }) },
        log: createLogger({ sink: () => {} }),
      },
    );
    expect(result).toMatchObject({ data: { title: "Renovação" }, attempts: 2 });
  });
});
