import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createCustomBoard } from "@/server/boards/create";
import { deleteBoard, renameBoard, retryBuild, updateGoal } from "@/server/boards/manage";
import { recordBoardOpened } from "@/server/queries/custom-board";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
let userId: string;

beforeEach(async () => {
  await resetTestDb(db);
  userId = (await db.user.create({ data: { email: "voce@exemplo.com.br" } })).id;
});
afterAll(() => db.$disconnect());

describe("createCustomBoard (task 9.1)", () => {
  it("saves the cleaned goal as a board being built", async () => {
    const result = await createCustomBoard(db, userId, "  Mudança   de apartamento em janeiro ");
    expect(result.ok).toBe(true);
    const board = await db.customBoard.findFirstOrThrow({ where: { userId } });
    expect(board).toMatchObject({
      id: result.ok ? result.boardId : "",
      name: "Novo quadro",
      goal: "Mudança de apartamento em janeiro",
      buildState: "BUILDING",
      builtAt: null,
    });
  });

  it("refuses a goal outside 10–500 characters", async () => {
    await expect(createCustomBoard(db, userId, "curto")).resolves.toEqual({
      ok: false,
      error: "Escreva pelo menos 10 caracteres.",
    });
    await expect(createCustomBoard(db, userId, "x".repeat(501))).resolves.toEqual({
      ok: false,
      error: "Use no máximo 500 caracteres.",
    });
    expect(await db.customBoard.count()).toBe(0);
  });
});

describe("managing a custom board (task 9.5)", () => {
  async function setup() {
    const board = await db.customBoard.create({
      data: {
        userId,
        name: "Mudança",
        goal: "Acompanhar a mudança",
        buildState: "READY",
        builtAt: new Date(),
      },
    });
    const thread = await db.thread.create({
      data: {
        userId,
        gmailThreadId: "g1",
        subject: "Vistoria",
        messageCount: 1,
        firstMessageAt: new Date(),
        lastMessageAt: new Date(),
      },
    });
    await db.note.create({
      data: {
        userId,
        threadId: thread.id,
        llmCategory: "DEADLINE",
        category: "DEADLINE",
        title: "Vistoria",
        summary: "…",
        sortAt: new Date(),
      },
    });
    await db.customBoardPin.create({
      data: {
        boardId: board.id,
        threadId: thread.id,
        score: 0.9,
        promptVersion: "board-relevance.v1",
      },
    });
    const other = await db.user.create({ data: { email: "outra@exemplo.com.br" } });
    return { board, thread, other };
  }

  it("edits the goal and marks the board for a rebuild, keeping the name", async () => {
    const { board, other } = await setup();
    await expect(updateGoal(db, userId, board.id, "  Mudança e   reforma ")).resolves.toEqual({
      ok: true,
    });
    expect(await db.customBoard.findUniqueOrThrow({ where: { id: board.id } })).toMatchObject({
      name: "Mudança",
      goal: "Mudança e reforma",
      buildState: "BUILDING",
    });
    await expect(updateGoal(db, userId, board.id, "curto")).resolves.toEqual({
      ok: false,
      error: "Escreva pelo menos 10 caracteres.",
    });
    await expect(updateGoal(db, other.id, board.id, "Outro objetivo longo")).resolves.toEqual({
      ok: false,
      reason: "not_found",
    });
  });

  it("renames", async () => {
    const { board, other } = await setup();
    await expect(renameBoard(db, userId, board.id, " Meu apê ")).resolves.toEqual({ ok: true });
    expect((await db.customBoard.findUniqueOrThrow({ where: { id: board.id } })).name).toBe(
      "Meu apê",
    );
    await expect(renameBoard(db, userId, board.id, "  ")).resolves.toMatchObject({ ok: false });
    await expect(renameBoard(db, other.id, board.id, "Roubado")).resolves.toEqual({
      ok: false,
      reason: "not_found",
    });
    expect((await db.customBoard.findUniqueOrThrow({ where: { id: board.id } })).name).toBe(
      "Meu apê",
    );
  });

  it("deletes the board and its pins, never the threads or notes (req. 49)", async () => {
    const { board, thread, other } = await setup();
    await expect(deleteBoard(db, other.id, board.id)).resolves.toEqual({
      ok: false,
      reason: "not_found",
    });
    await expect(deleteBoard(db, userId, board.id)).resolves.toEqual({ ok: true });
    expect(await db.customBoard.count()).toBe(0);
    expect(await db.customBoardPin.count()).toBe(0);
    expect(await db.thread.count({ where: { id: thread.id } })).toBe(1);
    expect(await db.note.count({ where: { threadId: thread.id, status: "OPEN" } })).toBe(1);
  });

  it("retries only a failed build", async () => {
    const { board } = await setup();
    await expect(retryBuild(db, userId, board.id)).resolves.toEqual({
      ok: false,
      reason: "not_found",
    });
    await db.customBoard.update({ where: { id: board.id }, data: { buildState: "FAILED" } });
    await expect(retryBuild(db, userId, board.id)).resolves.toEqual({ ok: true });
    expect((await db.customBoard.findUniqueOrThrow({ where: { id: board.id } })).buildState).toBe(
      "BUILDING",
    );
  });
});

describe("recordBoardOpened (PRD 0008 req. 32, D190)", () => {
  it("writes lastOpenedAt at most once an hour, for the owner only", async () => {
    const board = await db.customBoard.create({
      data: { userId, name: "Mudança", goal: "Mudança de apartamento em janeiro" },
    });
    const other = (await db.user.create({ data: { email: "outra@exemplo.com.br" } })).id;
    const at = new Date("2026-12-14T12:00:00Z");
    const plus = (minutes: number) => new Date(at.getTime() + minutes * 60_000);
    const opened = async () =>
      (await db.customBoard.findUniqueOrThrow({ where: { id: board.id } })).lastOpenedAt;

    expect(await recordBoardOpened(db, other, board.id, at)).toBe(false);
    expect(await opened()).toBeNull();
    expect(await recordBoardOpened(db, userId, board.id, at)).toBe(true);
    expect(await recordBoardOpened(db, userId, board.id, plus(59))).toBe(false);
    expect(await opened()).toEqual(at);
    expect(await recordBoardOpened(db, userId, board.id, plus(61))).toBe(true);
    expect(await opened()).toEqual(plus(61));
  });
});
