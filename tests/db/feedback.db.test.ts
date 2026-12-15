import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { NoteCategory, NoteOverride } from "@/generated/prisma/client";
import {
  markDone,
  markNotImportant,
  moveToBoard,
  rejectNote,
  reopenNote,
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

  it("says when the note's category is switched off, so the board hides it (D13)", async () => {
    await db.settings.create({ data: { userId, showGoodToKnow: false } });
    const newsletter = await skipped("SKIPPED");
    expect(await moveToBoard(db, userId, newsletter.id)).toEqual({
      ok: true,
      eventId: expect.any(String),
      offCategory: "GOOD_TO_KNOW",
    });
    expect((await reload(newsletter.id)).override).toBe("SHOULD_BE_ON_BOARD");

    const action = await skipped("NEEDS_ACTION");
    expect(await moveToBoard(db, userId, action.id)).toEqual({
      ok: true,
      eventId: expect.any(String),
    });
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

describe("Onde erramos? (PRD 0002 req. 15–17)", () => {
  it("rejects the note with its category and the reasons, once each", async () => {
    const n = await note({ category: "DEADLINE" });
    const result = await rejectNote(
      db,
      userId,
      n.id,
      ["BAD_SUMMARY", "WRONG_CATEGORY", "BAD_SUMMARY"],
      NOW,
    );
    expect(result.ok).toBe(true);
    expect(await reload(n.id)).toMatchObject({
      status: "REJECTED",
      statusChangedAt: NOW,
      category: "DEADLINE",
    });
    expect(await events()).toMatchObject([
      { kind: "REJECTED", category: "DEADLINE", reasons: ["BAD_SUMMARY", "WRONG_CATEGORY"] },
    ]);
  });

  it("needs a reason, and only takes the user's own open board notes", async () => {
    const n = await note();
    expect(await rejectNote(db, userId, n.id, [], NOW)).toEqual({ ok: false, reason: "not_found" });
    const skipped = await note({ category: "SKIPPED" });
    expect((await rejectNote(db, userId, skipped.id, ["BAD_SUMMARY"])).ok).toBe(false);
    const other = await db.user.create({ data: { email: "outra@exemplo.com.br" } });
    const theirs = await note({ owner: other.id });
    expect((await rejectNote(db, userId, theirs.id, ["BAD_SUMMARY"])).ok).toBe(false);
    await markDone(db, userId, n.id, NOW);
    expect((await rejectNote(db, userId, n.id, ["BAD_SUMMARY"])).ok).toBe(false);
    expect(await events()).toHaveLength(1); // the DONE only
  });

  it("is undone back to open, and the rejection is forgotten", async () => {
    const n = await note();
    const result = await rejectNote(db, userId, n.id, ["OUT_OF_PERIOD"], NOW);
    if (!result.ok) throw new Error("expected ok");
    await expect(undoFeedback(db, userId, result.eventId, NOW)).resolves.toEqual({ ok: true });
    expect(await reload(n.id)).toMatchObject({ status: "OPEN", statusChangedAt: null });
    expect(await events()).toEqual([]);
  });

  it("won't undo a rejection after 10 minutes", async () => {
    const n = await note();
    const result = await rejectNote(db, userId, n.id, ["OUT_OF_PERIOD"], NOW);
    if (!result.ok) throw new Error("expected ok");
    const later = new Date(Date.now() + UNDO_WINDOW_MS + 1000);
    await expect(undoFeedback(db, userId, result.eventId, later)).resolves.toEqual({
      ok: false,
      reason: "too_late",
    });
    expect((await reload(n.id)).status).toBe("REJECTED");
  });
});

describe("Reabrir (PRD 0002 req. 13)", () => {
  it("puts a resolved note back on the board and saves REOPENED", async () => {
    const n = await note({ category: "NEEDS_ACTION" });
    await markDone(db, userId, n.id, NOW);
    const later = new Date(NOW.getTime() + 60_000);
    expect((await reopenNote(db, userId, n.id, later)).ok).toBe(true);
    expect(await reload(n.id)).toMatchObject({ status: "OPEN", statusChangedAt: later });
    expect((await events()).map((e) => [e.kind, e.category])).toEqual([
      ["DONE", "NEEDS_ACTION"],
      ["REOPENED", "NEEDS_ACTION"],
    ]);
  });

  it("only reopens the user's own resolved notes", async () => {
    const open = await note();
    expect((await reopenNote(db, userId, open.id)).ok).toBe(false);
    const other = await db.user.create({ data: { email: "outra@exemplo.com.br" } });
    const theirs = await note({ owner: other.id });
    await db.note.update({ where: { id: theirs.id }, data: { status: "DONE" } });
    expect((await reopenNote(db, userId, theirs.id)).ok).toBe(false);
  });
});

describe("Aguardando resposta post-its (PRD 0005 req. 16, 22, 23, D104)", () => {
  // Wednesday 2 Dec, 10:00 in São Paulo; a follow-up on Monday 7 Dec, 10:00.
  const SENT = new Date("2026-12-02T13:00:00Z");
  const NUDGE = new Date("2026-12-07T13:00:00Z");

  async function awaiting(
    opts: { outcome?: "OPEN" | "BOUNCED" | "ANSWERED" | "NO_ANSWER" | "CLOSED_BY_USER" } = {},
  ) {
    const n = await note({ category: "AWAITING_REPLY" });
    const closed = ["ANSWERED", "NO_ANSWER", "CLOSED_BY_USER"].includes(opts.outcome ?? "OPEN");
    if (closed) await db.note.update({ where: { id: n.id }, data: { status: "DONE" } });
    const cycle = await db.followUp.create({
      data: {
        userId,
        noteId: n.id,
        threadId: n.threadId,
        sentAt: SENT,
        lastNudgeAt: NUDGE,
        nudgesInThread: 1,
        waitFor: "aprovação da proposta",
        recipientEmail: "tomas@northwind.example",
        dueAt: new Date("2026-12-01T00:00:00Z"), // stale on purpose
        outcome: opts.outcome ?? "OPEN",
        bouncedAt: opts.outcome === "BOUNCED" ? new Date("2026-12-02T13:05:00Z") : null,
        closedAt: closed && opts.outcome !== "ANSWERED" ? NOW : null,
      },
    });
    await db.followUpNudge.create({ data: { followUpId: cycle.id, at: NUDGE, offChannel: false } });
    return { note: n, cycleId: cycle.id };
  }
  const cycleOf = (id: string) => db.followUp.findUniqueOrThrow({ where: { id } });

  it("Concluído closes the cycle as CLOSED_BY_USER; undo opens it again", async () => {
    const { note: n, cycleId } = await awaiting();
    const done = await markDone(db, userId, n.id, NOW);
    expect(await reload(n.id)).toMatchObject({ status: "DONE", category: "AWAITING_REPLY" });
    expect(await cycleOf(cycleId)).toMatchObject({ outcome: "CLOSED_BY_USER", closedAt: NOW });

    await undoFeedback(db, userId, done.ok ? done.eventId : "", NOW);
    expect(await reload(n.id)).toMatchObject({ status: "OPEN" });
    expect(await cycleOf(cycleId)).toMatchObject({ outcome: "OPEN", closedAt: null });
  });

  it("rejecting sets REJECTED; its undo puts back BOUNCED for a bounced email", async () => {
    const { note: n, cycleId } = await awaiting({ outcome: "BOUNCED" });
    const rejected = await rejectNote(db, userId, n.id, ["WRONG_CATEGORY"], NOW);
    expect(await cycleOf(cycleId)).toMatchObject({ outcome: "REJECTED", closedAt: NOW });
    await undoFeedback(db, userId, rejected.ok ? rejected.eventId : "", NOW);
    expect(await cycleOf(cycleId)).toMatchObject({ outcome: "BOUNCED", closedAt: null });
    expect(await reload(n.id)).toMatchObject({ status: "OPEN" });
  });

  it.each(["CLOSED_BY_USER", "NO_ANSWER"] as const)(
    "Reabrir on %s waits again, due from the last send (req. 22)",
    async (outcome) => {
      const { note: n, cycleId } = await awaiting({ outcome });
      await reopenNote(db, userId, n.id, NOW);
      expect(await reload(n.id)).toMatchObject({ status: "OPEN", category: "AWAITING_REPLY" });
      expect(await cycleOf(cycleId)).toMatchObject({
        outcome: "OPEN",
        closedAt: null,
        // Monday 7 Dec 10:00 + 3 business days = Thursday 10 Dec 10:00 in São Paulo.
        dueAt: new Date("2026-12-10T13:00:00Z"),
      });
    },
  );

  it("Reabrir on Respondido makes a Para saber note; the cycle stays ANSWERED (D104)", async () => {
    const { note: n, cycleId } = await awaiting({ outcome: "ANSWERED" });
    await reopenNote(db, userId, n.id, NOW);
    expect(await reload(n.id)).toMatchObject({ status: "OPEN", category: "GOOD_TO_KNOW" });
    expect((await cycleOf(cycleId)).outcome).toBe("ANSWERED");
    expect((await events()).at(-1)).toMatchObject({ kind: "REOPENED", category: "AWAITING_REPLY" });
  });

  it("an undo doesn't reopen a cycle something else closed since", async () => {
    const { note: n, cycleId } = await awaiting();
    const done = await markDone(db, userId, n.id, NOW);
    // The lifecycle or a reply changed the cycle meanwhile.
    await db.followUp.update({ where: { id: cycleId }, data: { outcome: "ANSWERED" } });
    await undoFeedback(db, userId, done.ok ? done.eventId : "", NOW);
    expect((await cycleOf(cycleId)).outcome).toBe("ANSWERED");
  });
});
