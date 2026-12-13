// "Pedir nova sincronização" (PRD 0006 req. 30, D156): the history sync, or the 30-day
// import when it never finished. The history sync starts over with the import by itself
// when Gmail's history ID has expired (D12).

import type { PrismaClient } from "@/generated/prisma/client";
import type { JobName } from "../jobs/definitions";

type Db = Pick<PrismaClient, "googleAccount">;

export type ResyncResult = { ok: true; job: JobName } | { ok: false; reason: "not_connected" };

export async function requestResync(
  deps: {
    db: Db;
    enqueue: (name: "firstSync" | "historySync", userId: string) => Promise<unknown>;
  },
  userId: string,
): Promise<ResyncResult> {
  const account = await deps.db.googleAccount.findUnique({
    where: { userId },
    select: { status: true, firstSyncCompletedAt: true },
  });
  if (account?.status !== "ACTIVE") return { ok: false, reason: "not_connected" };
  const job = account.firstSyncCompletedAt ? "historySync" : "firstSync";
  await deps.enqueue(job, userId);
  return { ok: true, job };
}
