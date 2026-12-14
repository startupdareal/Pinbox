import type { CustomBoardSource, PrismaClient } from "@/generated/prisma/client";
import { cleanGoal, cleanName, goalError, PLACEHOLDER_BOARD_NAME } from "@/lib/custom-boards";

export type CreateBoardResult = { ok: true; boardId: string } | { ok: false; error: string };

export type CreateBoardOptions = {
  /** A name chosen already ("Criar" on a suggestion): the build job won't name it. */
  name?: string;
  source?: CustomBoardSource;
  suggestionId?: string;
  /** Threads pinned at once, before the build job scores the rest (PRD 0008 req. 19). */
  pins?: { threadId: string; score: number; promptVersion: string }[];
};

/**
 * "Montar quadro" (PRD req. 43): saves the board as BUILDING with the user's goal. The
 * build job (9.2) names it and pins the matching threads. "Criar" on a suggestion (PRD
 * 0008 req. 19) passes the name, the source and the suggestion's pins.
 */
export async function createCustomBoard(
  db: Pick<PrismaClient, "customBoard">,
  userId: string,
  goal: string,
  { name, source = "MANUAL", suggestionId, pins = [] }: CreateBoardOptions = {},
): Promise<CreateBoardResult> {
  const error = goalError(goal);
  if (error) return { ok: false, error };
  const board = await db.customBoard.create({
    data: {
      userId,
      name: name ? cleanName(name) : PLACEHOLDER_BOARD_NAME,
      goal: cleanGoal(goal),
      buildState: "BUILDING",
      source,
      suggestionId,
      ...(pins.length ? { pins: { create: pins } } : {}),
    },
    select: { id: true },
  });
  return { ok: true, boardId: board.id };
}
