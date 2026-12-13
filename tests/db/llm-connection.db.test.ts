import { randomBytes } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createSecretBox } from "@/server/crypto/encryption";
import { createStaticKeyProvider } from "@/server/crypto/key-provider";
import { createLogger } from "@/server/log";
import { createFakeAdapter } from "@/server/llm/adapters/fake";
import { loadConnectionConfig, saveConnection } from "@/server/llm/connection";
import { generateJson } from "@/server/llm/gateway";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
const box = createSecretBox(createStaticKeyProvider([{ id: "k1", key: randomBytes(32) }], "k1"));
const KEY = "sk-ant-api03-FAKEdbTESTkey-9876";
const log = createLogger({ sink: () => {} });

beforeEach(() => resetTestDb(db));
afterAll(() => db.$disconnect());

describe("LLM connection on Postgres", () => {
  it("stores the key only encrypted, and reads it back for the worker", async () => {
    const user = await db.user.create({ data: { email: "ana@empresa.com.br" } });
    const adapter = createFakeAdapter([JSON.stringify({ ok: true })]);
    const result = await saveConnection(
      user.id,
      { provider: "ANTHROPIC", model: "claude-opus-5-5", apiKey: KEY },
      {
        db,
        box,
        generate: (input) => generateJson(input, { adapters: { ANTHROPIC: adapter }, log }),
        allowPrivateHosts: false,
        now: () => new Date(),
        log,
      },
    );
    expect(result).toMatchObject({ ok: true });

    const rows = await db.$queryRaw<Record<string, unknown>[]>`SELECT * FROM llm_connections`;
    expect(JSON.stringify(rows)).not.toContain(KEY);
    expect(rows[0]).toMatchObject({ api_key_last4: "9876", status: "CONNECTED" });

    expect((await loadConnectionConfig(user.id, { db, box }))?.apiKey).toBe(KEY);
  });

  it("writes AI_CONNECTED for the admin funnel the first time only (PRD 0006, D134)", async () => {
    const user = await db.user.create({ data: { email: "ana@empresa.com.br" } });
    const save = () =>
      saveConnection(
        user.id,
        { provider: "ANTHROPIC", model: "claude-opus-5-5", apiKey: KEY },
        {
          db,
          box,
          generate: (input) =>
            generateJson(input, {
              adapters: { ANTHROPIC: createFakeAdapter([JSON.stringify({ ok: true })]) },
              log,
            }),
          allowPrivateHosts: false,
          now: () => new Date(),
          log,
        },
      );
    await save();
    await save();
    expect(
      await db.funnelEvent.findMany({ select: { name: true, userId: true, sessionId: true } }),
    ).toEqual([{ name: "AI_CONNECTED", userId: user.id, sessionId: null }]);
  });
});
