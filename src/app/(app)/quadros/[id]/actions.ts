"use server";

// The custom board's header actions (task 9.5). Server actions are public endpoints:
// each one checks the session and its input itself.

import { redirect } from "next/navigation";
import { z } from "zod";
import { routes } from "@/lib/routes";
import { requireUser } from "@/server/auth/session";
import {
  deleteBoard,
  renameBoard,
  retryBuild,
  updateGoal,
  type ManageResult,
} from "@/server/boards/manage";
import { getDb } from "@/server/db";
import { enqueue } from "@/server/jobs/queue";

const id = z.uuid();
const text = (value: unknown) => (typeof value === "string" ? value : "");
const notFound = { ok: false, reason: "not_found" } as const;

/** "Editar objetivo": save it and build the board again (req. 46). */
export async function editBoardGoal(boardId: string, goal: unknown): Promise<ManageResult> {
  const user = await requireUser();
  if (!id.safeParse(boardId).success) return notFound;
  const result = await updateGoal(getDb(), user.id, boardId, text(goal));
  if (result.ok) await enqueue("buildBoard", { userId: user.id, boardId });
  return result;
}

/** "Renomear" (D5). */
export async function renameCustomBoard(boardId: string, name: unknown): Promise<ManageResult> {
  const user = await requireUser();
  if (!id.safeParse(boardId).success) return notFound;
  return renameBoard(getDb(), user.id, boardId, text(name));
}

/** "Excluir quadro" (D5): then the main board. */
export async function deleteCustomBoard(boardId: string): Promise<ManageResult> {
  const user = await requireUser();
  if (!id.safeParse(boardId).success) return notFound;
  const result = await deleteBoard(getDb(), user.id, boardId);
  if (!result.ok) return result;
  redirect(routes.board);
}

/** "Tentar de novo" after a failed build. */
export async function retryBoardBuild(boardId: string): Promise<ManageResult> {
  const user = await requireUser();
  if (!id.safeParse(boardId).success) return notFound;
  const result = await retryBuild(getDb(), user.id, boardId);
  if (result.ok) await enqueue("buildBoard", { userId: user.id, boardId });
  return result;
}
