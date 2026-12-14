import type { PrismaClient } from "@/generated/prisma/client";
import { getDb } from "../db";
import { SUGGESTION_PIN_VERSION } from "@/lib/board-suggestions";
import { LlmError } from "../llm/errors";
import { generateForUser, LlmNotConnectedError } from "../llm/user-llm";
import { log as rootLog, type Logger } from "../log";
import { loadMatchThreads, matchThreads } from "./match";

// The match-thread job (PRD req. 45; task 9.4): after sync brings a new or changed thread
// and process-thread writes its note, score it against each of the user's custom boards
// and pin it where it scores 0.6 or more (or unpin it where it no longer does). One LLM
// call per board. Boards still building get it too: their build may have read the
// threads before this one was analyzed.

export type MatchThreadDeps = {
  db: Pick<PrismaClient, "customBoard" | "customBoardPin" | "thread">;
  generate: typeof generateForUser;
  now: () => Date;
  log: Logger;
};

function defaultDeps(): MatchThreadDeps {
  return {
    db: getDb(),
    generate: generateForUser,
    now: () => new Date(),
    log: rootLog.child({ job: "match-thread" }),
  };
}

export type MatchThreadResult =
  | { status: "matched"; boards: number; pinned: number }
  | { status: "skipped"; reason: "no_boards" | "no_llm" }
  /** Skipped now, gone, or outside the 30 days: its pins were removed. */
  | { status: "unpinned"; removed: number };

export async function runMatchThread(
  userId: string,
  threadId: string,
  deps: MatchThreadDeps = defaultDeps(),
): Promise<MatchThreadResult> {
  const log = deps.log.child({ userId, threadId });
  const boards = await deps.db.customBoard.findMany({
    where: { userId, buildState: { in: ["READY", "BUILDING"] } },
    orderBy: { createdAt: "asc" },
    select: { id: true, goal: true },
  });
  if (boards.length === 0) return { status: "skipped", reason: "no_boards" };

  const [thread] = await loadMatchThreads(deps.db, userId, deps.now(), [threadId]);
  if (!thread) {
    // A pin the user confirmed with "Criar" on a suggestion stays (PRD 0008 D200).
    const { count } = await deps.db.customBoardPin.deleteMany({
      where: { threadId, board: { userId }, promptVersion: { not: SUGGESTION_PIN_VERSION } },
    });
    return { status: "unpinned", removed: count };
  }

  let pinned = 0;
  try {
    for (const board of boards) {
      const result = await matchThreads({ ...deps, log }, userId, board, [thread]);
      pinned += result.pinned;
    }
  } catch (error) {
    if (
      error instanceof LlmNotConnectedError ||
      (error instanceof LlmError && error.breaksConnection)
    ) {
      // Rebuilding the board after reconnecting (9.5) catches it up.
      log.info("thread not matched: no working AI connection");
      return { status: "skipped", reason: "no_llm" };
    }
    throw error;
  }
  log.info("thread matched against custom boards", { boards: boards.length, pinned });
  return { status: "matched", boards: boards.length, pinned };
}
