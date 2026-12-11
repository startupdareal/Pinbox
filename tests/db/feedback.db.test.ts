import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { NoteCategory, NoteOverride } from "@/generated/prisma/client";
import {
  markDone,
  markNotImportant,
  moveToBoard,
  undoFeedback,
  UNDO_WINDOW_MS,
} from "@/server/notes/feedback";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
const NOW = new Date("2026-12-10T15:00:00Z");
let userId: string;
let seq = 0;

beforeEach(async () => {
  await resetTestDb(db);
  userId = (await db.user.create({ data: { email: "voce@exemplo.com.br" } })).id;
});
afterAll(() => db.$disconnect());

async function note(
  opts: { category?: NoteCategory; override?: NoteOverride; owner?: string } = {},
) {
  const owner = opts.owner ?? userId;
  const thread = await db.thread.create({
    data: {
      userId: owner,
      gmailThreadId: `t${++seq}`,
      subject: "Assunto",
      messageCount: 1,
      firstMessageAt: NOW,
      lastMessageAt: NOW,
      analysisState: "DONE",
    },
  });
  const category = opts.category ?? "NEEDS_REPLY";
  return db.note.create({
    data: {
      userId: owner,
      threadId: thread.id,
      llmCategory: category,
      category,
      override: opts.override ?? "NONE",
      title: "Título",
      summary: "Resumo",
      sortAt: NOW,
    },
  });
}

const reload = (id: string) => db.note.findUniqueOrThrow({ where: { id } });
const events = () => db.feedbackEvent.findMany({ orderBy: { createdAt: "asc" } });

describe("Não é importante (PRD req. 30)", () => {
  it("moves the note to Skipped, keeps it there, and saves the click", async () => {
    const n = await note({ category: "DEADLINE" });
    const result = await markNotImportant(db, userId, n.id);
    expect(result).toEqual({ ok: true, eventId: expect.any(String) });
    expect(await reload(n.id)).toMatchObject({
      category: "SKIPPED",
      skipReason: "OTHER",
      override: "NOT_IMPORTANT",
      llmCategory: "DEADLINE",
      status: "OPEN",
    });
    expect(await events()).toEqual([
      expect.objectContaining({
        userId,
        threadId: n.threadId,
        kind: "NOT_IMPORTANT",
        category: "DEADLINE",
      }),
    ]);
  });

  it("is undone back to the board, and the click is forgotten", async () => {
    const n = await note({ category: "DEADLINE" });
    const result = await markNotImportant(db, userId, n.id);
    if (!result.ok) throw new Error("expected ok");
    await expect(undoFeedback(db, userId, result.eventId)).resolves.toEqual({ ok: true });
    expect(await reload(n.id)).toMatchObject({
      category: "DEADLINE",
      skipReason: null,
      override: "NONE",
    });
    expect(await events()).toEqual([]);
  });

  it("keeps the 'Deveria estar no quadro' protection when undone", async () => {
    const n = await note({ category: "GOOD_TO_KNOW", override: "SHOULD_BE_ON_BOARD" });
    await db.feedbackEvent.create({
      data: {
        userId,
        threadId: n.threadId,
        kind: "SHOULD_BE_ON_BOARD",
        category: "SKIPPED",
        createdAt: new Date(Date.now() - 60_000),
      },
    });
    const result = await markNotImportant(db, userId, n.id);
    if (!result.ok) throw new Error("expected ok");
    await undoFeedback(db, userId, result.eventId);
    expect((await reload(n.id)).override).toBe("SHOULD_BE_ON_BOARD");
  });
});

describe("Concluído (PRD req. 30)", () => {
  it("removes the note from the board and saves the click", async () => {
    const n = await note();
    await markDone(db, userId, n.id, NOW);
    expect(await reload(n.id)).toMatchObject({
      status: "DONE",
      statusChangedAt: NOW,
      category: "NEEDS_REPLY",
    });
    expect((await events())[0]).toMatchObject({ kind: "DONE", category: "NEEDS_REPLY" });
  });

  it("is undone back to open", async () => {
    const n = await note();
    const result = await markDone(db, userId, n.id, NOW);
    if (!result.ok) throw new Error("expected ok");
    await expect(undoFeedback(db, userId, result.eventId)).resolves.toEqual({ ok: true });
    expect(await reload(n.id)).toMatchObject({ status: "OPEN", statusChangedAt: null });
    expect(await events()).toEqual([]);
  });
});

describe("guards", () => {
  it("touches only the user's own open board notes", async () => {
    const other = await db.user.create({ data: { email: "outra@exemplo.com.br" } });
    const theirs = await note({ owner: other.id });
    const skipped = await note({ category: "SKIPPED" });
    const done = await note();
    await db.note.update({ where: { id: done.id }, data: { status: "DONE" } });
    for (const id of [theirs.id, skipped.id, done.id, "0193a1b2-0000-7000-8000-000000000000"]) {
      expect(await markDone(db, userId, id)).toEqual({ ok: false, reason: "not_found" });
      expect(await markNotImportant(db, userId, id)).toEqual({ ok: false, reason: "not_found" });
    }
    expect(await events()).toEqual([]);
    expect((await reload(theirs.id)).status).toBe("OPEN");
  });

  it("won't undo someone else's click", async () => {
    const n = await note();
    const result = await markDone(db, userId, n.id);
    if (!result.ok) throw new Error("expected ok");
    const other = await db.user.create({ data: { email: "outra@exemplo.com.br" } });
    expect(await undoFeedback(db, other.id, result.eventId)).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect((await reload(n.id)).status).toBe("DONE");
  });

  it("won't undo after the window", async () => {
    const n = await note();
    const result = await markDone(db, userId, n.id);
    if (!result.ok) throw new Error("expected ok");
    const later = new Date(Date.now() + UNDO_WINDOW_MS + 1_000);
    expect(await undoFeedback(db, userId, result.eventId, later)).toEqual({
      ok: false,
      reason: "too_late",
    });
  });

  it("won't undo when the note changed since (reopened by a new message)", async () => {
    const n = await note();
    const result = await markDone(db, userId, n.id);
    if (!result.ok) throw new Error("expected ok");
    await db.note.update({ where: { id: n.id }, data: { status: "OPEN" } });
    expect(await undoFeedback(db, userId, result.eventId)).toEqual({
      ok: false,
      reason: "changed",
    });
    expect(await events()).toHaveLength(1);
  });
});

describe("Deveria estar no quadro (PRD req. 31)", () => {
  async function skipped(llmCategory: NoteCategory) {
    const n = await note({ category: "SKIPPED" });
    return db.note.update({
      where: { id: n.id },
      data: { llmCategory, skipReason: "NEWSLETTER" },
    });
  }

  it("puts the note back in the LLM's category, protected, and saves the click", async () => {
    const n = await skipped("NEEDS_ACTION");
    const result = await moveToBoard(db, userId, n.id);
    expect(result).toEqual({ ok: true, eventId: expect.any(String) });
    expect(await reload(n.id)).toMatchObject({
      category: "NEEDS_ACTION",
      skipReason: null,
      override: "SHOULD_BE_ON_BOARD",
    });
    expect(await events()).toEqual([
      expect.objectContaining({
        kind: "SHOULD_BE_ON_BOARD",
        category: "SKIPPED",
        threadId: n.threadId,
      }),
    ]);
  });

  it("uses Para saber when the LLM had skipped it", async () => {
    const n = await skipped("SKIPPED");
    await moveToBoard(db, userId, n.id);
    expect((await reload(n.id)).category).toBe("GOOD_TO_KNOW");
  });

  it("works only on the user's own open skipped notes", async () => {
    const onBoard = await note();
    const other = await db.user.create({ data: { email: "outra@exemplo.com.br" } });
    const theirs = await note({ owner: other.id, category: "SKIPPED" });
    for (const id of [onBoard.id, theirs.id]) {
      expect(await moveToBoard(db, userId, id)).toEqual({ ok: false, reason: "not_found" });
    }
    expect(await events()).toEqual([]);
  });
});
