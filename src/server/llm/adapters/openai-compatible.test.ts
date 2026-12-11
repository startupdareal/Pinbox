import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createLogger } from "../../log";
import { generateJson } from "../gateway";
import type { AdapterRequest, LlmConnectionConfig } from "../types";
import {
  AZURE_API_VERSION,
  COMPAT_THINKING_HEADROOM_TOKENS,
  createOpenAiCompatibleAdapter,
  endpointFor,
  networkErrorCode,
} from "./openai-compatible";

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

function completion(content: string | null = '{"title":"Renovação"}', extra: object = {}) {
  return {
    model: "served-model",
    choices: [{ finish_reason: "stop", message: { role: "assistant", content, ...extra } }],
    usage: { prompt_tokens: 100, completion_tokens: 12 },
  };
}

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function fakeFetch(...responses: Response[]) {
  return vi.fn<typeof fetch>(async () => {
    const next = responses.shift();
    if (!next) throw new Error("no response left");
    return next;
  });
}

function sent(fetch: ReturnType<typeof fakeFetch>, index = 0) {
  const [url, init] = fetch.mock.calls[index];
  return {
    url: String(url),
    headers: init!.headers as Record<string, string>,
    body: JSON.parse(String(init!.body)),
    init: init!,
  };
}

const openai: LlmConnectionConfig = {
  provider: "OPENAI",
  model: "gpt-5",
  apiKey: "sk-proj-FAKE123",
};
const azure: LlmConnectionConfig = {
  provider: "AZURE_OPENAI",
  baseUrl: "https://minha-empresa.openai.azure.com/",
  deployment: "pinbox-gpt",
  apiKey: "azure-FAKE-key",
};
const ollama: LlmConnectionConfig = { provider: "OLLAMA", model: "llama3.1" };
const custom: LlmConnectionConfig = {
  provider: "OPENAI_COMPATIBLE",
  baseUrl: "https://llm.example.com/v1",
  model: "qwen3",
  apiKey: "custom-FAKE",
};

describe("endpoints", () => {
  it("OpenAI: fixed address, bearer key, model in the body", () => {
    expect(endpointFor("OPENAI", openai)).toEqual({
      url: "https://api.openai.com/v1/chat/completions",
      headers: { authorization: "Bearer sk-proj-FAKE123" },
      model: "gpt-5",
    });
  });

  it("Azure: deployment in the path, api-version, api-key header, no model", () => {
    expect(endpointFor("AZURE_OPENAI", azure)).toEqual({
      url: `https://minha-empresa.openai.azure.com/openai/deployments/pinbox-gpt/chat/completions?api-version=${AZURE_API_VERSION}`,
      headers: { "api-key": "azure-FAKE-key" },
    });
  });

  it.each([
    [undefined, "http://localhost:11434/v1/chat/completions"],
    ["http://gpu-box:11434", "http://gpu-box:11434/v1/chat/completions"],
    ["http://gpu-box:11434/", "http://gpu-box:11434/v1/chat/completions"],
    ["http://gpu-box:11434/v1", "http://gpu-box:11434/v1/chat/completions"],
  ])("Ollama at %s → %s, no key needed", (baseUrl, url) => {
    expect(endpointFor("OLLAMA", { ...ollama, baseUrl })).toEqual({
      url,
      headers: {},
      model: "llama3.1",
    });
  });

  it("custom server: the user's API root + /chat/completions", () => {
    expect(endpointFor("OPENAI_COMPATIBLE", custom).url).toBe(
      "https://llm.example.com/v1/chat/completions",
    );
    expect(
      endpointFor("OPENAI_COMPATIBLE", { ...custom, baseUrl: "https://llm.example.com/v1/" }).url,
    ).toBe("https://llm.example.com/v1/chat/completions");
  });

  it.each([
    ["OpenAI without a key", "OPENAI", { ...openai, apiKey: undefined }, "AUTH"],
    ["OpenAI without a model", "OPENAI", { ...openai, model: " " }, "MODEL_NOT_FOUND"],
    ["Azure without a deployment", "AZURE_OPENAI", { ...azure, deployment: "" }, "MODEL_NOT_FOUND"],
    ["Azure without an address", "AZURE_OPENAI", { ...azure, baseUrl: undefined }, "UNREACHABLE"],
    [
      "a custom server without an address",
      "OPENAI_COMPATIBLE",
      { ...custom, baseUrl: "" },
      "UNREACHABLE",
    ],
    [
      "a non-http address",
      "OPENAI_COMPATIBLE",
      { ...custom, baseUrl: "file:///etc/passwd" },
      "UNREACHABLE",
    ],
    [
      "an address with a password",
      "OPENAI_COMPATIBLE",
      { ...custom, baseUrl: "https://u:p@llm.example.com/v1" },
      "UNREACHABLE",
    ],
  ] as const)("rejects %s before any request", (_, provider, config, kind) => {
    expect(() => endpointFor(provider, config)).toThrow(expect.objectContaining({ kind }));
  });
});

describe("requests", () => {
  it("OpenAI: json_schema output, max_completion_tokens, no temperature", async () => {
    const fetch = fakeFetch(json(200, completion()));
    const result = await createOpenAiCompatibleAdapter("OPENAI", { fetch }).generate(
      openai,
      request(),
    );

    const { body, headers, init } = sent(fetch);
    expect(body).toEqual({
      model: "gpt-5",
      messages: [
        { role: "system", content: "Você classifica e-mails." },
        { role: "user", content: "E-mail: Oi Ana" },
      ],
      max_completion_tokens: 800 + COMPAT_THINKING_HEADROOM_TOKENS,
      response_format: {
        type: "json_schema",
        json_schema: { name: "thread_analysis", schema: jsonSchema, strict: false },
      },
    });
    expect(headers["content-type"]).toBe("application/json");
    expect(init.redirect).toBe("error");
    expect(result).toEqual({
      text: '{"title":"Renovação"}',
      model: "served-model",
      usage: { inputTokens: 100, outputTokens: 12 },
    });
  });

  it("Ollama and custom servers: classic max_tokens and temperature", async () => {
    const fetch = fakeFetch(json(200, completion()));
    await createOpenAiCompatibleAdapter("OLLAMA", { fetch }).generate(ollama, request());
    const { body } = sent(fetch);
    expect(body).toMatchObject({
      model: "llama3.1",
      max_tokens: 800 + COMPAT_THINKING_HEADROOM_TOKENS,
      temperature: 0,
    });
    expect(body).not.toHaveProperty("max_completion_tokens");
  });

  it("Azure: no model in the body", async () => {
    const fetch = fakeFetch(json(200, completion()));
    await createOpenAiCompatibleAdapter("AZURE_OPENAI", { fetch }).generate(azure, request());
    expect(sent(fetch).body).not.toHaveProperty("model");
  });

  it("falls back to JSON mode, with the schema in the prompt, when a server rejects json_schema", async () => {
    const fetch = fakeFetch(
      json(400, { error: { message: "response_format.type 'json_schema' is not supported" } }),
      json(200, completion()),
    );
    const result = await createOpenAiCompatibleAdapter("OPENAI_COMPATIBLE", { fetch }).generate(
      custom,
      request(),
    );
    expect(result.text).toBe('{"title":"Renovação"}');
    const retry = sent(fetch, 1).body;
    expect(retry.response_format).toEqual({ type: "json_object" });
    expect(retry.messages[0].content).toContain('"required":["title"]');
    expect(retry.messages[0].content).toContain("Você classifica e-mails.");
  });

  it("doesn't fall back for OpenAI itself: a 400 there is a real error", async () => {
    const fetch = fakeFetch(json(400, { error: { message: "Invalid response_format" } }));
    await expect(
      createOpenAiCompatibleAdapter("OPENAI", { fetch }).generate(openai, request()),
    ).rejects.toMatchObject({ kind: "UNKNOWN", options: { status: 400 } });
    expect(fetch).toHaveBeenCalledOnce();
  });
});

describe("errors", () => {
  it.each([
    ["OPENAI", 401, { error: { code: "invalid_api_key" } }, "AUTH"],
    ["OPENAI", 404, { error: { code: "model_not_found" } }, "MODEL_NOT_FOUND"],
    ["OPENAI", 429, { error: { code: "rate_limit_exceeded" } }, "RATE_LIMITED"],
    ["OPENAI", 503, { error: { message: "overloaded" } }, "UNREACHABLE"],
    ["AZURE_OPENAI", 404, { error: { code: "DeploymentNotFound" } }, "MODEL_NOT_FOUND"],
    [
      "OLLAMA",
      404,
      { error: { message: 'model "llama9" not found, try pulling it first' } },
      "MODEL_NOT_FOUND",
    ],
    ["OPENAI_COMPATIBLE", 404, "<html>Not Found</html>", "UNREACHABLE"],
  ] as const)("%s HTTP %i → %s", async (provider, status, body, kind) => {
    const configs = {
      OPENAI: openai,
      AZURE_OPENAI: azure,
      OLLAMA: ollama,
      OPENAI_COMPATIBLE: custom,
    };
    const fetch = fakeFetch(json(status, body));
    const error = await createOpenAiCompatibleAdapter(provider, { fetch })
      .generate(configs[provider], request())
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ name: "LlmError", kind, options: { status } });
  });

  it("never copies the server's error text, which can echo the prompt", async () => {
    const fetch = fakeFetch(json(400, { error: { message: "bad input near: E-mail: Oi Ana" } }));
    const error = (await createOpenAiCompatibleAdapter("OPENAI", { fetch })
      .generate(openai, request())
      .catch((e: unknown) => e)) as Error;
    expect(error.message).not.toContain("Oi Ana");
  });

  it("passes retry-after on as milliseconds", async () => {
    const fetch = fakeFetch(json(429, { error: {} }, { "retry-after": "7" }));
    await expect(
      createOpenAiCompatibleAdapter("OPENAI", { fetch }).generate(openai, request()),
    ).rejects.toMatchObject({ kind: "RATE_LIMITED", options: { retryAfterMs: 7000 } });
  });

  it.each([
    ["a network failure", new TypeError("fetch failed")],
    [
      "a refused redirect",
      new TypeError("fetch failed", { cause: new Error("unexpected redirect") }),
    ],
    ["an abort", new DOMException("aborted", "AbortError")],
  ])("reports %s as UNREACHABLE", async (_, thrown) => {
    const failing = vi.fn<typeof globalThis.fetch>(async () => {
      throw thrown;
    });
    await expect(
      createOpenAiCompatibleAdapter("OLLAMA", { fetch: failing }).generate(ollama, request()),
    ).rejects.toMatchObject({ kind: "UNREACHABLE" });
  });

  it("names the network error's code in the log message, and nothing else", async () => {
    const refused = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:11434"), {
      code: "ECONNREFUSED",
    });
    const failing = vi.fn<typeof globalThis.fetch>(async () => {
      throw new TypeError("fetch failed", { cause: refused });
    });
    await expect(
      createOpenAiCompatibleAdapter("OLLAMA", { fetch: failing }).generate(ollama, request()),
    ).rejects.toMatchObject({ message: "Could not reach the OLLAMA server (ECONNREFUSED)." });
  });

  it("reads only well-formed codes from an error chain", () => {
    expect(networkErrorCode({ cause: { cause: { code: "UND_ERR_SOCKET" } } })).toBe(
      "UND_ERR_SOCKET",
    );
    expect(networkErrorCode({ code: "some text that could echo a prompt" })).toBeUndefined();
    expect(networkErrorCode(new Error("x"))).toBeUndefined();
  });

  it.each([
    ["a refusal", completion(null, { refusal: "I can't help with that." })],
    [
      "a content filter stop",
      { choices: [{ finish_reason: "content_filter", message: { content: null } }] },
    ],
    ["no choices", { choices: [] }],
  ])("treats %s as a non-retryable error", async (_, body) => {
    const fetch = fakeFetch(json(200, body));
    await expect(
      createOpenAiCompatibleAdapter("OPENAI", { fetch }).generate(openai, request()),
    ).rejects.toMatchObject({ kind: "UNKNOWN", retryable: false });
  });

  it("treats a non-JSON success body as UNKNOWN", async () => {
    const fetch = fakeFetch(new Response("<html>proxy page</html>", { status: 200 }));
    await expect(
      createOpenAiCompatibleAdapter("OPENAI_COMPATIBLE", { fetch }).generate(custom, request()),
    ).rejects.toMatchObject({ kind: "UNKNOWN" });
  });
});

describe("through the gateway", () => {
  it("validates the answer and retries once after a truncated one", async () => {
    const fetch = fakeFetch(
      json(200, {
        ...completion('{"tit'),
        choices: [{ finish_reason: "length", message: { content: '{"tit' } }],
      }),
      json(200, completion()),
    );
    const result = await generateJson(
      {
        connection: ollama,
        schema: z.object({ title: z.string() }).strict(),
        schemaName: "thread_analysis",
        prompt: "E-mail: Oi Ana",
        maxOutputTokens: 800,
      },
      {
        adapters: { OLLAMA: createOpenAiCompatibleAdapter("OLLAMA", { fetch }) },
        log: createLogger({ sink: () => {} }),
      },
    );
    expect(result).toMatchObject({ data: { title: "Renovação" }, attempts: 2 });
  });
});
