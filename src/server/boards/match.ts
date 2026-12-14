import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import { SUGGESTION_PIN_VERSION } from "@/lib/board-suggestions";
import { LlmError } from "../llm/errors";
import type { generateForUser } from "../llm/user-llm";
import type { Logger } from "../log";
import { loadPrompt, renderPrompt } from "../prompts/loader";

// Scores threads against a custom board's goal and pins the matches (PRD req. 43.2–43.3;
// task 9.2, reused by sync in 9.4 and the goal edit in 9.5).
//
// D27: a thread is described by its note (subject, title, summary, task, sender), never
// by the email bodies: no Gmail call, and small prompts. Only threads with a note that
// isn't skipped can be scored; since D25 that's the analyzed ones.

/** D6: threads scoring this or more are pinned. */
export const BOARD_MATCH_THRESHOLD = 0.6;
/** Threads per LLM call. */
export const MATCH_BATCH_SIZE = 20;
/** PRD req. 43.2: threads from the last 30 days. */
export const MATCH_WINDOW_DAYS = 30;
const MAX_OUTPUT_TOKENS = 1500;
const DAY_MS = 24 * 60 * 60 * 1000;

export const relevanceSchema = z
  .object({
    scores: z
      .array(
        z
          .object({
            id: z.string().describe("The thread's id, copied from the list."),
            score: z.number().min(0).max(1).describe("0 = unrelated, 1 = clearly about the goal."),
          })
          .strict(),
      )
      .describe("One entry per thread in the list."),
  })
  .strict();

export type MatchThread = {
  threadId: string;
  subject: string;
  title: string;
  summary: string;
  task: string | null;
  from: string;
};

type Db = Pick<PrismaClient, "thread" | "customBoardPin">;

export type MatchDeps = {
  db: Db;
  generate: typeof generateForUser;
  log: Logger;
};

/** Keeps a line on one line and its fields apart. */
function field(text: string | null | undefined, max = 300): string {
  return (text ?? "").replace(/\s+/g, " ").replace(/\|/g, "/").trim().slice(0, max) || "-";
}

export function threadLine(id: string, t: MatchThread): string {
  return [id, t.subject, t.title, t.summary, t.task, t.from].map((v) => field(v)).join(" | ");
}

/** The threads a board can be matched against: non-skipped notes from the last 30 days. */
export async function loadMatchThreads(
  db: Pick<PrismaClient, "thread">,
  userId: string,
  now: Date,
  threadIds?: string[],
): Promise<MatchThread[]> {
  const threads = await db.thread.findMany({
    where: {
      userId,
      ...(threadIds ? { id: { in: threadIds } } : {}),
      lastMessageAt: { gte: new Date(now.getTime() - MATCH_WINDOW_DAYS * DAY_MS) },
      // A rejected note isn't pinned: the user said the AI got it wrong (D41).
      note: { category: { not: "SKIPPED" }, status: { not: "REJECTED" } },
    },
    orderBy: { lastMessageAt: "desc" },
    select: {
      id: true,
      subject: true,
      note: {
        select: {
          title: true,
          summary: true,
          task: true,
          // PRD 0005 req. 30: a thread only the user wrote has no sender; name the recipient.
          followUps: {
            orderBy: { sentAt: "desc" },
            take: 1,
            select: { recipientName: true, recipientEmail: true },
          },
        },
      },
      messages: {
        where: { isFromUser: false },
        orderBy: { sentAt: "desc" },
        take: 1,
        select: { fromName: true, fromEmail: true },
      },
    },
  });
  return threads.map((t) => {
    const sender = t.messages[0];
    const recipient = t.note?.followUps[0];
    return {
      threadId: t.id,
      subject: t.subject,
      title: t.note?.title ?? "",
      summary: t.note?.summary ?? "",
      task: t.note?.task ?? null,
      from: sender
        ? sender.fromName
          ? `${sender.fromName} <${sender.fromEmail}>`
          : sender.fromEmail
        : recipient
          ? `(the user wrote to) ${recipient.recipientName ? `${recipient.recipientName} <${recipient.recipientEmail}>` : recipient.recipientEmail}`
          : "",
    };
  });
}

export type MatchResult = {
  scored: number;
  pinned: number;
  /** Threads whose batch the LLM couldn't answer; left as they were. */
  unscored: number;
};

/**
 * Scores `threads` against the goal in batches, pins those at or above the threshold and
 * unpins scored threads below it (so an edited goal drops what no longer matches).
 * LLM connection errors propagate; a batch with invalid answers is skipped.
 */
export async function matchThreads(
  deps: MatchDeps,
  userId: string,
  board: { id: string; goal: string },
  allThreads: MatchThread[],
): Promise<MatchResult> {
  const template = loadPrompt("board-relevance");
  const result: MatchResult = { scored: 0, pinned: 0, unscored: 0 };
  // Pins from "Criar" on a suggestion were confirmed by the user: never re-scored (D200).
  const confirmed = new Set(
    (
      await deps.db.customBoardPin.findMany({
        where: { boardId: board.id, promptVersion: SUGGESTION_PIN_VERSION },
        select: { threadId: true },
      })
    ).map((pin) => pin.threadId),
  );
  const threads = allThreads.filter((thread) => !confirmed.has(thread.threadId));

  for (let start = 0; start < threads.length; start += MATCH_BATCH_SIZE) {
    const batch = threads.slice(start, start + MATCH_BATCH_SIZE);
    // Short ids: cheaper than UUIDs and easy for the model to copy.
    const ids = new Map(batch.map((t, i) => [`t${i + 1}`, t.threadId]));
    const prompt = renderPrompt(template, {
      goal: board.goal,
      threads: batch.map((t, i) => threadLine(`t${i + 1}`, t)).join("\n"),
    });

    let scores: Map<string, number>;
    try {
      const answer = await deps.generate(userId, {
        schema: relevanceSchema,
        schemaName: "board_relevance",
        purpose: "BOARD_RELEVANCE",
        system: prompt.system,
        prompt: prompt.prompt,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
      });
      scores = new Map();
      for (const { id, score } of answer.data.scores) {
        const threadId = ids.get(id.trim());
        if (threadId && !scores.has(threadId)) scores.set(threadId, score);
      }
    } catch (error) {
      if (!(error instanceof LlmError && error.kind === "INVALID_OUTPUT")) throw error;
      deps.log.warn("board match: invalid answers for a batch", { batch: batch.length });
      result.unscored += batch.length;
      continue;
    }

    // A thread the answer left out stays as it was.
    result.unscored += batch.length - scores.size;
    const pins = [...scores].filter(([, score]) => score >= BOARD_MATCH_THRESHOLD);
    const drops = [...scores].filter(([, score]) => score < BOARD_MATCH_THRESHOLD);
    for (const [threadId, score] of pins) {
      await deps.db.customBoardPin.upsert({
        where: { boardId_threadId: { boardId: board.id, threadId } },
        create: { boardId: board.id, threadId, score, promptVersion: prompt.id },
        update: { score, promptVersion: prompt.id },
      });
    }
    if (drops.length) {
      await deps.db.customBoardPin.deleteMany({
        where: { boardId: board.id, threadId: { in: drops.map(([id]) => id) } },
      });
    }
    result.scored += scores.size;
    result.pinned += pins.length;
  }
  return result;
}
