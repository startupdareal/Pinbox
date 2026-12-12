import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createLogger } from "../log";
import { createFakeAdapter, type FakeReply } from "./adapters/fake";
import type { LlmCallRow } from "./call-log";
import { kindFromStatus, LlmError } from "./errors";
import {
  defaultTimeoutMs,
  generateJson,
  stripCodeFence,
  type GatewayDeps,
  type GenerateJsonInput,
} from "./gateway";
import type { LlmConnectionConfig } from "./types";

const schema = z
  .object({
    category: z.enum(["NEEDS_REPLY", "GOOD_TO_KNOW"]),
    title: z.string().max(60),
  })
  .strict();

type Answer = z.infer<typeof schema>;

const connection: LlmConnectionConfig = {
  provider: "ANTHROPIC",
  model: "claude-sonnet-5-5",
  apiKey: "sk-ant-api03-FAKEkeyVALUE1234567890",
};

const EMAIL_TEXT = "Oi Ana, segue o contrato confidencial de R$ 2.450.";
const valid = JSON.stringify({ category: "NEEDS_REPLY", title: "Renovação Northwind" });

function setup(replies: FakeReply[]) {
  const adapter = createFakeAdapter(replies);
  const lines: string[] = [];
  const deps: GatewayDeps = {
    adapters: { ANTHROPIC: adapter },
    log: createLogger({ level: "debug", sink: (line) => void lines.push(line) }),
  };
  const run = (overrides: Partial<GenerateJsonInput<Answer>> = {}) =>
    generateJson<Answer>(
      {
        connection,
        schema,
        schemaName: "thread_analysis",
        system: "Você classifica e-mails.",
        prompt: `E-mail:\n${EMAIL_TEXT}`,
        maxOutputTokens: 800,
        ...overrides,
      },
      deps,
    );
  return { adapter, lines, run };
}

describe("generateJson", () => {
  it("returns data that matches the schema", async () => {
    const { run } = setup([valid]);
    const result = await run();
    expect(result.data).toEqual({ category: "NEEDS_REPLY", title: "Renovação Northwind" });
    expect(result).toMatchObject({ model: "fake-model", attempts: 1 });
  });

  it("sends the adapter the prompt, the JSON Schema and the limits", async () => {
    const { adapter, run } = setup([valid]);
    await run();
    const { config, request } = adapter.calls[0];
    expect(config).toBe(connection);
    expect(request).toMatchObject({
      system: "Você classifica e-mails.",
      schemaName: "thread_analysis",
      maxOutputTokens: 800,
      temperature: 0,
    });
    expect(request.prompt).toContain(EMAIL_TEXT);
    expect(request.jsonSchema).toMatchObject({
      type: "object",
      required: ["category", "title"],
      additionalProperties: false,
      properties: { title: { type: "string", maxLength: 60 } },
    });
    expect(request.signal).toBeInstanceOf(AbortSignal);
  });

  it("accepts an answer wrapped in a ```json fence", async () => {
    const { run } = setup(["```json\n" + valid + "\n```"]);
    expect((await run()).data.title).toBe("Renovação Northwind");
  });

  it("retries once when the answer isn't JSON, then succeeds", async () => {
    const { adapter, run } = setup(["Claro! Aqui está:", valid]);
    const result = await run();
    expect(result.attempts).toBe(2);
    expect(adapter.calls[1].request.prompt).toContain("not valid JSON");
  });

  it("retries once when the JSON doesn't match the schema, naming the problem fields", async () => {
    const tooLong = JSON.stringify({ category: "NEEDS_REPLY", title: "x".repeat(80) });
    const { adapter, run } = setup([tooLong, valid]);
    const result = await run();
    expect(result.attempts).toBe(2);
    const retry = adapter.calls[1].request.prompt;
    expect(retry).toContain("- title:");
    expect(retry).toContain(EMAIL_TEXT); // the original prompt is kept
  });

  it("never echoes the model's bad answer back in the retry", async () => {
    const leaky = JSON.stringify({ category: "SECRET_CATEGORY", title: "TÍTULO-VAZADO" });
    const { adapter, run } = setup([leaky, valid]);
    await run();
    const retry = adapter.calls[1].request.prompt;
    expect(retry).not.toContain("SECRET_CATEGORY");
    expect(retry).not.toContain("TÍTULO-VAZADO");
  });

  it("fails with INVALID_OUTPUT after two bad answers (PRD req. 19)", async () => {
    const { adapter, run } = setup(["nope", JSON.stringify({ category: "OTHER" })]);
    await expect(run()).rejects.toMatchObject({ name: "LlmError", kind: "INVALID_OUTPUT" });
    expect(adapter.calls).toHaveLength(2);
  });

  it("adds up token usage across attempts", async () => {
    const { run } = setup(["nope", valid]);
    const { usage } = await run();
    expect(usage.inputTokens).toBeGreaterThan(0);
    expect(usage.outputTokens).toBe("nope".length + valid.length);
  });

  it("passes provider errors through without retrying (the queue retries with backoff)", async () => {
    const { adapter, run } = setup([new LlmError("RATE_LIMITED", "429"), valid]);
    await expect(run()).rejects.toMatchObject({ kind: "RATE_LIMITED", retryable: true });
    expect(adapter.calls).toHaveLength(1);
  });

  it("wraps an unexpected adapter error as UNKNOWN, without its message", async () => {
    const { run } = setup([
      () => {
        throw new Error(`boom with key ${connection.apiKey}`);
      },
    ]);
    const error = await run().catch((e: unknown) => e);
    expect(error).toMatchObject({ kind: "UNKNOWN" });
    expect((error as Error).message).not.toContain(connection.apiKey!);
  });

  it("reports a timeout as UNREACHABLE", async () => {
    const adapter = {
      generate: (_: unknown, request: { signal: AbortSignal }) =>
        new Promise<never>((_, reject) =>
          request.signal.addEventListener("abort", () => reject(request.signal.reason)),
        ),
    };
    const deps: GatewayDeps = {
      adapters: { ANTHROPIC: adapter as never },
      log: createLogger({ sink: () => {} }),
    };
    await expect(
      generateJson(
        { connection, schema, schemaName: "x", prompt: "p", maxOutputTokens: 10, timeoutMs: 20 },
        deps,
      ),
    ).rejects.toMatchObject({ kind: "UNREACHABLE", options: { timedOut: true } });
  });

  it("marks a timeout as timed out even when the adapter calls it unreachable", async () => {
    // Real adapters turn an aborted fetch into "Could not reach the server".
    const adapter = {
      generate: (_: unknown, request: { signal: AbortSignal }) =>
        new Promise<never>((_, reject) =>
          request.signal.addEventListener("abort", () =>
            reject(new LlmError("UNREACHABLE", "Could not reach the server.")),
          ),
        ),
    };
    const deps: GatewayDeps = {
      adapters: { ANTHROPIC: adapter as never },
      log: createLogger({ sink: () => {} }),
    };
    await expect(
      generateJson(
        { connection, schema, schemaName: "x", prompt: "p", maxOutputTokens: 10, timeoutMs: 20 },
        deps,
      ),
    ).rejects.toMatchObject({ kind: "UNREACHABLE", options: { timedOut: true } });
  });

  it("gives local models five minutes and hosted APIs one, by default", () => {
    // A 27B Ollama model took 57 s just to load and answer.
    expect(defaultTimeoutMs("OLLAMA")).toBe(300_000);
    expect(defaultTimeoutMs("OPENAI_COMPATIBLE")).toBe(300_000);
    expect(defaultTimeoutMs("ANTHROPIC")).toBe(60_000);
    expect(defaultTimeoutMs("AZURE_OPENAI")).toBe(60_000);
  });

  it("fails clearly for a provider with no adapter", async () => {
    const { run } = setup([]);
    await expect(run({ connection: { provider: "GEMINI", apiKey: "k" } })).rejects.toMatchObject({
      kind: "UNKNOWN",
      message: "No adapter for provider GEMINI.",
    });
  });

  it("rejects a schema name providers wouldn't accept", async () => {
    const { run } = setup([valid]);
    await expect(run({ schemaName: "thread analysis!" })).rejects.toThrow("Invalid schemaName");
  });

  it("logs the call without the prompt, the answer or the key", async () => {
    const { lines, run } = setup(["nope", valid]);
    await run();
    const text = lines.join("\n");
    expect(text).toContain('"schema":"thread_analysis"');
    expect(text).toContain('"attempt":2');
    for (const secret of [EMAIL_TEXT, "Renovação Northwind", connection.apiKey!, "nope"]) {
      expect(text).not.toContain(secret);
    }
  });
});

describe("generateJson records each provider request (PRD 0002 req. 55; task 2.1)", () => {
  const record = { userId: "u1", threadId: "t1", purpose: "CLASSIFY" } as const;

  function recording(replies: FakeReply[], recordCall?: GatewayDeps["recordCall"]) {
    const rows: LlmCallRow[] = [];
    const lines: string[] = [];
    const deps: GatewayDeps = {
      adapters: { ANTHROPIC: createFakeAdapter(replies) },
      log: createLogger({ level: "debug", sink: (line) => void lines.push(line) }),
      recordCall: recordCall ?? (async (row) => void rows.push(row)),
    };
    const run = (extra: Partial<GenerateJsonInput<Answer>> = {}) =>
      generateJson<Answer>(
        {
          connection,
          schema,
          schemaName: "thread_analysis",
          system: "Você classifica e-mails.",
          prompt: `E-mail:\n${EMAIL_TEXT}`,
          maxOutputTokens: 800,
          record,
          ...extra,
        },
        deps,
      );
    return { rows, lines, run };
  }

  it("writes one row with the provider's counts and the latency", async () => {
    const { rows, run } = recording([valid]);
    await run();
    expect(rows).toEqual([
      {
        ...record,
        provider: "ANTHROPIC",
        model: "fake-model",
        tokensIn: `E-mail:\n${EMAIL_TEXT}`.length,
        tokensOut: valid.length,
        latencyMs: expect.any(Number),
        ok: true,
      },
    ]);
  });

  it("writes a row per attempt: the invalid answer is its own failed row (D44)", async () => {
    const { rows, run } = recording(["nope", valid]);
    await run();
    expect(rows.map((row) => row.ok)).toEqual([false, true]);
  });

  it("estimates tokens as characters ÷ 3 when the provider gives none", async () => {
    const answer = JSON.stringify({ category: "GOOD_TO_KNOW", title: "Aviso" });
    const { rows, run } = recording([() => answer]);
    await run();
    const sent = "Você classifica e-mails.".length + `E-mail:\n${EMAIL_TEXT}`.length;
    expect(rows[0]).toMatchObject({
      tokensIn: Math.ceil(sent / 3),
      tokensOut: Math.ceil(answer.length / 3),
    });
  });

  it("records a provider failure with no tokens, then still throws it", async () => {
    const { rows, run } = recording([new LlmError("RATE_LIMITED", "429")]);
    await expect(run()).rejects.toMatchObject({ kind: "RATE_LIMITED" });
    expect(rows).toEqual([
      expect.objectContaining({ model: "claude-sonnet-5-5", tokensIn: 0, tokensOut: 0, ok: false }),
    ]);
  });

  it("records nothing without a context, and never the prompt or the answer", async () => {
    const { rows, run } = recording([valid]);
    await run({ record: undefined });
    expect(rows).toEqual([]);

    const withContext = recording([valid]);
    await withContext.run();
    const stored = JSON.stringify(withContext.rows);
    expect(stored).not.toContain("Oi Ana");
    expect(stored).not.toContain("Renovação");
  });

  it("still answers when the row can't be written, and logs that", async () => {
    const { lines, run } = recording([valid], async () => {
      throw new Error("database down");
    });
    await expect(run()).resolves.toMatchObject({ data: { title: "Renovação Northwind" } });
    expect(lines.join("\n")).toContain("llm call not recorded");
  });
});

describe("stripCodeFence", () => {
  it.each([
    ['```json\n{"a":1}\n```', '{"a":1}'],
    ['```\n{"a":1}\n```', '{"a":1}'],
    ['  {"a":1}  ', '{"a":1}'],
    ['{"a":"```"}', '{"a":"```"}'],
  ])("%s → %s", (input, expected) => {
    expect(stripCodeFence(input)).toBe(expected);
  });
});

describe("LlmError", () => {
  it.each([
    [401, "AUTH"],
    [403, "AUTH"],
    [404, "MODEL_NOT_FOUND"],
    [429, "RATE_LIMITED"],
    [408, "UNREACHABLE"],
    [503, "UNREACHABLE"],
    [400, "UNKNOWN"],
  ] as const)("HTTP %i → %s", (status, kind) => {
    expect(kindFromStatus(status)).toBe(kind);
  });

  it("says which errors are worth retrying and which break the connection", () => {
    const of = (kind: LlmError["kind"]) => new LlmError(kind, "x");
    expect(["RATE_LIMITED", "UNREACHABLE"].map((k) => of(k as never).retryable)).toEqual([
      true,
      true,
    ]);
    expect(of("AUTH").retryable).toBe(false);
    expect(of("AUTH").breaksConnection).toBe(true);
    expect(of("MODEL_NOT_FOUND").breaksConnection).toBe(true);
    expect(of("INVALID_OUTPUT").breaksConnection).toBe(false);
  });
});
