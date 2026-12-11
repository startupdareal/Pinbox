import type { PrismaClient } from "@/generated/prisma/client";
import { cleanGoal, cleanName, goalError, nameError } from "@/lib/custom-boards";

// Changing a custom board (PRD req. 46, 49; D5; task 9.5). Every call is scoped to the
// user: another user's board, or one that's gone, is "not_found". The callers (server
// actions) queue the rebuild.

type Db = Pick<PrismaClient, "customBoard">;

export type ManageResult =
  { ok: true } | { ok: false; error: string } | { ok: false; reason: "not_found" };

const notFound = { ok: false, reason: "not_found" } as const;

/**
 * "Editar objetivo": saves the new goal and marks the board BUILDING; the build job then
 * scores every thread again and unpins those that no longer match (req. 46). The name
 * is kept.
 */
export async function updateGoal(
  db: Db,
  userId: string,
  boardId: string,
  goal: string,
): Promise<ManageResult> {
  const error = goalError(goal);
  if (error) return { ok: false, error };
  const { count } = await db.customBoard.updateMany({
    where: { id: boardId, userId },
    data: { goal: cleanGoal(goal), buildState: "BUILDING" },
  });
  return count ? { ok: true } : notFound;
}

/** "Renomear" (D5). */
export async function renameBoard(
  db: Db,
  userId: string,
  boardId: string,
  name: string,
): Promise<ManageResult> {
  const error = nameError(name);
  if (error) return { ok: false, error };
  const { count } = await db.customBoard.updateMany({
    where: { id: boardId, userId },
    data: { name: cleanName(name) },
  });
  return count ? { ok: true } : notFound;
}

/**
 * "Excluir quadro" (D5): the board and its pins go. Threads and notes stay on the main
 * board (req. 49).
 */
export async function deleteBoard(db: Db, userId: string, boardId: string): Promise<ManageResult> {
  const { count } = await db.customBoard.deleteMany({ where: { id: boardId, userId } });
  return count ? { ok: true } : notFound;
}

/** "Tentar de novo" on a board whose build failed (no AI connection then). */
export async function retryBuild(db: Db, userId: string, boardId: string): Promise<ManageResult> {
  const { count } = await db.customBoard.updateMany({
    where: { id: boardId, userId, buildState: "FAILED" },
    data: { buildState: "BUILDING" },
  });
  return count ? { ok: true } : notFound;
}
