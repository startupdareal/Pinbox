import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { BoardBuildState, NoteCategory } from "@/generated/prisma/client";
import { runMatchThread, type MatchThreadDeps } from "@/server/boards/match-thread";
import { createFakeAdapter, type FakeReply } from "@/server/llm/adapters/fake";
import { LlmError } from "@/server/llm/errors";
import { generateJson } from "@/server/llm/gateway";
import { LlmNotConnectedError } from "@/server/llm/user-llm";
import { createLogger } from "@/server/log";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
const NOW = new Date("2026-12-10T12:00:00Z");
let userId: string;
let seq = 0;

beforeEach(async () => {
  await resetTestDb(db);
  userId = (await db.user.create({ data: { email: "voce@exemplo.com.br" } })).id;
});
afterAll(() => db.$disconnect());

const daysAgo = (n: number) => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000);

async function thread(title: string, opts: { category?: NoteCategory; at?: Date } = {}) {
  seq += 1;
  const at = opts.at ?? daysAgo(1);
  const t = await db.thread.create({
    data: {
      userId,
      gmailThreadId: `g${seq}`,
      subject: title,
      messageCount: 1,
      firstMessageAt: at,
      lastMessageAt: at,
    },
  });
  const category = opts.category ?? "NEEDS_REPLY";
  await db.note.create({
    data: {
      userId,
      threadId: t.id,
      llmCategory: category,
      category,
      title,
      summary: "…",
      sortAt: at,
    },
  });
  return t;
}

const board = (goal: string, buildState: BoardBuildState = "READY") =>
  db.customBoard.create({ data: { userId, name: goal.slice(0, 20), goal, buildState } });

const score = (s: number) => JSON.stringify({ scores: [{ id: "t1", score: s }] });

function deps(replies: FakeReply[], connected = true) {
  const adapter = createFakeAdapter(replies);
  const log = createLogger({ level: "error", sink: () => {} });
  const d: MatchThreadDeps = {
    db,
    generate: async (_userId, input) => {
      if (!connected) throw new LlmNotConnectedError();
      const result = await generateJson(
        { ...input, connection: { provider: "OLLAMA", model: "llama3.1" } },
        { adapters: { OLLAMA: adapter }, log },
      );
      return { ...result, provider: "OLLAMA" };
    },
    now: () => NOW,
    log,
  };
  return { deps: d, adapter };
}

const pins = () =>
  db.customBoardPin.findMany({ select: { boardId: true, threadId: true, score: true } });

describe("match-thread job (PRD req. 45; task 9.4)", () => {
  it("scores the thread against each board and pins where it scores 0.6 or more", async () => {
    const move = await board("Acompanhar a mudança de apartamento");
    const hiring = await board("Contratar duas pessoas para engenharia", "BUILDING");
    await board("Um quadro que falhou ao montar", "FAILED");
    const t = await thread("Vistoria do apartamento novo");
    const { deps: d, adapter } = deps([score(0.85), score(0.2)]);

    await expect(runMatchThread(userId, t.id, d)).resolves.toEqual({
      status: "matched",
      boards: 2,
      pinned: 1,
    });
    expect(await pins()).toEqual([{ boardId: move.id, threadId: t.id, score: 0.85 }]);
    // One call per board, each with its own goal and this thread only.
    expect(adapter.calls.map((c) => c.request.prompt.includes("mudança"))).toEqual([true, false]);
    expect(adapter.calls[1].request.prompt).toContain(hiring.goal);
    expect(adapter.calls[0].request.prompt.match(/^t\d+ \| /gm)).toHaveLength(1);
  });

  it("unpins a changed thread that no longer matches", async () => {
    const move = await board("Acompanhar a mudança de apartamento");
    const t = await thread("Agora é sobre outra coisa");
    await db.customBoardPin.create({
      data: { boardId: move.id, threadId: t.id, score: 0.9, promptVersion: "board-relevance.v1" },
    });
    const { deps: d } = deps([score(0.1)]);
    await runMatchThread(userId, t.id, d);
    expect(await pins()).toEqual([]);
  });

  it('leaves a pin the user confirmed with "Criar" on a suggestion (PRD 0008 D200)', async () => {
    const move = await board("Acompanhar a mudança de apartamento");
    const t = await thread("Agora é sobre outra coisa");
    await db.customBoardPin.create({
      data: { boardId: move.id, threadId: t.id, score: 1, promptVersion: "suggestion" },
    });
    const { deps: d, adapter } = deps([]);
    // Not re-scored: no call, the pin stays.
    await expect(runMatchThread(userId, t.id, d)).resolves.toMatchObject({ status: "matched" });
    expect(adapter.calls).toHaveLength(0);
    expect(await pins()).toEqual([{ boardId: move.id, threadId: t.id, score: 1 }]);
    // Skipped now: other pins go, this one stays.
    await db.note.update({ where: { threadId: t.id }, data: { category: "SKIPPED" } });
    await runMatchThread(userId, t.id, d);
    expect(await pins()).toEqual([{ boardId: move.id, threadId: t.id, score: 1 }]);
  });

  it.each([
    ["skipped now", { category: "SKIPPED" as const }],
    ["outside the 30 days", { at: daysAgo(31) }],
  ])("removes the pins of a thread %s, without the LLM", async (_label, opts) => {
    const move = await board("Acompanhar a mudança de apartamento");
    const t = await thread("Mudança", opts);
    await db.customBoardPin.create({
      data: { boardId: move.id, threadId: t.id, score: 0.9, promptVersion: "board-relevance.v1" },
    });
    const { deps: d, adapter } = deps([]);
    await expect(runMatchThread(userId, t.id, d)).resolves.toEqual({
      status: "unpinned",
      removed: 1,
    });
    expect(adapter.calls).toHaveLength(0);
  });

  it("does nothing without boards", async () => {
    const t = await thread("Mudança");
    const { deps: d, adapter } = deps([]);
    await expect(runMatchThread(userId, t.id, d)).resolves.toEqual({
      status: "skipped",
      reason: "no_boards",
    });
    expect(adapter.calls).toHaveLength(0);
  });

  it("waits quietly without a working AI connection", async () => {
    await board("Acompanhar a mudança de apartamento");
    const t = await thread("Mudança");
    await expect(runMatchThread(userId, t.id, deps([], false).deps)).resolves.toEqual({
      status: "skipped",
      reason: "no_llm",
    });
    await expect(
      runMatchThread(userId, t.id, deps([new LlmError("AUTH", "401")]).deps),
    ).resolves.toMatchObject({ status: "skipped", reason: "no_llm" });
  });

  it("never touches another user's boards", async () => {
    const other = await db.user.create({ data: { email: "outra@exemplo.com.br" } });
    await db.customBoard.create({
      data: { userId: other.id, name: "X", goal: "Acompanhar a mudança", buildState: "READY" },
    });
    const t = await thread("Mudança");
    const { deps: d } = deps([]);
    await expect(runMatchThread(userId, t.id, d)).resolves.toMatchObject({ reason: "no_boards" });
  });
});
