import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { queuePendingThreads, type AnalyzePendingDeps } from "@/server/analysis/analyze-pending";
import { createLogger } from "@/server/log";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
let userId: string;
let seq = 0;

beforeEach(async () => {
  await resetTestDb(db);
  userId = (await db.user.create({ data: { email: "voce@exemplo.com.br" } })).id;
});
afterAll(() => db.$disconnect());

async function thread(
  state: "PENDING" | "DONE" | "FAILED" | "NOT_NEEDED",
  lastMessageAt: string,
  owner = userId,
) {
  const at = new Date(lastMessageAt);
  const created = await db.thread.create({
    data: {
      userId: owner,
      gmailThreadId: `t${++seq}`,
      subject: "Assunto",
      messageCount: 1,
      firstMessageAt: at,
      lastMessageAt: at,
      analysisState: state,
    },
  });
  return created.id;
}

const connect = (status: "CONNECTED" | "ERROR" = "CONNECTED") =>
  db.llmConnection.create({ data: { userId, provider: "OLLAMA", model: "llama3.1", status } });

function deps() {
  const queued: string[] = [];
  const d: AnalyzePendingDeps = {
    db,
    queueThread: async ({ userId: owner, threadId }) => {
      expect(owner).toBe(userId);
      queued.push(threadId);
    },
    log: createLogger({ level: "error", sink: () => {} }),
    now: () => new Date("2026-12-10T12:00:00Z"),
  };
  return { deps: d, queued };
}

describe("queuePendingThreads (task 5.4)", () => {
  it("queues only threads whose last message is from the last 7 days (D25)", async () => {
    await connect();
    const inside = await thread("PENDING", "2026-12-03T12:00:00Z"); // exactly 7 days
    await thread("PENDING", "2026-12-03T11:59:00Z");
    await thread("PENDING", "2026-11-20T10:00:00Z");
    const { deps: d, queued } = deps();
    await expect(queuePendingThreads(userId, d)).resolves.toEqual({ status: "queued", pending: 1 });
    expect(queued).toEqual([inside]);
    // The older ones wait, still pending, for a new message.
    expect(await db.thread.count({ where: { analysisState: "PENDING" } })).toBe(3);
  });

  it("uses the saved reading window: 30 days queues the older one too (PRD 0002 req. 9)", async () => {
    await connect();
    await db.settings.create({ data: { userId, readWindowDays: 30 } });
    const recent = await thread("PENDING", "2026-12-09T12:00:00Z");
    const older = await thread("PENDING", "2026-11-20T10:00:00Z");
    await thread("PENDING", "2026-11-01T10:00:00Z"); // 39 days: still outside
    const { deps: d, queued } = deps();
    await expect(queuePendingThreads(userId, d)).resolves.toEqual({ status: "queued", pending: 2 });
    expect(queued).toEqual([recent, older]);
  });

  it("uses the saved reading window: 1 day queues only yesterday's and today's", async () => {
    await connect();
    await db.settings.create({ data: { userId, readWindowDays: 1 } });
    const today = await thread("PENDING", "2026-12-10T08:00:00Z");
    await thread("PENDING", "2026-12-08T12:00:00Z");
    const { deps: d, queued } = deps();
    await queuePendingThreads(userId, d);
    expect(queued).toEqual([today]);
  });

  it("queues every pending thread of the user, newest first", async () => {
    await connect();
    const older = await thread("PENDING", "2026-12-04T10:00:00Z");
    const newer = await thread("PENDING", "2026-12-09T10:00:00Z");
    await thread("DONE", "2026-12-08T10:00:00Z");
    await thread("FAILED", "2026-12-08T10:00:00Z");
    await thread("NOT_NEEDED", "2026-12-08T10:00:00Z");
    const other = await db.user.create({ data: { email: "outra@exemplo.com.br" } });
    await thread("PENDING", "2026-12-09T10:00:00Z", other.id);

    const { deps: d, queued } = deps();
    await expect(queuePendingThreads(userId, d)).resolves.toEqual({ status: "queued", pending: 2 });
    expect(queued).toEqual([newer, older]);
  });

  it.each([
    ["no connection", null],
    ["a connection marked Erro", "ERROR" as const],
  ])("waits with %s, and keeps the threads pending", async (_label, status) => {
    if (status) await connect(status);
    await thread("PENDING", "2026-12-09T10:00:00Z");
    const { deps: d, queued } = deps();
    await expect(queuePendingThreads(userId, d)).resolves.toEqual({
      status: "skipped",
      reason: "no_llm",
    });
    expect(queued).toEqual([]);
    expect(await db.thread.count({ where: { analysisState: "PENDING" } })).toBe(1);
  });

  it("leaves existing notes alone", async () => {
    await connect();
    const threadId = await thread("PENDING", "2026-12-09T10:00:00Z");
    await db.note.create({
      data: {
        userId,
        threadId,
        llmCategory: "NEEDS_REPLY",
        category: "NEEDS_REPLY",
        title: "Título",
        summary: "Resumo",
        sortAt: new Date("2026-12-09T10:00:00Z"),
      },
    });
    await queuePendingThreads(userId, deps().deps);
    expect(await db.note.findUniqueOrThrow({ where: { threadId } })).toMatchObject({
      title: "Título",
      status: "OPEN",
    });
  });
});
