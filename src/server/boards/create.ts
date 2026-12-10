import type { PrismaClient } from "@/generated/prisma/client";
import { cleanGoal, goalError, PLACEHOLDER_BOARD_NAME } from "@/lib/custom-boards";

export type CreateBoardResult = { ok: true; boardId: string } | { ok: false; error: string };

/**
 * "Montar quadro" (PRD req. 43): saves the board as BUILDING with the user's goal. The
 * build job (9.2) names it and pins the matching threads.
 */
export async function createCustomBoard(
  db: Pick<PrismaClient, "customBoard">,
  userId: string,
  goal: string,
): Promise<CreateBoardResult> {
  const error = goalError(goal);
  if (error) return { ok: false, error };
  const board = await db.customBoard.create({
    data: { userId, name: PLACEHOLDER_BOARD_NAME, goal: cleanGoal(goal), buildState: "BUILDING" },
    select: { id: true },
  });
  return { ok: true, boardId: board.id };
}
