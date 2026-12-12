"use server";

// Server actions for the note card's buttons (task 6.6; PRD 0002 req. 11–17). Server
// actions are public endpoints: each one checks the session and the input itself.

import { z } from "zod";
import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { REJECT_REASONS } from "@/lib/reject";
import {
  markDone,
  moveToBoard,
  rejectNote,
  reopenNote,
  undoFeedback,
  type FeedbackResult,
  type UndoResult,
} from "@/server/notes/feedback";

const id = z.uuid();
const reasons = z.array(z.enum(REJECT_REASONS)).min(1).max(REJECT_REASONS.length);

/** The check button: the note moves to Resolvidos. */
export async function markNoteDone(noteId: string): Promise<FeedbackResult> {
  const user = await requireUser();
  const parsed = id.safeParse(noteId);
  if (!parsed.success) return { ok: false, reason: "not_found" };
  return markDone(getDb(), user.id, parsed.data);
}

/** "Onde erramos?" › "Enviar": the note moves to Stats › Rejeitados. */
export async function rejectBoardNote(
  noteId: string,
  picked: readonly string[],
): Promise<FeedbackResult> {
  const user = await requireUser();
  const parsedId = id.safeParse(noteId);
  const parsedReasons = reasons.safeParse(picked);
  if (!parsedId.success || !parsedReasons.success) return { ok: false, reason: "not_found" };
  return rejectNote(getDb(), user.id, parsedId.data, parsedReasons.data);
}

/** "Reabrir" in Resolvidos. */
export async function reopenBoardNote(noteId: string): Promise<FeedbackResult> {
  const user = await requireUser();
  const parsed = id.safeParse(noteId);
  if (!parsed.success) return { ok: false, reason: "not_found" };
  return reopenNote(getDb(), user.id, parsed.data);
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
