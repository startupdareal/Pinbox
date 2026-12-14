import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { NoteCategory } from "@/generated/prisma/client";
import { runBuildBoard, nameFromGoal, type BuildBoardDeps } from "@/server/boards/build";
import { BOARD_MATCH_THRESHOLD } from "@/server/boards/match";
import { createFakeAdapter, type FakeReply } from "@/server/llm/adapters/fake";
import { LlmError } from "@/server/llm/errors";
import { generateJson } from "@/server/llm/gateway";
import type { AdapterRequest } from "@/server/llm/types";
import { LlmNotConnectedError } from "@/server/llm/user-llm";
import { createLogger } from "@/server/log";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
const NOW = new Date("2026-12-10T12:00:00Z");
const GOAL = "Acompanhar a mudança de apartamento em janeiro";
let userId: string;
let seq = 0;

beforeEach(async () => {
  await resetTestDb(db);
  userId = (
    await db.user.create({ data: { email: "voce@exemplo.com.br", settings: { create: {} } } })
  ).id;
});
afterAll(() => db.$disconnect());

const daysAgo = (n: number) => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000);

async function thread(
  title: string,
  opts: { category?: NoteCategory | null; at?: Date; user?: string } = {},
) {
  seq += 1;
  const owner = opts.user ?? userId;
  const at = opts.at ?? daysAgo(1);
  const t = await db.thread.create({
    data: {
      userId: owner,
      gmailThreadId: `g${seq}`,
      subject: `Assunto ${title}`,
      messageCount: 1,
      firstMessageAt: at,
      lastMessageAt: at,
      messages: {
        create: {
          userId: owner,
          gmailMessageId: `m${seq}`,
          sentAt: at,
          fromName: "Imobiliária Vila Nova",
          fromEmail: "contato@vilanova.example",
          isFromUser: false,
        },
      },
    },
  });
  if (opts.category !== null) {
    const category = opts.category ?? "NEEDS_ACTION";
    await db.note.create({
      data: {
        userId: owner,
        threadId: t.id,
        llmCategory: category,
        category,
        title,
        summary: `Resumo de ${title}`,
        task: category === "NEEDS_ACTION" ? "assinar o contrato" : null,
        sortAt: at,
      },
    });
  }
  return t;
}

const board = (goal = GOAL) =>
  db.customBoard.create({ data: { userId, name: "Novo quadro", goal } });

/** Scores every thread line in the request: 0.9 when it mentions "mudança", else 0.1. */
function scoreByWord(request: AdapterRequest): string {
  const lines = request.prompt.split("\n").filter((line) => /^t\d+ \| /.test(line));
  return JSON.stringify({
    scores: lines.map((line) => ({
      id: line.split(" | ")[0],
      score: /mudança/i.test(line) ? 0.9 : 0.1,
    })),
  });
}

const named = (name = "Mudança de apartamento") => JSON.stringify({ name });

function deps(replies: FakeReply[], connected = true) {
  const adapter = createFakeAdapter(replies);
  const log = createLogger({ level: "error", sink: () => {} });
  const d: BuildBoardDeps = {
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

const pinnedTitles = async (boardId: string) =>
  (
    await db.customBoardPin.findMany({
      where: { boardId },
      select: { thread: { select: { note: { select: { title: true } } } } },
    })
  )
    .map((p) => p.thread.note?.title)
    .sort();

describe("build-board job (PRD req. 43; task 9.2)", () => {
  it("keeps a suggested board's name and the pins the user confirmed (PRD 0008 D200)", async () => {
    const confirmed = await thread("Contrato da mudança");
    const old = await thread("Mudança antiga", { at: daysAgo(40) });
    await thread("Transportadora para a mudança");
    await thread("Reunião de orçamento");
    const b = await db.customBoard.create({
      data: {
        userId,
        name: "Casa nova",
        goal: GOAL,
        source: "SUGGESTED",
        buildState: "BUILDING",
        pins: {
          create: [confirmed, old].map((t) => ({
            threadId: t.id,
            score: 1,
            promptVersion: "suggestion",
          })),
        },
      },
    });
    const { deps: d, adapter } = deps([scoreByWord]);

    await expect(runBuildBoard(userId, b.id, d)).resolves.toMatchObject({
      status: "built",
      scored: 2,
      pinned: 1,
    });
    // One call: no naming, and the confirmed thread isn't scored again.
    expect(adapter.calls).toHaveLength(1);
    expect(adapter.calls[0].request.prompt).not.toContain("Contrato da mudança");
    expect(await db.customBoard.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({
      name: "Casa nova",
      buildState: "READY",
    });
    // The out-of-window pin stays too: the user chose it.
    expect(await pinnedTitles(b.id)).toEqual([
      "Contrato da mudança",
      "Mudança antiga",
      "Transportadora para a mudança",
    ]);
  });

  it("names the board, pins threads scoring 0.6 or more, and marks it ready", async () => {
    await thread("Contrato da mudança");
    await thread("Transportadora para a mudança", { category: "NEEDS_REPLY" });
    await thread("Reunião de orçamento");
    const b = await board();
    const { deps: d, adapter } = deps([named(), scoreByWord]);

    await expect(runBuildBoard(userId, b.id, d)).resolves.toEqual({
      status: "built",
      scored: 3,
      pinned: 2,
      unscored: 0,
    });
    expect(await db.customBoard.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({
      name: "Mudança de apartamento",
      buildState: "READY",
      builtAt: NOW,
    });
    expect(await pinnedTitles(b.id)).toEqual([
      "Contrato da mudança",
      "Transportadora para a mudança",
    ]);
    const pin = await db.customBoardPin.findFirstOrThrow({ where: { boardId: b.id } });
    expect(pin).toMatchObject({ score: 0.9, promptVersion: "board-relevance.v1" });

    // The prompts: the goal in both, and threads described by their notes (D27).
    expect(adapter.calls[0].request.prompt).toContain(GOAL);
    const relevance = adapter.calls[1].request.prompt;
    expect(relevance).toContain(
      "| Assunto Contrato da mudança | Contrato da mudança | Resumo de Contrato da mudança | assinar o contrato | Imobiliária Vila Nova <contato@vilanova.example>",
    );
  });

  it("scores only the user's non-skipped threads from the last 30 days", async () => {
    await thread("Mudança: newsletter", { category: "SKIPPED" });
    await thread("Mudança antiga", { at: daysAgo(31) });
    await thread("Mudança sem nota", { category: null });
    const other = await db.user.create({ data: { email: "outra@exemplo.com.br" } });
    await thread("Mudança de outra pessoa", { user: other.id });
    await thread("Mudança: vistoria", { category: "DEADLINE", at: daysAgo(29) });
    const b = await board();
    const { deps: d, adapter } = deps([named(), scoreByWord]);

    await runBuildBoard(userId, b.id, d);
    expect(await pinnedTitles(b.id)).toEqual(["Mudança: vistoria"]);
    expect(adapter.calls[1].request.prompt.match(/^t\d+ \| /gm)).toHaveLength(1);
  });

  it("scores in batches of 20", async () => {
    for (let i = 0; i < 23; i++) await thread(i % 2 ? `Mudança ${i}` : `Outro ${i}`);
    const b = await board();
    const { deps: d, adapter } = deps([named(), scoreByWord, scoreByWord]);

    await expect(runBuildBoard(userId, b.id, d)).resolves.toMatchObject({ scored: 23, pinned: 11 });
    const counts = adapter.calls.slice(1).map((c) => c.request.prompt.match(/^t\d+ \| /gm)?.length);
    expect(counts).toEqual([20, 3]);
  });

  it("pins exactly at the threshold, ignores unknown ids, and leaves out unanswered ones", async () => {
    await thread("A");
    await thread("B");
    await thread("C");
    const b = await board();
    const reply = JSON.stringify({
      scores: [
        { id: "t1", score: BOARD_MATCH_THRESHOLD },
        { id: "t2", score: 0.59 },
        { id: "t99", score: 1 },
      ],
    });
    const { deps: d } = deps([named(), reply]);
    await expect(runBuildBoard(userId, b.id, d)).resolves.toMatchObject({
      scored: 2,
      pinned: 1,
      unscored: 1,
    });
    expect(await db.customBoardPin.count()).toBe(1);
  });

  it("skips a batch the model can't answer, and names the board from the goal", async () => {
    await thread("Mudança");
    const b = await board();
    const bad = "not json";
    const { deps: d } = deps([bad, bad, bad, bad]);
    await expect(runBuildBoard(userId, b.id, d)).resolves.toMatchObject({
      status: "built",
      pinned: 0,
      unscored: 1,
    });
    expect(await db.customBoard.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({
      name: "Acompanhar a mudança de",
      buildState: "READY",
    });
  });

  it("refuses a name over 4 words", async () => {
    const b = await board();
    const long = JSON.stringify({ name: "Um nome longo demais aqui" });
    const { deps: d } = deps([long, long]);
    await runBuildBoard(userId, b.id, d);
    expect((await db.customBoard.findUniqueOrThrow({ where: { id: b.id } })).name).toBe(
      "Acompanhar a mudança de",
    );
  });

  it("keeps a name the user chose when building again", async () => {
    await thread("Mudança");
    const b = await db.customBoard.create({
      data: { userId, name: "Meu apê", goal: GOAL, buildState: "READY", builtAt: daysAgo(2) },
    });
    const { deps: d, adapter } = deps([scoreByWord]);
    await runBuildBoard(userId, b.id, d);
    expect((await db.customBoard.findUniqueOrThrow({ where: { id: b.id } })).name).toBe("Meu apê");
    expect(adapter.calls).toHaveLength(1);
  });

  it("drops pins that no longer match, or left the window", async () => {
    const kept = await thread("Mudança");
    const changed = await thread("Agora é outra coisa");
    const old = await thread("Mudança antiga", { at: daysAgo(40) });
    const b = await db.customBoard.create({
      data: { userId, name: "Mudança", goal: GOAL, buildState: "READY", builtAt: daysAgo(2) },
    });
    for (const t of [kept, changed, old]) {
      await db.customBoardPin.create({
        data: { boardId: b.id, threadId: t.id, score: 0.8, promptVersion: "board-relevance.v1" },
      });
    }
    const { deps: d } = deps([scoreByWord]);
    await runBuildBoard(userId, b.id, d);
    expect(await pinnedTitles(b.id)).toEqual(["Mudança"]);
  });

  it("marks the board failed without a working AI connection", async () => {
    await thread("Mudança");
    const b = await board();
    const { deps: d } = deps([], false);
    await expect(runBuildBoard(userId, b.id, d)).resolves.toEqual({
      status: "failed",
      reason: "no_llm",
    });
    expect((await db.customBoard.findUniqueOrThrow({ where: { id: b.id } })).buildState).toBe(
      "FAILED",
    );

    const { deps: broken } = deps([new LlmError("AUTH", "401")]);
    await expect(runBuildBoard(userId, b.id, broken)).resolves.toMatchObject({ status: "failed" });
  });

  it("does nothing for a board that isn't the user's", async () => {
    const other = await db.user.create({ data: { email: "outra@exemplo.com.br" } });
    const b = await db.customBoard.create({ data: { userId: other.id, name: "X", goal: GOAL } });
    const { deps: d, adapter } = deps([]);
    await expect(runBuildBoard(userId, b.id, d)).resolves.toEqual({
      status: "skipped",
      reason: "not_found",
    });
    expect(adapter.calls).toHaveLength(0);
  });
});

describe("nameFromGoal", () => {
  it.each([
    ["acompanhar a mudança de apartamento", "Acompanhar a mudança de"],
    ["Contratos, renovações.", "Contratos renovações"],
    ["...", "Novo quadro"],
  ])("%s → %s", (goal, name) => expect(nameFromGoal(goal)).toBe(name));
});
