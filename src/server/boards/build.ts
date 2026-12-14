import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import { SUGGESTION_PIN_VERSION } from "@/lib/board-suggestions";
import { NAME_MAX, nameFromGoal, PLACEHOLDER_BOARD_NAME } from "@/lib/custom-boards";
import { AI_LANGUAGE_NAMES } from "../analysis/classify-prompt";
import { getDb } from "../db";
import { LlmError } from "../llm/errors";
import { generateForUser, LlmNotConnectedError } from "../llm/user-llm";
import { log as rootLog, type Logger } from "../log";
import { loadPrompt, renderPrompt } from "../prompts/loader";
import { loadMatchThreads, matchThreads } from "./match";

// The build-board job (PRD req. 43; task 9.2): names a new board from its goal, scores
// the user's threads against it and pins the matches. The board is BUILDING meanwhile;
// READY when done, FAILED when there's no working AI connection.

export const BOARD_NAME_MAX = NAME_MAX;
const MAX_NAME_TOKENS = 200;

export const boardNameSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(BOARD_NAME_MAX)
      .refine((name) => name.split(/\s+/).length <= 4, "At most 4 words.")
      .describe(`At most 4 words and ${BOARD_NAME_MAX} characters.`),
  })
  .strict();

// The fallback name is shared with the demo, which names boards without an LLM.
export { nameFromGoal };

export type BuildBoardDeps = {
  db: Pick<PrismaClient, "customBoard" | "customBoardPin" | "thread" | "settings">;
  generate: typeof generateForUser;
  now: () => Date;
  log: Logger;
};

function defaultDeps(): BuildBoardDeps {
  return {
    db: getDb(),
    generate: generateForUser,
    now: () => new Date(),
    log: rootLog.child({ job: "build-board" }),
  };
}

export type BuildBoardResult =
  | { status: "built"; scored: number; pinned: number; unscored: number }
  | { status: "failed"; reason: "no_llm" }
  | { status: "skipped"; reason: "not_found" };

export async function runBuildBoard(
  userId: string,
  boardId: string,
  deps: BuildBoardDeps = defaultDeps(),
): Promise<BuildBoardResult> {
  const log = deps.log.child({ userId, boardId });
  const board = await deps.db.customBoard.findFirst({
    where: { id: boardId, userId },
    select: { id: true, name: true, goal: true, builtAt: true, source: true },
  });
  if (!board) return { status: "skipped", reason: "not_found" };

  const settings = await deps.db.settings.findUnique({
    where: { userId },
    select: { aiLanguage: true },
  });

  try {
    // Named once, on the first build; a rename by the user (9.5) is kept. A suggested
    // board came with its name (PRD 0008 req. 19, D200).
    if (
      board.source === "MANUAL" &&
      board.builtAt === null &&
      board.name === PLACEHOLDER_BOARD_NAME
    ) {
      const name = await nameBoard(deps, userId, board.goal, settings?.aiLanguage ?? "PT_BR", log);
      await deps.db.customBoard.update({ where: { id: board.id }, data: { name } });
    }
    const threads = await loadMatchThreads(deps.db, userId, deps.now());
    const result = await matchThreads({ ...deps, log }, userId, board, threads);
    // Pins of threads that left the 30-day window or became skipped go too, except the
    // ones the user confirmed with "Criar" on a suggestion (D200).
    await deps.db.customBoardPin.deleteMany({
      where: {
        boardId: board.id,
        threadId: { notIn: threads.map((t) => t.threadId) },
        promptVersion: { not: SUGGESTION_PIN_VERSION },
      },
    });
    await deps.db.customBoard.update({
      where: { id: board.id },
      data: { buildState: "READY", builtAt: deps.now() },
    });
    log.info("custom board built", { ...result, threads: threads.length });
    return { status: "built", ...result };
  } catch (error) {
    if (
      error instanceof LlmNotConnectedError ||
      (error instanceof LlmError && error.breaksConnection)
    ) {
      await deps.db.customBoard.update({
        where: { id: board.id },
        data: { buildState: "FAILED" },
      });
      log.warn("custom board not built: no working AI connection");
      return { status: "failed", reason: "no_llm" };
    }
    throw error;
  }
}

async function nameBoard(
  deps: BuildBoardDeps,
  userId: string,
  goal: string,
  language: keyof typeof AI_LANGUAGE_NAMES,
  log: Logger,
): Promise<string> {
  const prompt = renderPrompt(loadPrompt("board-name"), {
    language: AI_LANGUAGE_NAMES[language],
    goal,
  });
  try {
    const answer = await deps.generate(userId, {
      schema: boardNameSchema,
      schemaName: "board_name",
      purpose: "BOARD_NAME",
      system: prompt.system,
      prompt: prompt.prompt,
      maxOutputTokens: MAX_NAME_TOKENS,
    });
    return answer.data.name.replace(/^["'“”]+|["'“”.]+$/g, "").trim() || nameFromGoal(goal);
  } catch (error) {
    if (!(error instanceof LlmError && error.kind === "INVALID_OUTPUT")) throw error;
    log.warn("board name: invalid answers, using the goal's first words");
    return nameFromGoal(goal);
  }
}
