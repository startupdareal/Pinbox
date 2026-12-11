import type { PrismaClient } from "@/generated/prisma/client";
import { getDb } from "../db";
import { enqueue } from "../jobs/queue";
import { log as rootLog, type Logger } from "../log";
import { analysisCutoff } from "./window";

// Task 5.4: threads wait as PENDING while there is no working AI connection (none saved,
// or one marked "Erro" by 3.8). Nothing is lost meanwhile: sync keeps saving threads and
// existing notes stay as they are. This queues them all again once a connection works:
// after "Salvar conexão" and after every sync, which also catches threads whose
// process-thread job ran out of retries (a long provider outage).
//
// Safe to run any time: the process-thread queue keeps one queued job per thread, so a
// thread already waiting in the queue isn't added twice.

export type AnalyzePendingDeps = {
  db: Pick<PrismaClient, "llmConnection" | "thread">;
  queueThread: (payload: { userId: string; threadId: string }) => Promise<unknown>;
  log: Logger;
  now: () => Date;
};

function defaultDeps(): AnalyzePendingDeps {
  return {
    db: getDb(),
    queueThread: (payload) => enqueue("processThread", payload),
    log: rootLog.child({ job: "analyze-pending" }),
    now: () => new Date(),
  };
}

export type AnalyzePendingResult =
  { status: "queued"; pending: number } | { status: "skipped"; reason: "no_llm" };

export async function queuePendingThreads(
  userId: string,
  deps: AnalyzePendingDeps = defaultDeps(),
): Promise<AnalyzePendingResult> {
  const connection = await deps.db.llmConnection.findUnique({
    where: { userId },
    select: { status: true },
  });
  if (connection?.status !== "CONNECTED") return { status: "skipped", reason: "no_llm" };

  const pending = await deps.db.thread.findMany({
    // D25: only the last 7 days; older threads wait for a new message.
    where: {
      userId,
      analysisState: "PENDING",
      lastMessageAt: { gte: analysisCutoff(deps.now()) },
    },
    // Newest first, so the board fills from the top.
    orderBy: { lastMessageAt: "desc" },
    select: { id: true },
  });
  for (const { id } of pending) await deps.queueThread({ userId, threadId: id });
  if (pending.length > 0)
    deps.log.info("pending threads queued", { userId, pending: pending.length });
  return { status: "queued", pending: pending.length };
}
