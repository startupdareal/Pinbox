import { randomBytes } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { createSecretBox } from "@/server/crypto/encryption";
import { createStaticKeyProvider } from "@/server/crypto/key-provider";
import { createLogger } from "@/server/log";
import { createFakeAdapter, type FakeReply } from "@/server/llm/adapters/fake";
import { getConnectionView, saveConnection } from "@/server/llm/connection";
import { LlmError } from "@/server/llm/errors";
import { llmCallRecorder } from "@/server/llm/call-log";
import { generateJson } from "@/server/llm/gateway";
import { generateForUser, LlmNotConnectedError, type UserLlmDeps } from "@/server/llm/user-llm";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
const box = createSecretBox(createStaticKeyProvider([{ id: "k1", key: randomBytes(32) }], "k1"));
const KEY = "sk-ant-api03-FAKEhealthKEY-1234";
const OK = JSON.stringify({ ok: true });
let lines: string[];

beforeEach(async () => {
  await resetTestDb(db);
  lines = [];
});
afterAll(() => db.$disconnect());

function gateway(replies: FakeReply[]) {
  const adapter = createFakeAdapter(replies);
  const log = createLogger({ level: "debug", sink: (line) => void lines.push(line) });
  return {
    adapter,
    generate: ((input) =>
      generateJson(input, {
        adapters: { ANTHROPIC: adapter },
        log,
        recordCall: llmCallRecorder(db),
      })) as typeof generateJson,
    log,
  };
}

async function connectedUser() {
  const user = await db.user.create({ data: { email: "ana@empresa.com.br" } });
  const { generate, log } = gateway([OK]);
  await saveConnection(
    user.id,
    { provider: "ANTHROPIC", model: "claude-opus-5-5", apiKey: KEY },
    { db, box, generate, allowPrivateHosts: false, now: () => new Date(), log },
  );
  return user.id;
}

function deps(
  replies: FakeReply[],
): UserLlmDeps & { adapter: ReturnType<typeof createFakeAdapter> } {
  const { adapter, generate, log } = gateway(replies);
  return { db, box, generate, now: () => new Date("2026-12-10T09:00:00Z"), log, adapter };
}

const call = (userId: string, d: UserLlmDeps) =>
  generateForUser(
    userId,
    {
      schema: z.object({ title: z.string() }),
      schemaName: "thread_analysis",
      prompt: "E-mail: Oi Ana",
      maxOutputTokens: 100,
      purpose: "CLASSIFY",
    },
    d,
  );

describe("LlmCall rows (PRD 0002 req. 55; task 2.2)", () => {
  const rows = (userId: string) =>
    db.llmCall.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      select: { purpose: true, threadId: true, provider: true, model: true, ok: true },
    });

  it("records the connection test as TEST, and a job's call with its purpose", async () => {
    const userId = await connectedUser();
    expect(await rows(userId)).toEqual([
      { purpose: "TEST", threadId: null, provider: "ANTHROPIC", model: "fake-model", ok: true },
    ]);
    await call(userId, deps([JSON.stringify({ title: "Renovação" })]));
    expect((await rows(userId)).map((row) => row.purpose)).toEqual(["TEST", "CLASSIFY"]);
  });

  it("ties a call to its thread, and keeps the row if the thread goes", async () => {
    const userId = await connectedUser();
    const at = new Date("2026-12-10T08:00:00Z");
    const thread = await db.thread.create({
      data: {
        userId,
        gmailThreadId: "g1",
        subject: "S",
        messageCount: 1,
        firstMessageAt: at,
        lastMessageAt: at,
      },
    });
    await generateForUser(
      userId,
      {
        schema: z.object({ title: z.string() }),
        schemaName: "thread_analysis",
        prompt: "E-mail: Oi Ana",
        maxOutputTokens: 100,
        purpose: "CLASSIFY",
        threadId: thread.id,
      },
      deps([JSON.stringify({ title: "Renovação" })]),
    );
    expect((await rows(userId)).at(-1)).toMatchObject({ threadId: thread.id });
    await db.thread.delete({ where: { id: thread.id } });
    expect(await db.llmCall.count({ where: { userId } })).toBe(2);
  });
});

describe("generateForUser", () => {
  it("calls the LLM with the user's saved, decrypted connection", async () => {
    const userId = await connectedUser();
    const d = deps([JSON.stringify({ title: "Renovação" })]);
    expect((await call(userId, d)).data).toEqual({ title: "Renovação" });
    expect(d.adapter.calls[0].config).toEqual({
      provider: "ANTHROPIC",
      model: "claude-opus-5-5",
      baseUrl: undefined,
      deployment: undefined,
      apiKey: KEY,
    });
  });

  it.each(["AUTH", "MODEL_NOT_FOUND"] as const)(
    "marks the connection Erro on %s, with the reason Settings shows",
    async (kind) => {
      const userId = await connectedUser();
      await expect(call(userId, deps([new LlmError(kind, "x")]))).rejects.toMatchObject({ kind });

      const view = await getConnectionView(userId, { db });
      expect(view).toMatchObject({ status: "ERROR", lastError: kind });
      expect(view!.lastErrorMessage).toBeTruthy();
      expect(lines.some((l) => l.includes("llm connection marked as error"))).toBe(true);
      expect(lines.join("\n")).not.toContain(KEY);
    },
  );

  it.each(["RATE_LIMITED", "UNREACHABLE", "UNKNOWN"] as const)(
    "leaves the connection alone on %s (the queue retries)",
    async (kind) => {
      const userId = await connectedUser();
      await expect(call(userId, deps([new LlmError(kind, "x")]))).rejects.toMatchObject({ kind });
      expect((await getConnectionView(userId, { db }))!.status).toBe("CONNECTED");
    },
  );

  it("leaves the connection alone after two invalid answers", async () => {
    const userId = await connectedUser();
    await expect(call(userId, deps(["nope", "still nope"]))).rejects.toMatchObject({
      kind: "INVALID_OUTPUT",
    });
    expect((await getConnectionView(userId, { db }))!.status).toBe("CONNECTED");
  });

  it("stops calling the LLM once the connection is in Erro", async () => {
    const userId = await connectedUser();
    await call(userId, deps([new LlmError("AUTH", "x")])).catch(() => {});
    const d = deps([OK]);
    await expect(call(userId, d)).rejects.toBeInstanceOf(LlmNotConnectedError);
    expect(d.adapter.calls).toHaveLength(0);
  });

  it("refuses users without a connection, without calling anything", async () => {
    const user = await db.user.create({ data: { email: "sem@ia.com" } });
    await expect(call(user.id, deps([OK]))).rejects.toBeInstanceOf(LlmNotConnectedError);
  });

  it("doesn't mark a connection the user re-saved while the failing call was running", async () => {
    const userId = await connectedUser();
    // The failing call reads the old connection; before it fails, the user saves a new key.
    const slow: UserLlmDeps = {
      ...deps([]),
      generate: (async () => {
        const { generate, log } = gateway([OK]);
        await saveConnection(
          userId,
          { provider: "ANTHROPIC", model: "claude-opus-5-5", apiKey: "sk-ant-NEW-KEY-5678" },
          { db, box, generate, allowPrivateHosts: false, now: () => new Date(), log },
        );
        throw new LlmError("AUTH", "old key rejected");
      }) as typeof generateJson,
    };
    await expect(call(userId, slow)).rejects.toMatchObject({ kind: "AUTH" });

    const view = await getConnectionView(userId, { db });
    expect(view).toMatchObject({ status: "CONNECTED", apiKeyLast4: "5678" });
  });

  it("treats an unreadable stored key as a broken connection", async () => {
    const userId = await connectedUser();
    const otherBox = createSecretBox(
      createStaticKeyProvider([{ id: "k1", key: randomBytes(32) }], "k1"),
    );
    const d = { ...deps([OK]), box: otherBox };
    await expect(call(userId, d)).rejects.toBeInstanceOf(LlmNotConnectedError);
    expect(d.adapter.calls).toHaveLength(0);
    expect(await getConnectionView(userId, { db })).toMatchObject({
      status: "ERROR",
      lastError: "AUTH",
    });
  });
});
