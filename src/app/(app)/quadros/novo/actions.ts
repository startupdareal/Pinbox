"use server";

// "Montar quadro" (task 9.1). Server actions are public endpoints: this one checks the
// session and the goal itself.

import { redirect } from "next/navigation";
import { routes } from "@/lib/routes";
import { requireUser } from "@/server/auth/session";
import { createCustomBoard } from "@/server/boards/create";
import { getDb } from "@/server/db";
import { enqueue } from "@/server/jobs/queue";

export async function buildBoard(goal: unknown): Promise<{ error: string }> {
  const user = await requireUser();
  const result = await createCustomBoard(getDb(), user.id, typeof goal === "string" ? goal : "");
  if (!result.ok) return { error: result.error };
  await enqueue("buildBoard", { userId: user.id, boardId: result.boardId }); // 9.2
  redirect(routes.customBoard(result.boardId));
}
