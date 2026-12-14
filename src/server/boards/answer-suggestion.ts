// "Criar", "Agora não" and "Desfazer" on a board suggestion (PRD 0008 §4.4, D185, D186,
// D201). Every call is scoped to the user: another user's suggestion, or one already
// answered, is "not_found".

import type { PrismaClient } from "@/generated/prisma/client";
import { SUGGESTION_PIN_VERSION, SUGGESTION_UNDO_MS } from "@/lib/board-suggestions";
import { getDb } from "../db";
import { enqueue } from "../jobs/queue";
import { createCustomBoard } from "./create";
import { deleteBoard } from "./manage";

type Db = Pick<PrismaClient, "boardSuggestion" | "customBoard" | "$transaction">;

export type AcceptResult =
  { ok: true; boardId: string; name: string } | { ok: false; reason: "not_found" };
export type AnswerResult = { ok: true } | { ok: false; reason: "not_found" };

export type AcceptDeps = {
  db: Db;
  now: () => Date;
  queueBuild: (userId: string, boardId: string) => Promise<unknown>;
};

function defaultAcceptDeps(): AcceptDeps {
  return {
    db: getDb(),
    now: () => new Date(),
    queueBuild: (userId, boardId) => enqueue("buildBoard", { userId, boardId }),
  };
}

/** Rolls the transaction back when the suggestion was answered meanwhile. */
class AlreadyAnswered extends Error {}

/**
 * "Criar" (req. 19): the board with the suggestion's name and goal, its threads pinned at
 * once with score 1, the suggestion ACCEPTED, all in one transaction. Then the usual
 * build job scores the other threads; it won't rename the board (D200).
 */
export async function acceptSuggestion(
  userId: string,
  suggestionId: string,
  deps: AcceptDeps = defaultAcceptDeps(),
): Promise<AcceptResult> {
  const now = deps.now();
  let result: { boardId: string; name: string };
  try {
    result = await deps.db.$transaction(async (tx) => {
      const suggestion = await tx.boardSuggestion.findFirst({
        where: { id: suggestionId, userId, status: "PENDING" },
        select: { name: true, goal: true, notes: { select: { threadId: true } } },
      });
      if (!suggestion) throw new AlreadyAnswered();
      const created = await createCustomBoard(tx, userId, suggestion.goal, {
        name: suggestion.name,
        source: "SUGGESTED",
        suggestionId,
        pins: suggestion.notes.map(({ threadId }) => ({
          threadId,
          score: 1,
          promptVersion: SUGGESTION_PIN_VERSION,
        })),
      });
      // The goal passed the same checks when the suggestion was saved (D207).
      if (!created.ok) throw new Error(`suggested goal refused: ${created.error}`);
      const { count } = await tx.boardSuggestion.updateMany({
        where: { id: suggestionId, userId, status: "PENDING" },
        data: { status: "ACCEPTED", answeredAt: now, boardId: created.boardId },
      });
      if (count === 0) throw new AlreadyAnswered();
      return { boardId: created.boardId, name: suggestion.name };
    });
  } catch (error) {
    if (error instanceof AlreadyAnswered) return { ok: false, reason: "not_found" };
    throw error;
  }
  await deps.queueBuild(userId, result.boardId);
  return { ok: true, ...result };
}

/** "Agora não" (req. 21): no undo. */
export async function dismissSuggestion(
  db: Pick<PrismaClient, "boardSuggestion">,
  userId: string,
  suggestionId: string,
  now: Date = new Date(),
): Promise<AnswerResult> {
  const { count } = await db.boardSuggestion.updateMany({
    where: { id: suggestionId, userId, status: "PENDING" },
    data: { status: "DISMISSED", answeredAt: now },
  });
  return count ? { ok: true } : { ok: false, reason: "not_found" };
}

/**
 * "Desfazer" (req. 20, D201): within 10 minutes of "Criar", the board goes and the
 * suggestion counts as "Agora não" from then on. The card doesn't come back.
 */
export async function undoSuggestion(
  db: Db,
  userId: string,
  suggestionId: string,
  now: Date = new Date(),
): Promise<AnswerResult> {
  try {
    await db.$transaction(async (tx) => {
      const suggestion = await tx.boardSuggestion.findFirst({
        where: {
          id: suggestionId,
          userId,
          status: "ACCEPTED",
          undoneAt: null,
          answeredAt: { gte: new Date(now.getTime() - SUGGESTION_UNDO_MS) },
        },
        select: { boardId: true },
      });
      if (!suggestion) throw new AlreadyAnswered();
      const { count } = await tx.boardSuggestion.updateMany({
        where: { id: suggestionId, userId, status: "ACCEPTED", undoneAt: null },
        data: { status: "DISMISSED", undoneAt: now },
      });
      if (count === 0) throw new AlreadyAnswered();
      // The same delete as "Excluir quadro"; its pins go with it. Gone already: fine.
      if (suggestion.boardId) await deleteBoard(tx, userId, suggestion.boardId);
    });
  } catch (error) {
    if (error instanceof AlreadyAnswered) return { ok: false, reason: "not_found" };
    throw error;
  }
  return { ok: true };
}
