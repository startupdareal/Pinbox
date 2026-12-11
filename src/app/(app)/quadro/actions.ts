"use server";

// Server actions for the note's "⋯" menu (task 6.6). Server actions are public
// endpoints: each one checks the session and the input itself.

import { z } from "zod";
import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import {
  markDone,
  markNotImportant,
  moveToBoard,
  undoFeedback,
  type FeedbackResult,
  type UndoResult,
} from "@/server/notes/feedback";

const id = z.uuid();

/** "Não é importante": the note moves to Skipped. */
export async function markNoteNotImportant(noteId: string): Promise<FeedbackResult> {
  const user = await requireUser();
  const parsed = id.safeParse(noteId);
  if (!parsed.success) return { ok: false, reason: "not_found" };
  return markNotImportant(getDb(), user.id, parsed.data);
}

/** "Concluído": the note leaves the board. */
export async function markNoteDone(noteId: string): Promise<FeedbackResult> {
  const user = await requireUser();
  const parsed = id.safeParse(noteId);
  if (!parsed.success) return { ok: false, reason: "not_found" };
  return markDone(getDb(), user.id, parsed.data);
}

/** "Desfazer" in the toast. */
export async function undoNoteFeedback(eventId: string): Promise<UndoResult> {
  const user = await requireUser();
  const parsed = id.safeParse(eventId);
  if (!parsed.success) return { ok: false, reason: "not_found" };
  return undoFeedback(getDb(), user.id, parsed.data);
}

/** "Deveria estar no quadro", on the skipped list (6.7). */
export async function moveNoteToBoard(noteId: string): Promise<FeedbackResult> {
  const user = await requireUser();
  const parsed = id.safeParse(noteId);
  if (!parsed.success) return { ok: false, reason: "not_found" };
  return moveToBoard(getDb(), user.id, parsed.data);
}
