import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { llmAddressMessage, llmErrorMessage, llmFieldMessage, llmTimeoutMessage } from "@/lib/copy";
import { createSecretBox } from "../crypto/encryption";
import { createStaticKeyProvider } from "../crypto/key-provider";
import { createLogger } from "../log";
import { createFakeAdapter, type FakeReply } from "./adapters/fake";
import {
  apiKeyContext,
  getConnectionView,
  loadConnectionConfig,
  saveConnection,
  testConnection,
  type ConnectionDeps,
} from "./connection";
import { LlmError } from "./errors";
import { generateJson } from "./gateway";
import type { LlmAdapter, LlmConnectionConfig } from "./types";

const USER = "0193a000-0000-7000-8000-000000000001";
const KEY = "sk-ant-api03-FAKEkeyVALUE1234567890wxyz";
const box = createSecretBox(createStaticKeyProvider([{ id: "k1", key: randomBytes(32) }], "k1"));
const OK = JSON.stringify({ ok: true });

type Row = Record<string, unknown> & { userId: string };
let row: Row | null;
let writes: Record<string, unknown>[];
let logLines: string[];

const fakeDb = {
  llmConnection: {
    findUnique: async ({ select }: { select?: Record<string, boolean> }) => {
      if (!row) return null;
      if (!select) return { ...row };
      return Object.fromEntries(Object.keys(select).map((k) => [k, row![k] ?? null]));
    },
    upsert: async ({ create, update }: { create: Row; update: Record<string, unknown> }) => {
      writes.push(row ? update : create);
      row = row ? { ...row, ...update } : { ...create };
      return row;
    },
  },
} as unknown as Pick<PrismaClient, "llmConnection">;

/** Deps whose gateway uses one scripted adapter for every provider, recording configs. */
function deps(replies: FakeReply[], overrides: Partial<ConnectionDeps> = {}) {
  const fake = createFakeAdapter(replies, "served-model");
  const seen: LlmConnectionConfig[] = [];
  const adapter: LlmAdapter = {
    generate: (config, request) => {
      seen.push(config);
      return fake.generate(config, request);
    },
  };
  const all = {
    ANTHROPIC: adapter,
    OPENAI: adapter,
    GEMINI: adapter,
    AZURE_OPENAI: adapter,
    OLLAMA: adapter,
    OPENAI_COMPATIBLE: adapter,
  };
  const log = createLogger({ level: "debug", sink: (line) => void logLines.push(line) });
  const d: ConnectionDeps = {
    db: fakeDb,
    box,
    generate: (input) => generateJson(input, { adapters: all, log }),
    allowPrivateHosts: false,
    resolve: async () => [{ address: "93.184.216.34" }],
    now: () => new Date("2026-12-09T12:00:00Z"),
    log,
    ...overrides,
  };
  return { d, seen, fake };
}

const anthropic = { provider: "ANTHROPIC", model: "claude-opus-5-5", apiKey: KEY };

beforeEach(() => {
  row = null;
  writes = [];
  logLines = [];
});

describe("testConnection", () => {
  it("passes when the model answers the test schema", async () => {
    const { d, seen } = deps([OK]);
    expect(await testConnection(USER, anthropic, d)).toEqual({ ok: true, model: "served-model" });
    expect(seen[0]).toEqual({
      provider: "ANTHROPIC",
      model: "claude-opus-5-5",
      baseUrl: undefined,
      deployment: undefined,
      apiKey: KEY,
    });
    expect(writes).toEqual([]); // testing never saves
  });

  it.each([
    ["AUTH", new LlmError("AUTH", "401")],
    ["MODEL_NOT_FOUND", new LlmError("MODEL_NOT_FOUND", "404")],
    ["RATE_LIMITED", new LlmError("RATE_LIMITED", "429")],
    ["UNREACHABLE", new LlmError("UNREACHABLE", "net")],
  ] as const)("explains %s in plain pt-BR (D8)", async (kind, error) => {
    const { d } = deps([error]);
    expect(await testConnection(USER, anthropic, d)).toEqual({
      ok: false,
      kind,
      message: llmErrorMessage[kind],
    });
  });

  it("says a timed-out test was too slow, not unreachable", async () => {
    const { d } = deps([new LlmError("UNREACHABLE", "timeout", { timedOut: true })]);
    expect(await testConnection(USER, anthropic, d)).toEqual({
      ok: false,
      kind: "UNREACHABLE",
      message: llmTimeoutMessage,
    });
  });

  it("reports two unusable answers as INVALID_OUTPUT", async () => {
    const { d } = deps(["Olá!", "{}"]);
    expect(await testConnection(USER, anthropic, d)).toMatchObject({
      ok: false,
      kind: "INVALID_OUTPUT",
    });
  });

  it.each([
    [
      "ANTHROPIC without model or key",
      { provider: "ANTHROPIC" },
      { model: llmFieldMessage.model, apiKey: llmFieldMessage.apiKey },
    ],
    [
      "Azure without address, deployment or key",
      { provider: "AZURE_OPENAI" },
      {
        baseUrl: llmFieldMessage.baseUrl,
        deployment: llmFieldMessage.deployment,
        apiKey: llmFieldMessage.apiKey,
      },
    ],
    [
      "a custom server without address or model",
      { provider: "OPENAI_COMPATIBLE" },
      { baseUrl: llmFieldMessage.baseUrl, model: llmFieldMessage.model },
    ],
    [
      "Ollama without a model (key and address optional)",
      { provider: "OLLAMA", model: "  " },
      { model: llmFieldMessage.model },
    ],
  ])("lists missing fields for %s, without calling the model", async (_, input, fieldErrors) => {
    const { d, fake } = deps([OK]);
    expect(await testConnection(USER, input, d)).toEqual({ ok: false, fieldErrors });
    expect(fake.calls).toHaveLength(0);
  });

  it("rejects an unknown provider", async () => {
    const { d } = deps([OK]);
    expect(await testConnection(USER, { provider: "SKYNET" }, d)).toEqual({
      ok: false,
      fieldErrors: { provider: llmFieldMessage.invalid },
    });
  });

  it("refuses a private address before calling the model", async () => {
    const { d, fake } = deps([OK], { resolve: async () => [{ address: "10.0.0.7" }] });
    const result = await testConnection(
      USER,
      { provider: "OPENAI_COMPATIBLE", baseUrl: "http://llm.corp/v1", model: "m" },
      d,
    );
    expect(result).toEqual({
      ok: false,
      kind: "UNREACHABLE",
      message: llmAddressMessage.PRIVATE_ADDRESS,
    });
    expect(fake.calls).toHaveLength(0);
  });

  it("allows a private address when LLM_ALLOW_PRIVATE_HOSTS is on", async () => {
    const { d } = deps([OK], { allowPrivateHosts: true });
    expect(
      await testConnection(
        USER,
        { provider: "OLLAMA", baseUrl: "http://localhost:11434", model: "llama3.1" },
        d,
      ),
    ).toMatchObject({ ok: true });
  });

  it("sends only the fields the provider uses", async () => {
    const { d, seen } = deps([OK]);
    await testConnection(
      USER,
      {
        provider: "AZURE_OPENAI",
        baseUrl: "https://x.openai.azure.com",
        deployment: "dep",
        model: "ignored",
        apiKey: "k",
      },
      d,
    );
    expect(seen[0]).toEqual({
      provider: "AZURE_OPENAI",
      model: undefined,
      baseUrl: "https://x.openai.azure.com",
      deployment: "dep",
      apiKey: "k",
    });
  });
});

describe("saveConnection", () => {
  it("saves after a passing test, with the key encrypted and only its last 4 in clear", async () => {
    const { d } = deps([OK]);
    expect(await saveConnection(USER, anthropic, d)).toEqual({ ok: true, model: "served-model" });

    expect(row).toMatchObject({
      userId: USER,
      provider: "ANTHROPIC",
      model: "claude-opus-5-5",
      baseUrl: null,
      deployment: null,
      apiKeyLast4: "wxyz",
      status: "CONNECTED",
      lastError: null,
      lastCheckedAt: new Date("2026-12-09T12:00:00Z"),
    });
    expect(await box.decrypt(row!.apiKeyEnc as string, apiKeyContext(USER))).toBe(KEY);
    expect(JSON.stringify(writes)).not.toContain(KEY);
  });

  it("saves nothing when the test fails", async () => {
    const { d } = deps([new LlmError("AUTH", "401")]);
    expect(await saveConnection(USER, anthropic, d)).toMatchObject({ ok: false, kind: "AUTH" });
    expect(writes).toEqual([]);
  });

  it("keeps the stored key when the field is left empty, for the same provider", async () => {
    await saveConnection(USER, anthropic, deps([OK]).d);
    const { d, seen } = deps([OK]);
    expect(
      await saveConnection(
        USER,
        { provider: "ANTHROPIC", model: "claude-sonnet-5-5", apiKey: "" },
        d,
      ),
    ).toMatchObject({ ok: true });
    expect(seen[0].apiKey).toBe(KEY);
    expect(row).toMatchObject({ model: "claude-sonnet-5-5", apiKeyLast4: "wxyz" });
  });

  it("replaces the key when a new one is given", async () => {
    await saveConnection(USER, anthropic, deps([OK]).d);
    await saveConnection(USER, { ...anthropic, apiKey: "sk-ant-NEW-0000" }, deps([OK]).d);
    expect(row!.apiKeyLast4).toBe("0000");
    expect(await box.decrypt(row!.apiKeyEnc as string, apiKeyContext(USER))).toBe(
      "sk-ant-NEW-0000",
    );
  });

  it("asks for a new key when the provider changes", async () => {
    await saveConnection(USER, anthropic, deps([OK]).d);
    const { d } = deps([OK]);
    expect(await saveConnection(USER, { provider: "OPENAI", model: "gpt-5" }, d)).toEqual({
      ok: false,
      fieldErrors: { apiKey: llmFieldMessage.apiKey },
    });
  });

  it("clears the key for a keyless Ollama connection", async () => {
    await saveConnection(USER, anthropic, deps([OK]).d);
    await saveConnection(
      USER,
      { provider: "OLLAMA", model: "llama3.1" },
      deps([OK], { allowPrivateHosts: true }).d,
    );
    expect(row).toMatchObject({ provider: "OLLAMA", apiKeyEnc: null, apiKeyLast4: null });
  });

  it("logs the provider's reason for a failed test (fixed prompt), but not on real calls", async () => {
    const reason = "invalid_request_error: Your credit balance is too low";
    await testConnection(
      USER,
      anthropic,
      deps([new LlmError("UNKNOWN", "400", { status: 400, providerReason: reason })]).d,
    );
    const failed = logLines.filter((l) => l.includes("llm connection test failed"));
    expect(failed).toHaveLength(1);
    expect(failed[0]).toContain("credit balance is too low");
    // The gateway's own failure line (used by every call) keeps only name, message, stack.
    const call = logLines.find((l) => l.includes("llm call failed"));
    expect(call).toBeDefined();
    expect(call).not.toContain("credit balance");
  });

  it("logs the save and failures without the key", async () => {
    await saveConnection(USER, anthropic, deps([OK]).d);
    await testConnection(USER, anthropic, deps([new LlmError("AUTH", "401")]).d);
    expect(logLines.join("\n")).not.toContain(KEY);
    expect(logLines.some((l) => l.includes("llm connection saved"))).toBe(true);
  });
});

describe("reading the connection", () => {
  it("shows the Settings page everything except the key", async () => {
    await saveConnection(USER, anthropic, deps([OK]).d);
    const view = await getConnectionView(USER, { db: fakeDb });
    expect(view).toEqual({
      provider: "ANTHROPIC",
      model: "claude-opus-5-5",
      baseUrl: null,
      deployment: null,
      apiKeyLast4: "wxyz",
      status: "CONNECTED",
      lastError: null,
      lastErrorMessage: null,
      lastCheckedAt: new Date("2026-12-09T12:00:00Z"),
    });
    expect(JSON.stringify(view)).not.toContain(KEY);
  });

  it("gives the plain reason for a connection in Erro", async () => {
    row = { userId: USER, provider: "ANTHROPIC", status: "ERROR", lastError: "AUTH" };
    expect((await getConnectionView(USER, { db: fakeDb }))!.lastErrorMessage).toBe(
      llmErrorMessage.AUTH,
    );
  });

  it("decrypts the config for the worker, only while connected", async () => {
    await saveConnection(USER, anthropic, deps([OK]).d);
    expect(await loadConnectionConfig(USER, { db: fakeDb, box })).toEqual({
      provider: "ANTHROPIC",
      model: "claude-opus-5-5",
      baseUrl: undefined,
      deployment: undefined,
      apiKey: KEY,
    });
    row!.status = "ERROR";
    expect(await loadConnectionConfig(USER, { db: fakeDb, box })).toBeNull();
  });

  it("returns null when there's no connection, or its key no longer decrypts", async () => {
    expect(await loadConnectionConfig(USER, { db: fakeDb, box })).toBeNull();
    await saveConnection(USER, anthropic, deps([OK]).d);
    const otherBox = createSecretBox(
      createStaticKeyProvider([{ id: "k1", key: randomBytes(32) }], "k1"),
    );
    expect(await loadConnectionConfig(USER, { db: fakeDb, box: otherBox })).toBeNull();
  });
});
