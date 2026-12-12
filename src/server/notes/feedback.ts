import type { NoteOverride, PrismaClient, RejectReason } from "@/generated/prisma/client";

// The note's "⋯" menu (PRD req. 30, D3; task 6.6). Every click is saved as a
// FeedbackEvent, which feeds the importance-accuracy metric (PRD §8).
//
//   "Não é importante": the note moves to Skipped (reason Other) and is marked
//   NOT_IMPORTANT, so a later analysis of the thread keeps it there (5.3).
//   "Concluído": the note's status becomes DONE. A new message from someone else
//   reopens it (statusAfterAnalysis).
//
// v2 (PRD 0002 req. 11–17): the card's check button is "Concluído"; its thumbs-down
// rejects the note with reasons (status REJECTED, kept by re-analysis, D41); "Reabrir"
// in Resolvidos sets a DONE note back to OPEN. "Não é importante" left the UI (req. 17);
// markNotImportant stays for its undo and the events already saved.
//
// "Desfazer" puts the note back as it was and deletes the event: an undone click isn't
// feedback. Only the user's own notes and events are touched.

/** How long after the click "Desfazer" still works. The toast shows for 3 s. */
export const UNDO_WINDOW_MS = 10 * 60_000;

export type FeedbackDb = Pick<PrismaClient, "note" | "feedbackEvent" | "$transaction">;

export type FeedbackResult = { ok: true; eventId: string } | { ok: false; reason: "not_found" };
export type UndoResult = { ok: true } | { ok: false; reason: "not_found" | "too_late" | "changed" };

/** An open note on the board (not already skipped or finished), or null. */
async function boardNote(db: FeedbackDb, userId: string, noteId: string) {
  return db.note.findFirst({
    where: { id: noteId, userId, status: "OPEN", category: { not: "SKIPPED" } },
    select: { id: true, threadId: true, category: true },
  });
}

export async function markNotImportant(
  db: FeedbackDb,
  userId: string,
  noteId: string,
): Promise<FeedbackResult> {
  const note = await boardNote(db, userId, noteId);
  if (!note) return { ok: false, reason: "not_found" };
  const [, event] = await db.$transaction([
    db.note.update({
      where: { id: note.id },
      data: { category: "SKIPPED", skipReason: "OTHER", override: "NOT_IMPORTANT" },
    }),
    db.feedbackEvent.create({
      data: { userId, threadId: note.threadId, kind: "NOT_IMPORTANT", category: note.category },
      select: { id: true },
    }),
  ]);
  return { ok: true, eventId: event.id };
}

export async function markDone(
  db: FeedbackDb,
  userId: string,
  noteId: string,
  now: Date = new Date(),
): Promise<FeedbackResult> {
  const note = await boardNote(db, userId, noteId);
  if (!note) return { ok: false, reason: "not_found" };
  const [, event] = await db.$transaction([
    db.note.update({ where: { id: note.id }, data: { status: "DONE", statusChangedAt: now } }),
    db.feedbackEvent.create({
      data: { userId, threadId: note.threadId, kind: "DONE", category: note.category },
      select: { id: true },
    }),
  ]);
  return { ok: true, eventId: event.id };
}

/** "Onde erramos?" › "Enviar" (req. 16): the note leaves the board for Stats › Rejeitados. */
export async function rejectNote(
  db: FeedbackDb,
  userId: string,
  noteId: string,
  reasons: readonly RejectReason[],
  now: Date = new Date(),
): Promise<FeedbackResult> {
  const unique = [...new Set(reasons)];
  // The database requires at least one reason for a rejection.
  if (unique.length === 0) return { ok: false, reason: "not_found" };
  const note = await boardNote(db, userId, noteId);
  if (!note) return { ok: false, reason: "not_found" };
  const [, event] = await db.$transaction([
    db.note.update({ where: { id: note.id }, data: { status: "REJECTED", statusChangedAt: now } }),
    db.feedbackEvent.create({
      data: {
        userId,
        threadId: note.threadId,
        kind: "REJECTED",
        category: note.category,
        reasons: unique,
      },
      select: { id: true },
    }),
  ]);
  return { ok: true, eventId: event.id };
}

/** "Reabrir" in Resolvidos (req. 13): a resolved note goes back on the board. */
export async function reopenNote(
  db: FeedbackDb,
  userId: string,
  noteId: string,
  now: Date = new Date(),
): Promise<FeedbackResult> {
  const note = await db.note.findFirst({
    where: { id: noteId, userId, status: "DONE", category: { not: "SKIPPED" } },
    select: { id: true, threadId: true, category: true },
  });
  if (!note) return { ok: false, reason: "not_found" };
  const [, event] = await db.$transaction([
    db.note.update({ where: { id: note.id }, data: { status: "OPEN", statusChangedAt: now } }),
    db.feedbackEvent.create({
      data: { userId, threadId: note.threadId, kind: "REOPENED", category: note.category },
      select: { id: true },
    }),
  ]);
  return { ok: true, eventId: event.id };
}

/**
 * "Deveria estar no quadro" (PRD req. 31; task 6.7), on the skipped list: the note goes
 * back to the board in the LLM's category, or Para saber when the LLM had skipped it,
 * marked SHOULD_BE_ON_BOARD so a later analysis keeps it there and it doesn't age out
 * (D21). No undo: "Não é importante" on the board reverses it.
 */
export async function moveToBoard(
  db: FeedbackDb,
  userId: string,
  noteId: string,
): Promise<FeedbackResult> {
  const note = await db.note.findFirst({
    where: { id: noteId, userId, status: "OPEN", category: "SKIPPED" },
    select: { id: true, threadId: true, llmCategory: true },
  });
  if (!note) return { ok: false, reason: "not_found" };
  const category = note.llmCategory === "SKIPPED" ? "GOOD_TO_KNOW" : note.llmCategory;
  const [, event] = await db.$transaction([
    db.note.update({
      where: { id: note.id },
      data: { category, skipReason: null, override: "SHOULD_BE_ON_BOARD" },
    }),
    db.feedbackEvent.create({
      data: { userId, threadId: note.threadId, kind: "SHOULD_BE_ON_BOARD", category: "SKIPPED" },
      select: { id: true },
    }),
  ]);
  return { ok: true, eventId: event.id };
}

export async function undoFeedback(
  db: FeedbackDb,
  userId: string,
  eventId: string,
  now: Date = new Date(),
): Promise<UndoResult> {
  const event = await db.feedbackEvent.findFirst({
    where: { id: eventId, userId, kind: { in: ["NOT_IMPORTANT", "DONE", "REJECTED"] } },
  });
  if (!event?.threadId) return { ok: false, reason: "not_found" };
  if (now.getTime() - event.createdAt.getTime() > UNDO_WINDOW_MS) {
    return { ok: false, reason: "too_late" };
  }
  const note = await db.note.findFirst({
    where: { threadId: event.threadId, userId },
    select: { id: true, status: true, category: true, override: true },
  });
  if (!note) return { ok: false, reason: "not_found" };

  if (event.kind === "DONE" || event.kind === "REJECTED") {
    // Something else changed the note since (a reopen): leave it.
    if (note.status !== event.kind) return { ok: false, reason: "changed" };
    await db.$transaction([
      db.note.update({ where: { id: note.id }, data: { status: "OPEN", statusChangedAt: null } }),
      db.feedbackEvent.delete({ where: { id: event.id } }),
    ]);
    return { ok: true };
  }

  if (note.category !== "SKIPPED" || note.override !== "NOT_IMPORTANT") {
    return { ok: false, reason: "changed" };
  }
  // The override before the click: a note the user had moved back with "Deveria estar no
  // quadro" (6.7) keeps that protection.
  const before = await db.feedbackEvent.findFirst({
    where: {
      userId,
      threadId: event.threadId,
      id: { not: event.id },
      createdAt: { lte: event.createdAt },
    },
    orderBy: { createdAt: "desc" },
    select: { kind: true },
  });
  const override: NoteOverride =
    before?.kind === "SHOULD_BE_ON_BOARD" ? "SHOULD_BE_ON_BOARD" : "NONE";
  await db.$transaction([
    db.note.update({
      where: { id: note.id },
      data: { category: event.category, skipReason: null, override },
    }),
    db.feedbackEvent.delete({ where: { id: event.id } }),
  ]);
  return { ok: true };
}
